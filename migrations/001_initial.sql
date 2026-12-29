CREATE TABLE recruiters (
  id text PRIMARY KEY,
  name text NOT NULL
);

CREATE TABLE clients (
  id text PRIMARY KEY,
  name text NOT NULL
);

CREATE TABLE openings (
  id text PRIMARY KEY,
  client_id text NOT NULL REFERENCES clients(id),
  title text NOT NULL,
  status text NOT NULL CHECK (status IN ('open', 'closed'))
);

CREATE TABLE candidates (
  id text PRIMARY KEY,
  name text NOT NULL,
  role text NOT NULL,
  summary text NOT NULL DEFAULT ''
);

CREATE TABLE applications (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  candidate_id text NOT NULL REFERENCES candidates(id),
  opening_id text NOT NULL REFERENCES openings(id),
  recruiter_id text REFERENCES recruiters(id),
  status text NOT NULL CHECK (status IN ('draft', 'presented', 'withdrawn'))
);

CREATE UNIQUE INDEX applications_one_active_per_opening
  ON applications (candidate_id, opening_id)
  WHERE status IN ('draft', 'presented');
