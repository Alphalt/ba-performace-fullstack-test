import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { expect, test } from "vitest";
import { freePort, startTestPostgres, TestPostgres } from "./postgres";

test("Demo setup requires an explicit target and reset refuses nonlocal URLs", () => {
  const env: NodeJS.ProcessEnv = { NODE_ENV: "test", DATABASE_URL: "postgresql://example.invalid/candidate_desk_dev" };
  const seed = spawnSync(process.execPath, ["scripts/database.mts", "seed"], { env, encoding: "utf8" });
  expect(seed.status).toBe(1);
  expect(seed.stderr).toContain("Set DEMO_DATABASE_URL");
  const reset = spawnSync(process.execPath, ["scripts/database.mts", "reset"], { env, encoding: "utf8" });
  expect(reset.status).toBe(1);
  expect(reset.stderr).toContain("Reset is restricted");
});

test("Demo setup migrates an empty database and refuses to replace existing data", async () => {
  const { postgres, url } = await startTestPostgres(await freePort());
  const db = postgres.getPgClient("postgres", "127.0.0.1");
  const seed = () => spawnSync(process.execPath, ["scripts/database.mts", "seed"], {
    env: { NODE_ENV: "test", DEMO_DATABASE_URL: new URL("/postgres", url).href }, encoding: "utf8",
  });
  try {
    await db.connect();
    expect(seed().status).toBe(0);
    expect((await db.query("SELECT id FROM candidates")).rowCount).toBe(6);
    expect((await db.query("SELECT id FROM applications WHERE candidate_id = 'k6' AND status = 'draft'")).rowCount).toBe(2);
    await db.query("UPDATE candidates SET summary = 'Keep this edit' WHERE id = 'k3'");
    const retry = seed();
    expect(retry.status).toBe(1);
    expect(retry.stderr).toContain("requires empty application tables");
    expect((await db.query("SELECT summary FROM candidates WHERE id = 'k3'")).rows[0].summary).toBe("Keep this edit");
  } finally {
    try {
      await db.end();
    } finally {
      await postgres.stop();
    }
  }
}, 15000);

test("PostgreSQL reports the failed startup stage, port and server log on an occupied port", async () => {
  const blocker = createServer().listen(0, "127.0.0.1");
  try {
    await once(blocker, "listening");
    const address = blocker.address();
    if (!address || typeof address === "string") throw new Error("Expected a local TCP port");
    const attempt = startTestPostgres(address.port).then(cluster => cluster.postgres.stop());
    await expect(attempt).rejects.toThrow(
      new RegExp(`Test PostgreSQL startup failed on port ${address.port}.*FATAL`, "s"),
    );
  } finally {
    blocker.close();
    await once(blocker, "close");
  }
}, 15000);

test("Test diagnostics keep only recent messages and redact credentials and raw errors", () => {
  const postgres = new TestPostgres({ password: "sample-secret" });
  for (let i = 0; i < 20; i++) postgres.record(`line ${i}`);
  postgres.record("PGPASSWORD=another-secret");
  postgres.record("postgresql://admin:other-password@localhost/db");
  const failure = postgres.failure("migration", new Error("Connection failed with sample-secret"));
  expect(failure.message).toContain("line 19");
  expect(failure.message).toContain("Connection failed");
  expect(failure.message).not.toMatch(/line 0|secret|other-password|postgresql:\/\//);
  expect(failure.cause).toBeUndefined();
});
