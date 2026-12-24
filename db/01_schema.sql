-- Lead follow-up: tables (PostgreSQL 16)
CREATE TABLE settings (key text PRIMARY KEY, value text NOT NULL, note text);

CREATE SEQUENCE lead_no START 1001;
CREATE TABLE leads (
  id serial PRIMARY KEY,
  ref text UNIQUE NOT NULL DEFAULT 'LD-' || nextval('lead_no'),
  created_at timestamptz NOT NULL DEFAULT now(),
  first_name text NOT NULL, last_name text NOT NULL DEFAULT '',
  email text NOT NULL, phone text NOT NULL CHECK (phone ~ '^[1-9][0-9]{9,14}$'),
  lang text NOT NULL CHECK (lang IN ('en','ar')),
  intent text NOT NULL CHECK (intent IN ('buy','rent','sell')),
  property text NOT NULL CHECK (property IN ('apartment','villa','land','office')),
  area text NOT NULL DEFAULT '', budget numeric CHECK (budget > 0),
  timeline text NOT NULL CHECK (timeline IN ('now','quarter','later','unknown')),
  message text NOT NULL DEFAULT '', whatsapp_ok boolean NOT NULL, source text NOT NULL DEFAULT 'website',
  score int, grade text CHECK (grade IN ('hot','warm','cold')), summary text, ai_used boolean,
  hs_contact_id text, hs_deal_id text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','contacted','closed')),
  due_at timestamptz, manager_due_at timestamptz, contacted_at timestamptz
);
CREATE INDEX ON leads (status);

-- One row per thing that must happen for a lead. A failed step is tried again; a finished step never runs twice.
CREATE TABLE tasks (
  id serial PRIMARY KEY,
  lead_id int NOT NULL REFERENCES leads ON DELETE CASCADE,
  step text NOT NULL CHECK (step IN ('welcome','classify','hubspot','alert','late_sales','late_manager')),
  state text NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting','running','done','failed')),
  attempts int NOT NULL DEFAULT 0,
  run_after timestamptz NOT NULL DEFAULT now(), started_at timestamptz, finished_at timestamptz, error text,
  UNIQUE (lead_id, step)
);
CREATE INDEX ON tasks (state, run_after);

CREATE TABLE error_log (id serial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), workflow text, node text, message text, execution text);
