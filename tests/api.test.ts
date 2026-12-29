import { setTimeout as sleep } from "node:timers/promises";
import { expect, test } from "vitest";
import type { CandidateProfile } from "../src/domain/eligibility";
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
  const calls: ReturnType<typeof request>[] = [];
  try {
    await db.query("SELECT id FROM candidates WHERE id = $1 FOR UPDATE", [candidateId]);
    // The ordered runs wait for the first lock attempt, never for a response.
    const start = first ?? 0;
    calls[start] = actions[start]();
    if (first !== undefined) await waitForWriters(1);
    calls[1 - start] = actions[1 - start]();
    await waitForWriters(2);
  } finally {
    // Release the test lock even if the overlap check fails. Finish both requests
    // before the next test can restore its fixtures.
    await db.query("ROLLBACK");
    await Promise.allSettled(calls);
  }
  return Promise.all(calls);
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
  console.log([
    `Dana HTTP ${responses[0].status} ${JSON.stringify(responses[0].body)}`,
    `Omar HTTP ${responses[1].status} ${JSON.stringify(responses[1].body)}`,
    ...rows.map(row => `PostgreSQL ${JSON.stringify(row)}`),
  ].join("\n"));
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

async function profile(id: string) {
  const result = await request(`/candidates/${id}`);
  expect(result.status).toBe(200);
  return result.body as CandidateProfile;
}

function add(candidateId: string, openingId: string) {
  return request("/applications", { candidateId, openingId, recruiterId: "r1" });
}

function present(id: number) {
  return request(`/applications/${id}/present`, { recruiterId: "r2" });
}

function withdraw(id: number) {
  return request(`/applications/${id}/withdraw`, { recruiterId: "r1" });
}

function edit(candidateId: string, summary: string) {
  return request(`/candidates/${candidateId}`, { recruiterId: "r1", summary }, 0, "PATCH");
}

async function saved(candidateId: string) {
  const result = await db.query(
    "SELECT opening_id, status FROM applications WHERE candidate_id = $1 ORDER BY id",
    [candidateId],
  );
  return result.rows.map(row => [row.opening_id, row.status]);
}

test("Case 1 — Lucia can be added to Customer Support Agent in a single request", async () => {
  const before = await profile("k1");
  expect(before.openings).toHaveLength(5);
  expect(before.openings.find(job => job.id === "o1")?.add.allowed).toBe(true);
  const response = await add("k1", "o1");
  expect(response).toMatchObject({ status: 201, body: {
    candidateId: "k1", openingId: "o1", recruiterId: "r1", status: "draft",
  } });
  expect(await saved("k1")).toEqual([["o1", "draft"]]);
});

test("Case 2 — Tomas is reserved for Example Dental and can join Office Assistant", async () => {
  const before = await profile("k2");
  const reason = before.openings.find(job => job.id === "o3")?.add;
  expect(reason).toMatchObject({
    allowed: false, code: "RESERVED", message: expect.stringContaining("Example Dental"),
    nextStep: expect.stringContaining("Withdraw all"),
  });
  expect(before.openings.find(job => job.id === "o2")?.add.allowed).toBe(true);
  const denied = await request("/applications", {
    candidateId: "k2", openingId: "o3", recruiterId: "r1", clientId: "c1", status: "draft",
  });
  expect(denied).toMatchObject({ status: 409, body: { code: "RESERVED" } });
  expect({ ...denied.body, allowed: false }).toEqual(reason);
  expect((await add("k2", "o2")).status).toBe(201);
  expect(await saved("k2")).toEqual([["o1", "presented"], ["o2", "draft"]]);
});

test("Case 3 — withdrawal releases Tomas immediately", async () => {
  const { applications } = await profile("k2");
  expect((await withdraw(applications[0].id)).status).toBe(200);
  expect((await profile("k2")).reservation).toBeNull();
  expect((await add("k2", "o3")).status).toBe(201);
  expect(await saved("k2")).toEqual([["o1", "withdrawn"], ["o3", "draft"]]);
});

