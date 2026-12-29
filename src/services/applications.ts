import type { PoolClient } from "pg";
import { readState, updateApplication } from "@/db/applications";
import { getPool } from "@/db/pool";
import { canPresent, reservationFor, type Blocked, type CandidateState } from "@/domain/eligibility";

export class ActionError extends Error {
  constructor(readonly code: Blocked["code"] | "NOT_FOUND", message: string, readonly nextStep?: string) {
    super(message);
  }
}

function requireAllowed(decision: { allowed: true } | Blocked) {
  if (!decision.allowed) throw new ActionError(decision.code, decision.message, decision.nextStep);
}

type Target = { candidateId: string } | { applicationId: number };

async function withCandidate<T>(
  target: Target, recruiterId: string,
  change: (db: PoolClient, state: CandidateState) => Promise<T>,
) {
  const db = await getPool().connect();
  try {
    await db.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    const candidateId = "candidateId" in target ? target.candidateId :
      (await db.query<{ candidate_id: string }>(
        "SELECT candidate_id FROM applications WHERE id = $1", [target.applicationId],
      )).rows[0]?.candidate_id;
    if (!candidateId) throw new ActionError("NOT_FOUND", "Application not found.");

    // Different drafts share this one row. Only use state read after the lock is granted.
    const lock = await db.query("SELECT id FROM candidates WHERE id = $1 FOR UPDATE", [candidateId]);
    if (!lock.rowCount) throw new ActionError("NOT_FOUND", "Candidate not found.");
    const state = await readState(db, candidateId);
    const recruiter = await db.query("SELECT 1 FROM recruiters WHERE id = $1", [recruiterId]);
    if (!recruiter.rowCount) throw new ActionError("NOT_FOUND", "Recruiter not found.");

    const result = await change(db, state);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

export function present(applicationId: number, recruiterId: string) {
  return withCandidate({ applicationId }, recruiterId, async (db, state) => {
    const application = state.applications.find(app => app.id === applicationId);
    if (!application) throw new ActionError("NOT_FOUND", "Application not found.");
    const opening = state.openings.find(job => job.id === application.openingId);
    if (!opening) throw new ActionError("NOT_FOUND", "Opening not found.");
    requireAllowed(canPresent(application, opening, reservationFor(state), state.candidate.summary));
    return updateApplication(db, applicationId, "presented", recruiterId);
  });
}
