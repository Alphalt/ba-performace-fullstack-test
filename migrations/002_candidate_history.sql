-- Profile reads include withdrawn rows, which the active-only unique index omits.
CREATE INDEX applications_candidate_history ON applications (candidate_id, id);
