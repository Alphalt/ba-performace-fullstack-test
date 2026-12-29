import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import pg from "pg";
import { afterAll, beforeAll, beforeEach } from "vitest";
import { startTestPostgres, type TestPostgres } from "./postgres";

const host = "127.0.0.1";
const servers: ChildProcess[] = [];
export const origins: string[] = [];
let postgres: TestPostgres;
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
  const cluster = await startTestPostgres(await freePort());
  postgres = cluster.postgres;
  const testDatabaseUrl = cluster.url;
  let stage = "database creation";
  try {
    const admin = postgres.getPgClient("postgres", host);
    try {
      await admin.connect();
      await admin.query("CREATE DATABASE candidate_desk_test");
    } finally {
      await admin.end();
    }
    stage = "connection";
    db = new pg.Client({ connectionString: testDatabaseUrl });
    await db.connect();
    stage = "migration";
    execFileSync(process.execPath, ["scripts/database.mts", "migrate"], {
      env: { ...process.env, DATABASE_URL: testDatabaseUrl },
      stdio: "pipe",
    });
  } catch (error) {
    throw postgres.failure(stage, error);
  }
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
  try {
    await db?.end();
  } finally {
    await postgres?.stop();
  }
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
