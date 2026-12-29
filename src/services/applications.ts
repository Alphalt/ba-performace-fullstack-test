import { DatabaseError, type Pool, type PoolClient } from "pg";
import { recruiterExists, updateSummary } from "@/db/candidates";
import { candidateForApplication, insertDraft, readState, updateApplication } from "@/db/applications";
import { getPool } from "@/db/pool";
import { profileFor, type Blocked, type CandidateProfile } from "@/domain/eligibility";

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
  change: (db: PoolClient, candidateId: string) => Promise<T>,
) {
  const db = await getPool().connect();
  try {
    await db.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    const candidateId = "candidateId" in target
      ? target.candidateId
      : await candidateForApplication(db, target.applicationId);
    if (!candidateId) throw new ActionError("NOT_FOUND", "Application not found.");

    // Different drafts share this one row. Only use state read after the lock is granted.
    const lock = await db.query("SELECT id FROM candidates WHERE id = $1 FOR UPDATE", [candidateId]);
    if (!lock.rowCount) throw new ActionError("NOT_FOUND", "Candidate not found.");
    if (!await recruiterExists(db, recruiterId)) {
      throw new ActionError("NOT_FOUND", "Recruiter not found.");
    }

    const result = await change(db, candidateId);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK");
    if (error instanceof DatabaseError && error.code === "23505" &&
        error.constraint === "applications_one_active_per_opening") {
      throw new ActionError("ACTIVE_APPLICATION", "An active application already exists.",
        "View the existing application.");
    }
    throw error;
  } finally {
    db.release();
  }
}

// Use the same profile decisions for GET and locked writes. On writes the database
// connection is the one holding the candidate lock, so this is a fresh statement.
async function loadProfile(db: PoolClient | Pool, candidateId: string): Promise<CandidateProfile> {
  const state = await readState(db, candidateId);
  if (!state) throw new ActionError("NOT_FOUND", "Candidate not found.");
  return profileFor(state);
}

export function getProfile(candidateId: string) {
  return loadProfile(getPool(), candidateId);
}

export function changeStatus(
  applicationId: number, recruiterId: string, status: "presented" | "withdrawn",
) {
  return withCandidate({ applicationId }, recruiterId, async (db, candidateId) => {
    const profile = await loadProfile(db, candidateId);
    const application = profile.applications.find(app => app.id === applicationId);
    if (!application) throw new ActionError("NOT_FOUND", "Application not found.");
    requireAllowed(status === "presented" ? application.present : application.withdraw);
    return updateApplication(db, applicationId, status, recruiterId);
  });
}

export function addDraft(candidateId: string, openingId: string, recruiterId: string) {
  return withCandidate({ candidateId }, recruiterId, async db => {
    const profile = await loadProfile(db, candidateId);
    const opening = profile.openings.find(job => job.id === openingId);
    if (!opening) throw new ActionError("NOT_FOUND", "Opening not found.");
    requireAllowed(opening.add);
    return insertDraft(db, candidateId, openingId, recruiterId);
  });
}

export function editSummary(candidateId: string, summary: string, recruiterId: string) {
  return withCandidate({ candidateId }, recruiterId, db =>
    updateSummary(db, candidateId, summary.trim()));
}
