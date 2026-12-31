package main

import (
	"compress/gzip"
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	maxBatch = 5000
	// A full batch is about 1 MB of JSON. The limit holds before and after decompression.
	maxBodyBytes  = 4 << 20
	maxTextLength = 1000

	defaultPageSize = 1000
	maxPageSize     = 5000

	// The end of year 9999, the last date that has four digits.
	maxTS = 253402300799999
)

var (
	uuidPattern = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
	keyPattern  = regexp.MustCompile(`^[a-z0-9_]{1,64}$`)
)

type access int

const (
	accessWrite access = iota
	accessRead
	// accessEither also lets the phone in, whose token otherwise only writes. David decided that the phone may read all of the car's data
	// (AGENTS.md). Still, it's only what its pages use, so a route gets this when a page needs it.
	accessEither
	accessOpen
)

type route struct {
	method, path string
	access       access
	handle       func(http.ResponseWriter, *http.Request) error
}

type api struct {
	store     *store
	writeHash [sha256.Size]byte
	readHash  [sha256.Size]byte
}

func newAPI(s *store, c config) *api {
	return &api{store: s, writeHash: sha256.Sum256([]byte(c.writeToken)), readHash: sha256.Sum256([]byte(c.readToken))}
}

func (a *api) routes() []route {
	return []route{
		{"POST", "/v1/samples", accessWrite, a.postSamples},
		{"GET", "/v1/state", accessRead, a.getState},
		{"GET", "/v1/odometer", accessRead, a.getOdometer},
		{"GET", "/v1/odometer/days", accessRead, a.getOdometerDays},
		{"GET", "/v1/trips", accessRead, a.getTrips},
		{"GET", "/v1/samples", accessRead, a.getSamples},
		{"GET", "/v1/history", accessEither, a.getHistory},
		{"GET", "/v1/health", accessEither, a.getCarHealth},
		{"GET", "/healthz", accessOpen, a.getHealth},
	}
}

func (a *api) handler() http.Handler {
	mux := http.NewServeMux()
	for _, r := range a.routes() {
		mux.HandleFunc(r.method+" "+r.path, func(w http.ResponseWriter, req *http.Request) {
			start := time.Now()
			w.Header().Set("Cache-Control", "no-store")
			err := a.authorize(r.access, req)
			if err == nil {
				err = r.handle(w, req)
			}
			status := http.StatusOK
			if err != nil {
				status = writeError(w, err)
			}
			if r.access != accessOpen || err != nil {
				// The path only: no query, token, or reading in the logs.
				slog.Info("request", "method", r.method, "path", r.path, "status", status, "ms", time.Since(start).Milliseconds(), "err", err)
			}
		})
	}
	return mux
}

// httpError is an error whose message the client may see.
type httpError struct {
	status  int
	message string
	seq     *int64
}

func (e *httpError) Error() string { return e.message }

func badRequest(format string, args ...any) error {
	return &httpError{status: http.StatusBadRequest, message: fmt.Sprintf(format, args...)}
}

func writeError(w http.ResponseWriter, err error) int {
	he := &httpError{status: http.StatusInternalServerError, message: "internal error"}
	errors.As(err, &he)
	if he.status == http.StatusUnauthorized {
		w.Header().Set("WWW-Authenticate", "Bearer")
	}
	body := map[string]any{"error": he.message}
	if he.seq != nil {
		body["seq"] = *he.seq
	}
	writeJSON(w, he.status, body)
	return he.status
}

