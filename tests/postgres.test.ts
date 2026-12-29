import { once } from "node:events";
import { createServer } from "node:net";
import { expect, test } from "vitest";
import { startTestPostgres, TestPostgres } from "./postgres";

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
