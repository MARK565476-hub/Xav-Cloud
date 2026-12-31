-- Telegram-backed object storage index.
-- Each row describes one logical file. Its bytes are split into chunks
-- and stored as documents in a private Telegram channel. The chunks array
-- holds the Telegram message_id and file_id for each part so the file can
-- be reassembled and deleted later.

CREATE TABLE IF NOT EXISTS telegram_storage_objects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  path TEXT NOT NULL UNIQUE,
  size_bytes BIGINT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  checksum TEXT NOT NULL,
  chunk_count INTEGER NOT NULL,
  chunks JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS telegram_storage_objects_path_idx
  ON telegram_storage_objects (path);

CREATE INDEX IF NOT EXISTS telegram_storage_objects_created_at_idx
  ON telegram_storage_objects (created_at DESC);
