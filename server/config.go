package main

import (
	"errors"
	"fmt"
)

const (
	defaultListenAddr = "127.0.0.1:26143"
	minTokenLength    = 32
)

type config struct {
	listenAddr string
	dbPath     string
	writeToken string
	readToken  string
}

func loadConfig(getenv func(string) string) (config, error) {
	c := config{
		listenAddr: listenAddr(getenv),
		dbPath:     getenv("CAR_DB_PATH"),
		writeToken: getenv("CAR_WRITE_TOKEN"),
		readToken:  getenv("CAR_READ_TOKEN"),
	}
	if c.dbPath == "" {
		return config{}, errors.New("CAR_DB_PATH is not set")
	}
	if err := checkToken("CAR_WRITE_TOKEN", c.writeToken); err != nil {
		return config{}, err
	}
	if err := checkToken("CAR_READ_TOKEN", c.readToken); err != nil {
		return config{}, err
	}
	if c.writeToken == c.readToken {
		return config{}, errors.New("CAR_WRITE_TOKEN and CAR_READ_TOKEN must be different")
	}
	return c, nil
}

func listenAddr(getenv func(string) string) string {
	if a := getenv("CAR_LISTEN_ADDR"); a != "" {
		return a
	}
	return defaultListenAddr
}

// checkToken never puts the token in its error. It refuses whitespace and control characters because
// no Authorization header could match them: a stray newline would otherwise be a 401 on every request.
func checkToken(name, token string) error {
	if len(token) < minTokenLength {
		return fmt.Errorf("%s must be at least %d characters", name, minTokenLength)
	}
	for _, b := range []byte(token) {
		if b <= ' ' || b > '~' {
			return fmt.Errorf("%s contains whitespace or a character that isn't printable ASCII", name)
		}
	}
	return nil
}
