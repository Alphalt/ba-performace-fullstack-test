import { once } from "node:events";
import { createServer } from "node:net";
import { expect, test } from "vitest";
import { startTestPostgres } from "./postgres";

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
