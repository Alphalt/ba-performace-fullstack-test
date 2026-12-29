import type { PoolClient } from "pg";
import type { Candidate } from "@/domain/eligibility";
import { getPool } from "./pool";

export async function listCandidates(search: string) {
  const result = await getPool().query<Candidate>(
    `SELECT id, name, role, summary
       FROM candidates
      WHERE strpos(lower(name), lower($1)) > 0
         OR strpos(lower(role), lower($1)) > 0
      ORDER BY name, id`,
    [search.trim()],
  );

  return result.rows;
}

export async function updateSummary(db: PoolClient, candidateId: string, summary: string) {
  const result = await db.query<Candidate>(
    "UPDATE candidates SET summary = $2 WHERE id = $1 RETURNING id, name, role, summary",
    [candidateId, summary],
  );
  return result.rows[0];
}

export async function listRecruiters() {
  const result = await getPool().query<{ id: string; name: string }>(
    "SELECT id, name FROM recruiters ORDER BY name, id",
  );
  return result.rows;
}

export async function recruiterExists(db: PoolClient, recruiterId: string) {
  const result = await db.query("SELECT 1 FROM recruiters WHERE id = $1", [recruiterId]);
  return result.rowCount === 1;
}
