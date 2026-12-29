import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

const command = process.argv[2];
if (command !== "migrate" && command !== "reset" && command !== "seed") {
  throw new Error("Expected migrate, reset or seed.");
}
const variable = command === "seed" ? "DEMO_DATABASE_URL" : "DATABASE_URL";
const connectionString = process.env[variable];
if (!connectionString) throw new Error(`Set ${variable} before running ${command}.`);

if (command === "reset") {
  const url = new URL(connectionString);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" ||
    url.pathname !== "/candidate_desk_dev" ||
    url.search
  ) {
    throw new Error("Reset is restricted to candidate_desk_dev on 127.0.0.1 without URL options.");
  }
}

const client = new pg.Client({ connectionString });

async function migrate() {
  await client.query("CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY)");
  const directory = new URL("../migrations/", import.meta.url);
  const files = (await readdir(directory)).filter((file) => file.endsWith(".sql")).sort();
  for (const file of files) {
    const applied = await client.query(
      "SELECT 1 FROM schema_migrations WHERE filename = $1",
      [file],
    );
    if (applied.rowCount) continue;

    await client.query(await readFile(new URL(file, directory), "utf8"));
    await client.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [file]);
  }
}

await client.connect();
try {
  await client.query("BEGIN");
  await migrate();
  if (command === "reset") {
    await client.query("TRUNCATE applications, candidates, openings, clients, recruiters RESTART IDENTITY");
  }
  if (command === "seed") {
    // Keep other writers out between the emptiness check and the inserts.
    await client.query("LOCK TABLE recruiters, clients, openings, candidates, applications IN SHARE ROW EXCLUSIVE MODE");
    const data = await client.query(`
      SELECT 1 WHERE EXISTS (SELECT FROM recruiters) OR EXISTS (SELECT FROM clients)
        OR EXISTS (SELECT FROM openings) OR EXISTS (SELECT FROM candidates)
        OR EXISTS (SELECT FROM applications)
    `);
    if (data.rowCount) throw new Error("Demo initialization requires empty application tables.");
  }
  if (command !== "migrate") {
    const sample = new URL("./sample-data.sql", import.meta.url);
    await client.query(await readFile(sample, "utf8"));
  }
  await client.query("COMMIT");
  console.log({
    migrate: "Schema is up to date.",
    reset: "Local sample data restored.",
    seed: "Demo sample data inserted.",
  }[command]);
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.end();
}
