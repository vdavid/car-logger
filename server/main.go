// Command car-logger-server stores the car's samples and answers reads about them.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

// Docker stops a container after ten seconds, so requests get a little less.
const shutdownGrace = 8 * time.Second

const usage = `usage:
  car-logger-server                run the server
  car-logger-server backup <path>  write a consistent copy of the database
  car-logger-server healthcheck    exit 0 if the server on this machine is healthy`

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:]); err != nil {
		slog.Error("stopped", "err", err)
		stop()
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string) error {
	switch {
	case len(args) == 0:
		c, err := loadConfig(os.Getenv)
		if err != nil {
			return err
		}
		ln, err := net.Listen("tcp", c.listenAddr)
		if err != nil {
			return err
		}
		return serve(ctx, c, ln)
	case len(args) == 2 && args[0] == "backup":
		dbPath := os.Getenv("CAR_DB_PATH")
		if dbPath == "" {
			return errors.New("CAR_DB_PATH is not set")
		}
		return backup(ctx, dbPath, args[1])
	case len(args) == 1 && args[0] == "healthcheck":
		return healthcheck(ctx, listenAddr(os.Getenv))
	default:
		return errors.New(usage)
	}
}

// serve runs until ctx ends, then lets running requests finish before it closes the database.
func serve(ctx context.Context, c config, ln net.Listener) (err error) {
	defer ln.Close()
	s, err := openStore(ctx, c.dbPath)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, s.close()) }()

	srv := &http.Server{
		Handler:           newAPI(s, c).handler(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       time.Minute,
		WriteTimeout:      2 * time.Minute,
		IdleTimeout:       2 * time.Minute,
		MaxHeaderBytes:    16 << 10,
	}
	failed := make(chan error, 1)
	go func() { failed <- srv.Serve(ln) }()
	slog.Info("listening", "addr", ln.Addr().String())

	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}
	slog.Info("shutting down")
	stopCtx, cancel := context.WithTimeout(context.Background(), shutdownGrace)
	defer cancel()
	return srv.Shutdown(stopCtx)
}

func healthcheck(ctx context.Context, addr string) error {
	_, port, err := net.SplitHostPort(addr)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "GET", "http://127.0.0.1:"+port+"/healthz", nil)
	if err != nil {
		return err
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("health check answered %s", res.Status)
	}
	return nil
}
