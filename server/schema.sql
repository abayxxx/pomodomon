-- Pomodomon's metering database.
--
-- Deliberately small. The one thing worth noticing is what is *not* here:
-- there is no column anywhere for the text a user asked about. It is held in
-- memory for the length of one request and never written down.
--
--   wrangler d1 execute pomodomon --file=server/schema.sql

-- One row per copy of the extension. Issued by the server, never invented by
-- the client — that is what makes creating an identity something we can see,
-- count and refuse.
CREATE TABLE IF NOT EXISTS installs (
  install_id     TEXT PRIMARY KEY,
  -- chrome.instanceID, which survives clearing extension storage. Not
  -- tamper-proof; it turns "clear storage" into "fully reinstall".
  instance_id    TEXT,
  registered_at  INTEGER NOT NULL,
  last_seen_at   INTEGER,
  ext_version    TEXT,
  -- Coarse network origin, kept only to spot clusters of registrations. Never
  -- the raw IP: a truncated hash is enough to count with and useless to trace.
  net_hash       TEXT,
  blocked        INTEGER NOT NULL DEFAULT 0,
  license_id     TEXT
);

CREATE INDEX IF NOT EXISTS installs_net ON installs (net_hash, registered_at);

-- Doubles as the rolling-window counter and as cost telemetry. Rows older than
-- 30 days are deleted by cron; the window only ever needs the last 24 hours.
CREATE TABLE IF NOT EXISTS usage (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  install_id  TEXT NOT NULL,
  at          INTEGER NOT NULL,
  mode        TEXT NOT NULL,
  tokens_in   INTEGER NOT NULL DEFAULT 0,
  tokens_out  INTEGER NOT NULL DEFAULT 0,
  latency_ms  INTEGER NOT NULL DEFAULT 0,
  model       TEXT,
  status      TEXT NOT NULL
  -- no text column, and there never will be one
);

CREATE INDEX IF NOT EXISTS usage_window ON usage (install_id, at);

-- Unused until payments land, and created now on purpose: turning the paywall
-- on should be adding endpoints, not restructuring a live database.
CREATE TABLE IF NOT EXISTS licenses (
  license_id    TEXT PRIMARY KEY,
  key_hash      TEXT NOT NULL UNIQUE,
  email         TEXT,
  plan          TEXT NOT NULL,
  starts_at     INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  device_limit  INTEGER NOT NULL DEFAULT 3,
  status        TEXT NOT NULL DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS license_devices (
  license_id   TEXT NOT NULL,
  install_id   TEXT NOT NULL,
  redeemed_at  INTEGER NOT NULL,
  last_used_at INTEGER,
  PRIMARY KEY (license_id, install_id)
);

CREATE TABLE IF NOT EXISTS orders (
  order_id       TEXT PRIMARY KEY,
  install_id     TEXT NOT NULL,
  email          TEXT,
  plan           TEXT NOT NULL,
  amount_idr     INTEGER NOT NULL,
  charge_id      TEXT,
  status         TEXT NOT NULL DEFAULT 'pending',
  created_at     INTEGER NOT NULL,
  paid_at        INTEGER
);
