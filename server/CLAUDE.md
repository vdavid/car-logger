# Server

The Go backend: one binary, one SQLite file. The contract is `../docs/architecture.md` ("Sample" and "Server API").

- Run the tools through mise from here: `go vet ./...`, `gofmt -l .`, `go test -race ./...`. After a change to a query or an index, also run
  `CAR_VOLUME_TEST=1 go test -run TestVolume -v .` (two million samples).
- Env: `CAR_DB_PATH`, `CAR_WRITE_TOKEN`, `CAR_READ_TOKEN`, and `CAR_LISTEN_ADDR` (default `127.0.0.1:26143`).
- Subcommands: `backup <path>` (safe next to a running server, never overwrites) and `healthcheck` (the image has no shell or curl).

## Decisions

- **The phone deletes what's acked, so a lost row is lost for good.** The ack is computed inside the upload's transaction and sent after its
  commit, with WAL and `synchronous=FULL`. The server won't start if SQLite didn't accept both.
- **Refuse, don't drop.** An unknown JSON field, invalid UTF-8, or one bad sample refuses the whole batch, so the data stays on the phone.
  The cost: a new field in the upload has to reach the server before the app sends it.
- **Seqs start at 1**, and `acked_through` is inclusive: `n` means 1 to `n` are all stored, 0 means seq 1 is missing.
- **`acked_through`, and a trip's `first_ts` and `last_ts`, are derived from `samples`** and updated with them. A migration that touches
  samples has to recompute them.
- **Ranges are inclusive at both ends.** A date is a whole Stockholm day, 23 or 25 hours long at the DST changes. Never add 24 hours to get
  the next one.
- **Odometer reads match `odometer_km` exactly**, so `odometer_km_rejected` shows up in `/v1/state` and `/v1/samples` only.
- "Latest" goes by `ts`, since a reinstall starts `seq` over.

## Traps

- **Restoring an older backup can leave a gap the phone can't fill**, since it deletes a sample after its second 200 (docs/architecture.md). `acked_through` then
  stays there for good. That's harmless: nothing decides by it.
- Migrations are numbered files that run once, counted in `user_version`. Add a new one; don't edit one that has run on a real database.
- Reads go through the `query_only` pool. The write pool has one connection, so a second query inside `ingest` must use its `tx`, or it deadlocks.
- The data directory needs to be writable by `1000:100`, and on a local disk: WAL doesn't work over a network share.