test("Case 4 — Naledi can draft before editing her summary and present the same row afterward", async () => {
  const draft = await add("k3", "o4");
  expect(draft.status).toBe(201);
  const { id } = draft.body;
  expect((await profile("k3")).applications[0].present).toMatchObject({
    allowed: false, code: "SUMMARY_REQUIRED", nextStep: "Edit summary.",
  });
  expect(await present(id)).toMatchObject({ status: 422, body: { code: "SUMMARY_REQUIRED" } });
  expect(await saved("k3")).toEqual([["o4", "draft"]]);
  expect(await edit("k3", "  Supports customers.  ")).toMatchObject({
    status: 200, body: { summary: "Supports customers." },
  });
  expect((await profile("k3")).applications[0].present.allowed).toBe(true);
  expect(await present(id)).toMatchObject({ status: 200, body: { id, status: "presented" } });
  expect(await saved("k3")).toEqual([["o4", "presented"]]);
});

test("Case 5 — Ivan sees his existing draft and cannot duplicate it", async () => {
  const ivan = await profile("k4");
  expect(ivan.openings.find(job => job.id === "o3")).toMatchObject({
    activeApplicationId: ivan.applications[0].id,
    add: { allowed: false, code: "ACTIVE_APPLICATION", message: expect.stringContaining("draft") },
  });
  expect(await add("k4", "o3")).toMatchObject({ status: 409, body: { code: "ACTIVE_APPLICATION" } });
  expect(await saved("k4")).toEqual([["o3", "draft"]]);
});

test("Case 6 — Carla's withdrawal stays in history beside her new draft", async () => {
  const carla = await profile("k5");
  const draft = await add("k5", "o4");
  expect(draft.status).toBe(201);
  expect(draft.body.id).not.toBe(carla.applications[0].id);
  expect(await saved("k5")).toEqual([["o4", "withdrawn"], ["o4", "draft"]]);
});

test("Case 7 — Bookkeeper remains visible and rejects additions", async () => {
  const closed = (await profile("k1")).openings.find(job => job.id === "o5");
  expect(closed).toMatchObject({
    title: "Bookkeeper", status: "closed",
    add: { allowed: false, code: "CLOSED", nextStep: "Choose an open position." },
  });
  expect(await add("k1", "o5")).toMatchObject({ status: 409, body: { code: "CLOSED" } });
  expect(await saved("k1")).toEqual([]);
});

test("Two servers adding the same candidate and opening save one draft", async () => {
  const results = await race("k1", [
    () => add("k1", "o1"),
    () => request("/applications", { candidateId: "k1", openingId: "o1", recruiterId: "r2" }, 1),
  ]);
  expect(results.map(result => result.status).sort()).toEqual([201, 409]);
  expect(results.find(result => result.status === 409)?.body.code).toBe("ACTIVE_APPLICATION");
  expect(await saved("k1")).toEqual([["o1", "draft"]]);
});

test("Only the last withdrawal releases two presentations for the same client", async () => {
  const first = (await profile("k2")).applications[0];
  const second = await add("k2", "o2");
  expect((await present(second.body.id)).status).toBe(200);
  expect(await saved("k2")).toEqual([["o1", "presented"], ["o2", "presented"]]);
  expect((await withdraw(first.id)).status).toBe(200);
  expect((await profile("k2")).reservation?.clientId).toBe("c1");
  expect((await add("k2", "o3")).status).toBe(409);
  expect((await withdraw(second.body.id)).status).toBe(200);
  expect((await add("k2", "o3")).status).toBe(201);
  expect(await saved("k2")).toEqual([["o1", "withdrawn"], ["o2", "withdrawn"], ["o3", "draft"]]);
});

test("Drafts across clients remain independent until presentation and survive a conflict", async () => {
  const first = await add("k1", "o1");
  const second = await add("k1", "o3");
  expect((await profile("k1")).reservation).toBeNull();
  expect((await present(first.body.id)).status).toBe(200);
  const reserved = await profile("k1");
  expect(reserved.applications[1].present).toMatchObject({ allowed: false, code: "RESERVED" });
  expect((await present(second.body.id)).status).toBe(409);
  expect(await saved("k1")).toEqual([["o1", "presented"], ["o3", "draft"]]);
  expect((await withdraw(first.body.id)).status).toBe(200);
  expect((await present(second.body.id)).status).toBe(200);
});