func writeJSON(w http.ResponseWriter, status int, body any) error {
	b, err := json.Marshal(body)
	if err != nil {
		return err
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if _, err := w.Write(append(b, '\n')); err != nil {
		// The status is out already, so there's nothing left to tell the client.
		slog.Warn("response not delivered", "err", err)
	}
	return nil
}

func (a *api) authorize(want access, r *http.Request) error {
	if want == accessOpen {
		return nil
	}
	scheme, token, _ := strings.Cut(r.Header.Get("Authorization"), " ")
	// Hashed so the comparison takes the same time for any length, and both always run.
	hash := sha256.Sum256([]byte(token))
	isWrite := subtle.ConstantTimeCompare(hash[:], a.writeHash[:]) == 1
	isRead := subtle.ConstantTimeCompare(hash[:], a.readHash[:]) == 1
	switch {
	case !strings.EqualFold(scheme, "Bearer") || !isWrite && !isRead:
		return &httpError{status: http.StatusUnauthorized, message: "missing or unknown token"}
	case want == accessWrite && isWrite, want == accessRead && isRead, want == accessEither:
		return nil
	default:
		return &httpError{status: http.StatusForbidden, message: "this token isn't valid for this route"}
	}
}

// incomingSample has pointers so a missing field differs from a zero one.
type incomingSample struct {
	Seq  *int64   `json:"seq"`
	TS   *int64   `json:"ts"`
	Trip string   `json:"trip"`
	Key  string   `json:"key"`
	Num  *float64 `json:"num"`
	Text *string  `json:"text"`
}

func (in incomingSample) validate() (sample, error) {
	switch {
	case in.Seq == nil || *in.Seq < 1:
		return sample{}, errors.New("seq must be 1 or more")
	case in.TS == nil || *in.TS < 1 || *in.TS > maxTS:
		return sample{}, errors.New("ts must be Unix milliseconds")
	case !uuidPattern.MatchString(strings.ToLower(in.Trip)):
		return sample{}, errors.New("trip must be a UUID")
	case !keyPattern.MatchString(in.Key):
		return sample{}, errors.New("key must be snake_case, at most 64 characters")
	case (in.Num == nil) == (in.Text == nil):
		return sample{}, errors.New("exactly one of num and text must be set")
	case in.Text != nil && utf8.RuneCountInString(*in.Text) > maxTextLength:
		return sample{}, fmt.Errorf("text is longer than %d characters", maxTextLength)
	}
	return sample{Seq: *in.Seq, TS: *in.TS, Trip: strings.ToLower(in.Trip), Key: in.Key, Num: in.Num, Text: in.Text}, nil
}

func (a *api) postSamples(w http.ResponseWriter, r *http.Request) error {
	body, err := readBody(w, r)
	if err != nil {
		return err
	}
	device, samples, err := parseUpload(body)
	if err != nil {
		return err
	}
	// Detached from the request: a phone that drops off mid-upload shouldn't roll back a batch that fully arrived.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 30*time.Second)
	defer cancel()
	res, err := a.store.ingest(ctx, device, samples)
	if conflict, ok := errors.AsType[*conflictError](err); ok {
		return &httpError{status: http.StatusConflict, message: conflict.Error(), seq: &conflict.seq}
	}
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, res)
}

func readBody(w http.ResponseWriter, r *http.Request) ([]byte, error) {
	tooLarge := &httpError{status: http.StatusRequestEntityTooLarge, message: fmt.Sprintf("body is larger than %d bytes", maxBodyBytes)}
	toError := func(err error) error {
		if _, ok := errors.AsType[*http.MaxBytesError](err); ok {
			return tooLarge
		}
		return badRequest("can't read the body: %v", err)
	}
	var src io.Reader = http.MaxBytesReader(w, r.Body, maxBodyBytes)
	switch strings.ToLower(r.Header.Get("Content-Encoding")) {
	case "", "identity":
	case "gzip":
		zr, err := gzip.NewReader(src)
		if err != nil {
			return nil, toError(err)
		}
		src = zr
	default:
		return nil, &httpError{status: http.StatusUnsupportedMediaType, message: "Content-Encoding must be gzip or absent"}
	}
	// One byte over the limit is enough to refuse a gzip bomb without inflating it.
	body, err := io.ReadAll(io.LimitReader(src, maxBodyBytes+1))
	if err != nil {
		return nil, toError(err)
	}
	if len(body) > maxBodyBytes {
		return nil, tooLarge
	}
	return body, nil
}

