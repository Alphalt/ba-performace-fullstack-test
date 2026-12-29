import { setTimeout as sleep } from "node:timers/promises";
import { expect, test } from "vitest";
import { db, request } from "./server";

// Hold the candidate until both independent requests are visibly waiting in PostgreSQL.
async function waitForWriters(count: number) {
  for (let attempt = 0; attempt < 150; attempt++) {
    const { rows } = await db.query(
      `SELECT DISTINCT pid FROM pg_locks
       WHERE NOT granted AND pid <> pg_backend_pid()`,
    );
    if (rows.length === count) return;
    await sleep(20);
  }
  throw new Error(`Expected ${count} concurrent writers waiting in PostgreSQL`);
}

async function race(
  candidateId: string,
  actions: [() => ReturnType<typeof request>, () => ReturnType<typeof request>],
  first?: number,
) {
  await db.query("BEGIN");
  try {
    await db.query("SELECT id FROM candidates WHERE id = $1 FOR UPDATE", [candidateId]);
    // The unbiased race starts both together. For ordered runs, wait only for
    // the first lock attempt, never for the first response.
    const calls = actions.map(async (action, index) => {
      if (first !== undefined && index !== first) await waitForWriters(1);
      return action();
    });
    await waitForWriters(2);
    await db.query("COMMIT");
    return await Promise.all(calls);
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
}

test.each([
  { order: "simultaneous", first: undefined },
  { order: "Dana reaches the lock first", first: 0 },
  { order: "Omar reaches the lock first", first: 1 },
])("Case 8 — $order", async ({ first }) => {
  const peter = async () => (await db.query(
    `SELECT id, candidate_id, opening_id, status, recruiter_id
     FROM applications WHERE candidate_id = 'k6' ORDER BY opening_id`,
  )).rows;
  const drafts = await peter();
  expect(drafts.map(row => [row.opening_id, row.status])).toEqual([["o1", "draft"], ["o3", "draft"]]);
  const responses = await race("k6", [
    () => request(`/applications/${drafts[0].id}/present`, { recruiterId: "r1" }, 0),
    () => request(`/applications/${drafts[1].id}/present`, { recruiterId: "r2" }, 1),
  ], first);
  const rows = await peter();
  console.log(JSON.stringify({ Dana: responses[0], Omar: responses[1], rows }));
  expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
  const winner = responses.findIndex(r => r.status === 200);
  if (first !== undefined) expect(winner).toBe(first);
  const recruiterId = winner === 0 ? "r1" : "r2";
  expect(responses[winner].body).toEqual({
    id: drafts[winner].id, candidateId: "k6", openingId: drafts[winner].opening_id,
    status: "presented", recruiterId,
  });
  expect(responses[1 - winner].body).toMatchObject({
    code: "RESERVED",
    message: expect.stringContaining(winner === 0 ? "Example Dental" : "Example Roofing"),
  });
  expect(rows).toEqual(drafts.map((row, i) => i === winner
    ? { ...row, status: "presented", recruiter_id: recruiterId }
    : row));
});