test("Clearing a summary blocks new presentations and keeps the current reservation", async () => {
  const draft = await add("k2", "o2");
  expect((await edit("k2", " \t\n ")).body.summary).toBe("");
  expect(await present(draft.body.id)).toMatchObject({ status: 422, body: { code: "SUMMARY_REQUIRED" } });
  expect((await profile("k2")).reservation?.clientName).toBe("Example Dental");
  expect(await saved("k2")).toEqual([["o1", "presented"], ["o2", "draft"]]);
});

test("A closed opening blocks presentation and still allows withdrawal", async () => {
  const draft = (await profile("k4")).applications[0];
  await db.query("UPDATE openings SET status = 'closed' WHERE id = 'o3'");
  expect(await present(draft.id)).toMatchObject({ status: 409, body: { code: "CLOSED" } });
  expect((await withdraw(draft.id)).status).toBe(200);
  expect(await saved("k4")).toEqual([["o3", "withdrawn"]]);
});

test("Withdrawn applications cannot be presented or withdrawn again", async () => {
  const history = (await profile("k5")).applications[0];
  expect(history.present.allowed).toBe(false);
  expect(history.withdraw.allowed).toBe(false);
  expect(await present(history.id)).toMatchObject({ status: 409, body: { code: "INVALID_STATUS" } });
  expect(await withdraw(history.id)).toMatchObject({ status: 409, body: { code: "INVALID_STATUS" } });
  expect(await saved("k5")).toEqual([["o4", "withdrawn"]]);
});

test("An existing presentation blocks both re-presentation and another active application", async () => {
  const application = (await profile("k2")).applications[0];
  expect((await present(application.id)).status).toBe(409);
  expect((await add("k2", "o1")).status).toBe(409);
  expect(await saved("k2")).toEqual([["o1", "presented"]]);
});

test("Recruiters and candidate search use the sample data and literal matching", async () => {
  expect((await request("/recruiters")).body).toEqual([{ id: "r1", name: "Dana" }, { id: "r2", name: "Omar" }]);
  expect((await request("/candidates")).body).toHaveLength(6);
  expect((await request("/candidates?q=SUPPORT")).body).toHaveLength(5);
  expect((await request("/candidates?q=peter")).body).toEqual([expect.objectContaining({ id: "k6" })]);
  expect((await request("/candidates?q=%25")).body).toEqual([]);
});

test("Invalid input and missing resources do not change data", async () => {
  expect((await request("/applications", null)).status).toBe(400);
  expect((await request("/applications", { candidateId: "k1", openingId: "o1" })).status).toBe(400);
  expect((await request("/applications/1.5/present", { recruiterId: "r1" })).status).toBe(400);
  expect((await request("/candidates/k1", { summary: 3, recruiterId: "r1" }, 0, "PATCH")).status).toBe(400);
  expect((await request("/candidates/missing")).status).toBe(404);
  expect((await add("missing", "o1")).status).toBe(404);
  expect((await add("k1", "missing")).status).toBe(404);
  expect((await present(9999)).status).toBe(404);
  expect((await request("/applications", {
    candidateId: "k1", openingId: "o1", recruiterId: "missing",
  })).status).toBe(404);
  expect(await saved("k1")).toEqual([]);
});

test("A presentation waiting behind a summary edit checks the newly cleared summary", async () => {
  const draft = (await profile("k4")).applications[0];
  const [editResult, presentation] = await race("k4", [
    () => edit("k4", "  "),
    () => request(`/applications/${draft.id}/present`, { recruiterId: "r2" }, 1),
  ], 0);
  expect(editResult.status).toBe(200);
  expect(presentation).toMatchObject({ status: 422, body: { code: "SUMMARY_REQUIRED" } });
  expect(await saved("k4")).toEqual([["o3", "draft"]]);
});

test("An add waiting behind the last withdrawal sees the released reservation", async () => {
  const application = (await profile("k2")).applications[0];
  const [withdrawal, addition] = await race("k2", [
    () => withdraw(application.id),
    () => request("/applications", { candidateId: "k2", openingId: "o3", recruiterId: "r2" }, 1),
  ], 0);
  expect(withdrawal.status).toBe(200);
  expect(addition.status).toBe(201);
  expect(await saved("k2")).toEqual([["o1", "withdrawn"], ["o3", "draft"]]);
});
