import type { Pool, PoolClient } from "pg";
import type { Application, CandidateState } from "@/domain/eligibility";

// One statement gives profile readers a consistent snapshot across all three collections.
export async function readState(db: Pool | PoolClient, candidateId: string) {
  const result = await db.query<CandidateState>(
    `SELECT to_jsonb(c) AS candidate,
       ARRAY(SELECT json_build_object(
         'id', o.id, 'title', o.title, 'status', o.status,
         'clientId', o.client_id, 'clientName', cl.name)
         FROM openings o JOIN clients cl ON cl.id = o.client_id ORDER BY o.id) AS openings,
       ARRAY(SELECT json_build_object(
         'id', a.id, 'candidateId', a.candidate_id, 'openingId', a.opening_id,
         'status', a.status, 'recruiterId', a.recruiter_id)
         FROM applications a WHERE a.candidate_id = c.id ORDER BY a.id) AS applications
     FROM candidates c WHERE c.id = $1`,
    [candidateId],
  );
  return result.rows[0];
}

export async function updateApplication(
  db: PoolClient, id: number, status: "presented" | "withdrawn", recruiterId: string,
) {
  const result = await db.query<Application>(
    `UPDATE applications SET status = $2, recruiter_id = $3 WHERE id = $1
     RETURNING id, candidate_id AS "candidateId", opening_id AS "openingId",
               status, recruiter_id AS "recruiterId"`,
    [id, status, recruiterId],
  );
  return result.rows[0];
}

export async function insertDraft(
  db: PoolClient, candidateId: string, openingId: string, recruiterId: string,
) {
  const result = await db.query<Application>(
    `INSERT INTO applications (candidate_id, opening_id, status, recruiter_id)
     VALUES ($1, $2, 'draft', $3)
     RETURNING id, candidate_id AS "candidateId", opening_id AS "openingId",
               status, recruiter_id AS "recruiterId"`,
    [candidateId, openingId, recruiterId],
  );
  return result.rows[0];
}

export async function candidateForApplication(db: PoolClient, applicationId: number) {
  const result = await db.query<{ candidate_id: string }>(
    "SELECT candidate_id FROM applications WHERE id = $1", [applicationId],
  );
  return result.rows[0]?.candidate_id;
}
