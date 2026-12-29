import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";

// The library also calls stop() from an exit hook. After a failed start its
// child has already exited, so waiting for a second exit event would hang.
class TestPostgres extends EmbeddedPostgres {
  private failed = false;

  async launch() {
    let stage = "initialization";
    let output = "";
    this.options.onLog = message => {
      output = (output + message).slice(-4096);
    };
    try {
      await this.initialise();
      stage = "startup";
      output = "";
      await this.start();
    } catch (cause) {
      this.failed = true;
      const detail = output.trim() || (cause instanceof Error ? cause.message : "No diagnostic output.");
      const message = `Test PostgreSQL ${stage} failed on port ${this.options.port}.\n${detail}`;
      await rm(this.options.databaseDir, { recursive: true, force: true }).catch(error => {
        console.error("Failed to remove the temporary PostgreSQL directory", error);
      });
      throw new Error(message, { cause });
    } finally {
      this.options.onLog = () => {};
    }
  }

  override async stop() {
    if (!this.failed) await super.stop();
  }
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
