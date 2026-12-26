-- Today's neuron and run totals filter agent_runs by day alone. Without this index every such
-- question read the whole run history, which grows by about a thousand rows a day.
CREATE INDEX IF NOT EXISTS idx_agent_runs_started ON agent_runs (started_utc);
