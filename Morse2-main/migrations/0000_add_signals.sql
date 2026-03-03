CREATE TABLE IF NOT EXISTS "signals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "type" text NOT NULL,
  "title" text NOT NULL,
  "description" text NOT NULL,
  "source" text NOT NULL,
  "source_url" text NOT NULL,
  "tags" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "relevance_score" integer DEFAULT 0,
  "created_at" timestamp DEFAULT now(),
  "fetched_at" timestamp DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "signals_type_idx" ON "signals" ("type");
CREATE INDEX IF NOT EXISTS "signals_tags_gin_idx" ON "signals" USING gin ("tags");