func parseUpload(body []byte) (string, []sample, error) {
	// encoding/json would quietly replace invalid bytes, and the original would be lost once acked.
	if !utf8.Valid(body) {
		return "", nil, badRequest("body isn't valid UTF-8")
	}
	var upload struct {
		Device  string            `json:"device"`
		Samples *[]incomingSample `json:"samples"`
	}
	dec := json.NewDecoder(strings.NewReader(string(body)))
	// A field this server doesn't know would be dropped here and then deleted on the phone.
	dec.DisallowUnknownFields()
	if err := dec.Decode(&upload); err != nil {
		return "", nil, badRequest("invalid JSON: %v", err)
	}
	if _, err := dec.Token(); err != io.EOF {
		return "", nil, badRequest("invalid JSON: something follows the object")
	}
	device := strings.ToLower(upload.Device)
	if !uuidPattern.MatchString(device) {
		return "", nil, badRequest("device must be a UUID")
	}
	if upload.Samples == nil {
		return "", nil, badRequest("samples is missing")
	}
	if n := len(*upload.Samples); n > maxBatch {
		return "", nil, &httpError{status: http.StatusRequestEntityTooLarge, message: fmt.Sprintf("%d samples, at most %d fit in one upload", n, maxBatch)}
	}
	samples := make([]sample, len(*upload.Samples))
	for i, in := range *upload.Samples {
		s, err := in.validate()
		if err != nil {
			return "", nil, &httpError{status: http.StatusBadRequest, message: fmt.Sprintf("samples[%d]: %v", i, err), seq: in.Seq}
		}
		samples[i] = s
	}
	return device, samples, nil
}

func (a *api) getState(w http.ResponseWriter, r *http.Request) error {
	st, err := a.store.state(r.Context())
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, st)
}

func (a *api) getOdometer(w http.ResponseWriter, r *http.Request) error {
	reading, err := a.store.latestOdometer(r.Context())
	if err != nil {
		return err
	}
	if reading == nil {
		return &httpError{status: http.StatusNotFound, message: "no odometer reading yet"}
	}
	return writeJSON(w, http.StatusOK, reading)
}

func (a *api) getOdometerDays(w http.ResponseWriter, r *http.Request) error {
	q, err := parseQuery(r, "from", "to")
	if err != nil {
		return err
	}
	for _, name := range []string{"from", "to"} {
		if v := q.Get(name); v != "" {
			if _, err := time.Parse(time.DateOnly, v); err != nil {
				return badRequest("%s must be YYYY-MM-DD", name)
			}
		}
	}
	rng, err := parseRange(q)
	if err != nil {
		return err
	}
	days, err := a.store.odometerDays(r.Context(), rng)
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, map[string]any{"days": days})
}

func (a *api) getTrips(w http.ResponseWriter, r *http.Request) error {
	q, err := parseQuery(r, "from", "to")
	if err != nil {
		return err
	}
	rng, err := parseRange(q)
	if err != nil {
		return err
	}
	trips, err := a.store.trips(r.Context(), rng)
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusOK, map[string]any{"trips": trips})
}

func (a *api) getSamples(w http.ResponseWriter, r *http.Request) error {
	q, err := parseQuery(r, "key", "from", "to", "limit", "after")
	if err != nil {
		return err
	}
	rng, err := parseRange(q)
	if err != nil {
		return err
	}
	key := q.Get("key")
	if key != "" && !keyPattern.MatchString(key) {
		return badRequest("key must be snake_case")
	}
	limit := defaultPageSize
	if v := q.Get("limit"); v != "" {
		if limit, err = strconv.Atoi(v); err != nil || limit < 1 || limit > maxPageSize {
			return badRequest("limit must be 1 to %d", maxPageSize)
		}
	}
	var after *cursor
	if v := q.Get("after"); v != "" {
		c, err := parseCursor(v)
		if err != nil {
			return badRequest("after: %v", err)
		}
		after = &c
	}
	page, next, err := a.store.samplePage(r.Context(), key, rng, after, limit)
	if err != nil {
		return err
	}
	res := map[string]any{"samples": page, "next": nil}
	if next != nil {
		res["next"] = next.String()
	}
	return writeJSON(w, http.StatusOK, res)
}

