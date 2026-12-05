CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  event_date DATE NOT NULL,
  starts_at TIME NOT NULL,
  ends_at TIME NOT NULL
);

CREATE TABLE IF NOT EXISTS companies (
  id TEXT PRIMARY KEY,
  event_id TEXT REFERENCES events(id),
  name TEXT NOT NULL,
  contact_person TEXT,
  contact_email TEXT,
  contact_phone TEXT,
  location TEXT,
  table_number TEXT,
  accent TEXT DEFAULT '#2563eb',
  pin CHAR(6) UNIQUE,
  roles JSONB NOT NULL DEFAULT '[]'::JSONB
);

ALTER TABLE companies ADD COLUMN IF NOT EXISTS contact_person TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS contact_email TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS contact_phone TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS location TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS pin CHAR(6);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS roles JSONB NOT NULL DEFAULT '[]'::JSONB;

CREATE TABLE IF NOT EXISTS candidates (
  id TEXT PRIMARY KEY,
  event_id TEXT REFERENCES events(id),
  company_id TEXT REFERENCES companies(id),
  name TEXT NOT NULL,
  role TEXT,
  status TEXT NOT NULL DEFAULT 'Waiting',
  outcome TEXT,
  interview_time TEXT,
  table_number TEXT,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  event_id TEXT,
  actor TEXT,
  action TEXT NOT NULL,
  candidate_id TEXT,
  company_id TEXT,
  details JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO events (id, name, event_date, starts_at, ends_at)
VALUES ('job-fair-2026', 'Campus Job Fair', '2026-12-20', '09:00', '16:00')
ON CONFLICT (id) DO NOTHING;
