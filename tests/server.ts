import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import { afterAll, beforeAll, beforeEach } from "vitest";

const host = "127.0.0.1";
const servers: ChildProcess[] = [];
export const origins: string[] = [];
let postgres: EmbeddedPostgres;
export let db: pg.Client;

async function freePort() {
  const socket = createServer().listen(0, host);
  await once(socket, "listening");
  const address = socket.address();
  socket.close();
  await once(socket, "close");
  if (!address || typeof address === "string") throw new Error("No local port available");
  return address.port;
}

async function startServer(databaseUrl: string) {
  const port = await freePort();
  const origin = `http://${host}:${port}`;
  const server = spawn(process.execPath, [
    "node_modules/next/dist/bin/next", "start", "-H", host, "-p", String(port),
  ], {
    env: { ...process.env, NODE_ENV: "production", DATABASE_URL: databaseUrl },
    stdio: ["ignore", "ignore", "inherit"],
  });
  servers.push(server);
  for (let attempt = 0; attempt < 100 && server.exitCode === null; attempt++) {
    const response = await fetch(origin, { signal: AbortSignal.timeout(2000) }).catch(() => null);
    if (response?.ok) {
      await response.text();
      origins.push(origin);
      return;
    }
    await sleep(50);
  }
  throw new Error("Test server did not become ready");
}

beforeAll(async () => {
  // Generate a dedicated URL. Never accept a developer's or deployment's database for resets.
  const port = await freePort();
  const password = randomUUID();
  const testDatabaseUrl = `postgresql://postgres:${password}@${host}:${port}/candidate_desk_test`;
  postgres = new EmbeddedPostgres({
    databaseDir: await mkdtemp(join(tmpdir(), "candidate-desk-")),
    persistent: false, port, password, user: "postgres",
    authMethod: "scram-sha-256",
    postgresFlags: ["-h", host],
    autoRehydrateSymlinks: true,
    onLog: () => {},
  });
  await postgres.initialise();
  await postgres.start();
  await postgres.createDatabase("candidate_desk_test");
  db = new pg.Client({ connectionString: testDatabaseUrl });
  await db.connect();
  execFileSync(process.execPath, ["scripts/database.mts", "migrate"], {
    env: { ...process.env, DATABASE_URL: testDatabaseUrl },
  });
  await startServer(testDatabaseUrl);
  await startServer(testDatabaseUrl);
}, 60000);

beforeEach(async () => {
  await db.query(await readFile("scripts/sample-data.sql", "utf8"));
});

afterAll(async () => {
  for (const server of servers) {
    if (server.exitCode === null && server.signalCode === null) {
      const exit = once(server, "exit");
      server.kill("SIGTERM");
      await exit;
    }
  }
  await db?.end();
  await postgres?.stop();
}, 20000);

export async function request(path: string, body?: unknown, instance = 0, method = "POST") {
  const response = await fetch(`${origins[instance]}/api${path}`, {
    method: body === undefined ? "GET" : method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  return { status: response.status, body: await response.json() };
}
