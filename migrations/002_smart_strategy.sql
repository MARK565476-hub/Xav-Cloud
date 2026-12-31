-- Add the "smart" scheduling strategy and make it the default.
ALTER TABLE dispatcher_settings DROP CONSTRAINT IF EXISTS dispatcher_settings_strategy_check;
ALTER TABLE dispatcher_settings
  ADD CONSTRAINT dispatcher_settings_strategy_check
  CHECK (strategy IN ('smart', 'least_loaded', 'capability_based', 'round_robin', 'priority_aware'));
ALTER TABLE dispatcher_settings ALTER COLUMN strategy SET DEFAULT 'smart';
UPDATE dispatcher_settings SET strategy = 'smart', updated_at = now() WHERE strategy = 'least_loaded';
