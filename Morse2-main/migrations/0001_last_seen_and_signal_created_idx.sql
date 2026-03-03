ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "last_seen_at" timestamp;

CREATE INDEX IF NOT EXISTS "signals_created_at_desc_idx"
  ON "signals" ("created_at" DESC);
