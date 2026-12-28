package main

import (
	"context"
	"database/sql"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestConfig(t *testing.T) {
	w, r := testConfig.writeToken, testConfig.readToken
	for name, c := range map[string]struct {
		db, write, read string
		ok              bool
	}{
		"valid":         {"car.db", w, r, true},
		"no database":   {"", w, r, false},
		"no write":      {"car.db", "", r, false},
		"no read":       {"car.db", w, "", false},
		"short write":   {"car.db", w[1:], r, false},
		"short read":    {"car.db", w, r[1:], false},
		"same tokens":   {"car.db", w, w, false},
		"stray newline": {"car.db", w + "\n", r, false},
	} {
		env := map[string]string{"CAR_DB_PATH": c.db, "CAR_WRITE_TOKEN": c.write, "CAR_READ_TOKEN": c.read}
		_, err := loadConfig(func(k string) string { return env[k] })
		if (err == nil) != c.ok {
			t.Errorf("%s: %v", name, err)
		}
		if err != nil && c.write != "" && strings.Contains(err.Error(), c.write) {
			t.Errorf("%s: the error shows the token", name)
		}
	}
}

func TestReopenKeepsDataAndRefusesNewerDatabase(t *testing.T) {
	// The odd name checks that the path is escaped in the database URI.
	path := filepath.Join(t.TempDir(), "car ?#%41.db")
	for want := range 2 {
		s, err := openStore(t.Context(), path)
		if err != nil {
			t.Fatal(err)
		}
		res, err := s.ingest(t.Context(), deviceA, speeds(1, 2))
		if err != nil {
			t.Fatal(err)
		}
		same(t, res, ingestResult{2, 2 - 2*want, 2 * want})
		if want == 1 {
			if _, err := s.write.Exec("PRAGMA user_version = 99"); err != nil {
				t.Fatal(err)
			}
		}
		if err := s.close(); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := os.Stat(path); err != nil {
		t.Error(err)
	}
	if s, err := openStore(t.Context(), path); err == nil {
		s.close()
		t.Error("opened a database from a newer version")
	}
}

func TestReadPoolCannotWrite(t *testing.T) {
	ts := newTestServer(t)
	if _, err := ts.store.read.Exec("DELETE FROM samples"); err == nil {
		t.Error("the read pool can write")
	}
}

func TestBackupOfALiveDatabase(t *testing.T) {
	path := filepath.Join(t.TempDir(), "car.db")
	s, err := openStore(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.close()
	// These rows are still in the WAL when the backup runs.
	if _, err := s.ingest(t.Context(), deviceA, speeds(1, 2, 4)); err != nil {
		t.Fatal(err)
	}
	dest := filepath.Join(t.TempDir(), "backup.db")
	if err := backup(t.Context(), path, dest); err != nil {
		t.Fatal(err)
	}
	if err := backup(t.Context(), path, dest); err == nil {
		t.Error("overwrote an existing backup")
	}
	restored, err := openStore(t.Context(), dest)
	if err != nil {
		t.Fatal(err)
	}
	defer restored.close()
	res, err := restored.ingest(t.Context(), deviceA, speeds(3, 4))
	if err != nil {
		t.Fatal(err)
	}
	same(t, res, ingestResult{4, 1, 1})
}

func TestBackupRefusesAWrongSource(t *testing.T) {
	dir := t.TempDir()
	missing, foreign, dest := filepath.Join(dir, "typo.db"), filepath.Join(dir, "foreign.db"), filepath.Join(dir, "backup.db")
	db, err := sql.Open("sqlite", dsn(foreign, url.Values{}))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec("CREATE TABLE other (id INTEGER)"); err != nil {
		t.Fatal(err)
	}
	for _, src := range []string{missing, foreign} {
		if err := backup(t.Context(), src, dest); err == nil {
			t.Errorf("backed up %s", src)
		}
	}
	for _, p := range []string{missing, dest, dest + ".partial"} {
		if _, err := os.Stat(p); err == nil {
			t.Errorf("left %s behind", p)
		}
	}
}

// A request that's halfway in when the stop signal comes still gets stored and acked.
func TestGracefulShutdown(t *testing.T) {
	c := testConfig
	c.dbPath = filepath.Join(t.TempDir(), "car.db")
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	addr := ln.Addr().String()
	ctx, stop := context.WithCancel(t.Context())
	defer stop()
	served := make(chan error, 1)
	go func() { served <- serve(ctx, c, ln) }()
	if err := healthcheck(t.Context(), addr); err != nil {
		t.Fatal(err)
	}

	body, feed := io.Pipe()
	req, err := http.NewRequest("POST", "http://"+addr+"/v1/samples", body)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+c.writeToken)
	answered := make(chan int, 1)
	go func() {
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Error(err)
			answered <- 0
			return
		}
		res.Body.Close()
		answered <- res.StatusCode
	}()
	payload := upload(deviceA, speeds(1)...)
	feed.Write(payload[:20])
	time.Sleep(100 * time.Millisecond)
	stop()
	time.Sleep(100 * time.Millisecond)
	feed.Write(payload[20:])
	feed.Close()
	if status := <-answered; status != http.StatusOK {
		t.Errorf("got %d", status)
	}
	if err := <-served; err != nil {
		t.Error(err)
	}
	if err := healthcheck(t.Context(), addr); err == nil {
		t.Error("still healthy after shutdown")
	}
	if fi, err := os.Stat(c.dbPath + "-wal"); err == nil && fi.Size() > 0 {
		t.Error("the WAL wasn't checkpointed")
	}
}
