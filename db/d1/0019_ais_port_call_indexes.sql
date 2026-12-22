-- The 5-minute AIS recorder looks up open port calls per ship and prunes calls older than 400 days.
-- Without these it reads a ship's whole call history, and the whole table, on every tick.
CREATE INDEX IF NOT EXISTS idx_ais_calls_open ON ais_port_calls (mmsi) WHERE departed_utc IS NULL;
CREATE INDEX IF NOT EXISTS idx_ais_calls_arrived ON ais_port_calls (arrived_utc);
