CREATE TABLE devices (
    id INTEGER PRIMARY KEY,
    uuid TEXT NOT NULL UNIQUE,
    -- Seqs 1 to this one are all stored. Derived from samples, kept so an upload needn't rescan them.
    acked_through INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE signal_keys (
    id INTEGER PRIMARY KEY,
    key TEXT NOT NULL UNIQUE
) STRICT;

-- first_ts and last_ts are derived from samples, so listing trips never scans them.
CREATE TABLE trips (
    id INTEGER PRIMARY KEY,
    device_id INTEGER NOT NULL REFERENCES devices (id),
    uuid TEXT NOT NULL,
    first_ts INTEGER NOT NULL,
    last_ts INTEGER NOT NULL,
    UNIQUE (device_id, uuid)
) STRICT;

CREATE INDEX trips_by_start ON trips (first_ts);

-- Devices, keys, and trips are integers here because their text would be most of the database.
CREATE TABLE samples (
    device_id INTEGER NOT NULL REFERENCES devices (id),
    seq INTEGER NOT NULL CHECK (seq >= 1),
    ts INTEGER NOT NULL,
    trip_id INTEGER NOT NULL REFERENCES trips (id),
    key_id INTEGER NOT NULL REFERENCES signal_keys (id),
    num REAL,
    text TEXT,
    PRIMARY KEY (device_id, seq),
    CHECK ((num IS NULL) <> (text IS NULL))
) STRICT, WITHOUT ROWID;

-- A WITHOUT ROWID table's indexes end with its primary key, so both also give (ts, device_id, seq) order.
CREATE INDEX samples_by_key_ts ON samples (key_id, ts);
CREATE INDEX samples_by_ts ON samples (ts);
