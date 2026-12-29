import { existsSync } from "node:fs";
import EmbeddedPostgres from "embedded-postgres";

const databaseDir = ".postgres";
const postgres = new EmbeddedPostgres({
  databaseDir,
  persistent: true,
  port: 55432,
  user: "postgres",
  password: "local-dev",
  authMethod: "scram-sha-256",
  postgresFlags: ["-h", "127.0.0.1"],
  autoRehydrateSymlinks: true,
});

if (!existsSync(`${databaseDir}/PG_VERSION`)) {
  await postgres.initialise();
}

await postgres.start();
const admin = postgres.getPgClient("postgres", "127.0.0.1");
try {
  await admin.connect();
  const result = await admin.query(
    "SELECT 1 FROM pg_database WHERE datname = $1",
    ["candidate_desk_dev"],
  );
  if (!result.rowCount) {
    await admin.query("CREATE DATABASE candidate_desk_dev");
  }
  console.log("Local database ready. Leave this terminal open. Press Ctrl+C to stop.");
} finally {
  await admin.end();
}
