import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

const command = process.argv[2];
const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("Set DATABASE_URL in .env.local.");
if (command !== "migrate" && command !== "reset") {
  throw new Error("Expected migrate or reset.");
}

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
    const sample = new URL("./sample-data.sql", import.meta.url);
    await client.query(await readFile(sample, "utf8"));
  }
  await client.query("COMMIT");
  console.log(command === "reset" ? "Local sample data restored." : "Schema is up to date.");
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.end();
}