func (a *api) getHistory(w http.ResponseWriter, r *http.Request) error {
	q, err := parseQuery(r, "device")
	if err != nil {
		return err
	}
	device := strings.ToLower(q.Get("device"))
	if !uuidPattern.MatchString(device) {
		return badRequest("device must be a UUID")
	}
	h, err := a.store.driveHistory(r.Context(), device)
	if err != nil {
		return err
	}
	return writeZipped(w, r, h)
}

// getCarHealth is about the car. The server's own is getHealth.
func (a *api) getCarHealth(w http.ResponseWriter, r *http.Request) error {
	if _, err := parseQuery(r); err != nil {
		return err
	}
	drives, err := a.store.driveHealth(r.Context())
	if err != nil {
		return err
	}
	return writeZipped(w, r, map[string]any{"drives": drives})
}

// writeZipped zips if the client likes that: years of drives are a few megabytes, and mostly digits.
func writeZipped(w http.ResponseWriter, r *http.Request, body any) error {
	w.Header().Set("Vary", "Accept-Encoding")
	if !strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
		return writeJSON(w, http.StatusOK, body)
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Content-Encoding", "gzip")
	zw := gzip.NewWriter(w)
	if err := errors.Join(json.NewEncoder(zw).Encode(body), zw.Close()); err != nil {
		slog.Warn("response not delivered", "err", err)
	}
	return nil
}

func (a *api) getHealth(w http.ResponseWriter, r *http.Request) error {
	if err := a.store.ping(r.Context()); err != nil {
		slog.Error("health check failed", "err", err)
		return &httpError{status: http.StatusServiceUnavailable, message: "database unavailable"}
	}
	return writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// parseQuery refuses unknown and repeated parameters, so a typo can't silently return the wrong range.
func parseQuery(r *http.Request, allowed ...string) (url.Values, error) {
	q, err := url.ParseQuery(r.URL.RawQuery)
	if err != nil {
		return nil, badRequest("invalid query")
	}
	known := map[string]bool{}
	for _, name := range allowed {
		known[name] = true
	}
	for name, values := range q {
		if !known[name] || len(values) != 1 {
			return nil, badRequest("unknown or repeated parameter %q", name)
		}
	}
	return q, nil
}

// parseRange reads from and to, each a Stockholm date or Unix milliseconds. Both ends are inclusive
// (a date in to means all of that day), and a missing one means no bound.
func parseRange(q url.Values) (timeRange, error) {
	rng := allTime
	if v := q.Get("from"); v != "" {
		start, _, err := parseMoment(v)
		if err != nil {
			return rng, badRequest("from: %v", err)
		}
		rng.from = start
	}
	if v := q.Get("to"); v != "" {
		_, end, err := parseMoment(v)
		if err != nil {
			return rng, badRequest("to: %v", err)
		}
		rng.to = end
	}
	if rng.from > rng.to {
		return rng, badRequest("from is after to")
	}
	return rng, nil
}

// parseMoment returns the first and last millisecond that v covers.
func parseMoment(v string) (start, end int64, err error) {
	if ms, err := strconv.ParseInt(v, 10, 64); err == nil && ms >= 0 {
		return ms, ms, nil
	}
	day, err := time.ParseInLocation(time.DateOnly, v, stockholm)
	if err != nil {
		return 0, 0, errors.New("must be YYYY-MM-DD or Unix milliseconds")
	}
	return day.UnixMilli(), endOfDay(day), nil
}
