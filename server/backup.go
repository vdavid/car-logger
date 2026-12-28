package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io/fs"
	"net/url"
	"os"
	"path/filepath"
)

// backup writes a consistent, checked copy of the live database to dest, which must not exist yet.
// It works next to a running server. The file appears under its name only when it's complete.
func backup(ctx context.Context, dbPath, dest string) error {
	dbPath, err := filepath.Abs(dbPath)
	if err != nil {
		return err
	}
	if _, err := os.Lstat(dest); err == nil {
		return fmt.Errorf("%s already exists", dest)
	} else if !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	partial := dest + ".partial"
	if err := os.Remove(partial); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	defer os.Remove(partial)

	// mode=rw: a wrong path must fail, where the default would create and back up an empty database.
	src, err := sql.Open("sqlite", dsn(dbPath, url.Values{"mode": {"rw"}, "_pragma": {"busy_timeout(10000)"}}))
	if err != nil {
		return err
	}
	defer src.Close()
	if _, err := src.ExecContext(ctx, "VACUUM INTO ?", partial); err != nil {
		return fmt.Errorf("copy %s: %w", dbPath, err)
	}
	if err := checkCopy(ctx, partial); err != nil {
		return err
	}
	// VACUUM INTO doesn't sync what it writes.
	if err := syncPath(partial); err != nil {
		return err
	}
	if err := os.Rename(partial, dest); err != nil {
		return err
	}
	return syncPath(filepath.Dir(dest))
}

func checkCopy(ctx context.Context, path string) error {
	path, err := filepath.Abs(path)
	if err != nil {
		return err
	}
	db, err := sql.Open("sqlite", dsn(path, url.Values{"mode": {"ro"}}))
	if err != nil {
		return err
	}
	defer db.Close()
	var result string
	if err := db.QueryRowContext(ctx, "PRAGMA integrity_check").Scan(&result); err != nil {
		return fmt.Errorf("check the copy: %w", err)
	}
	if result != "ok" {
		return fmt.Errorf("the copy fails its integrity check: %s", result)
	}
	var samples int64
	if err := db.QueryRowContext(ctx, "SELECT count(*) FROM samples").Scan(&samples); err != nil {
		return fmt.Errorf("the copy isn't a car-logger database: %w", err)
	}
	return nil
}

func syncPath(path string) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	return errors.Join(f.Sync(), f.Close())
}
