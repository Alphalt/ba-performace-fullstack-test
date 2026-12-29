import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";

// The library also calls stop() from an exit hook. After a failed start its
// child has already exited, so waiting for a second exit event would hang.
export class TestPostgres extends EmbeddedPostgres {
  private failed = false;
  private recent: string[] = [];

  record(message: unknown) {
    const text = message instanceof Error ? message.message : String(message ?? "");
    const safe = text
      .replaceAll(this.options.password, "[redacted]")
      .replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted URL]")
      .replace(/\b(?:pgpassword|password)\s*[:=].*/gi, "password=[redacted]");
    this.recent = [...this.recent, ...safe.split(/\r?\n/).filter(Boolean)]
      .slice(-12).map(line => line.slice(-512));
  }

  failure(stage: string, cause: unknown) {
    this.record(cause);
    const detail = this.recent.join("\n") || "No diagnostic output.";
    // A raw cause can contain the connection URL and is printed separately by Vitest.
    return new Error(`Test PostgreSQL ${stage} failed on port ${this.options.port}.\n${detail}`);
  }

  async launch() {
    let stage = "initialization";
    this.options.onLog = message => this.record(message);
    this.options.onError = error => this.record(error);
    try {
      await this.initialise();
      stage = "startup";
      this.recent = [];
      await this.start();
    } catch (cause) {
      this.failed = true;
      await rm(this.options.databaseDir, { recursive: true, force: true }).catch(error => {
        this.record(error);
      });
      throw this.failure(stage, cause);
    }
  }

  override async stop() {
    if (!this.failed) await super.stop();
  }
}

export async function freePort() {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const address = socket.address();
  socket.close();
  await once(socket, "close");
  if (!address || typeof address === "string") throw new Error("No local port available");
  return address.port;
}

export async function startTestPostgres(port: number) {
  const password = randomUUID();
  const postgres = new TestPostgres({
    databaseDir: await mkdtemp(join(tmpdir(), "candidate-desk-")),
    persistent: false, port, password, user: "postgres",
    authMethod: "scram-sha-256",
    postgresFlags: ["-h", "127.0.0.1"],
    autoRehydrateSymlinks: true,
  });
  await postgres.launch();
  const url = `postgresql://postgres:${password}@127.0.0.1:${port}/candidate_desk_test`;
  return { postgres, url };
}
