import { Pool } from "pg";

// Reuse connections across requests and development hot reloads.
const server = globalThis as typeof globalThis & { candidatePool?: Pool };

export function getPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required.");

  if (!server.candidatePool) {
    server.candidatePool = new Pool({
      connectionString,
      max: 5,
      connectionTimeoutMillis: 5000,
    });
    server.candidatePool.on("error", (error) => {
      console.error("Idle PostgreSQL connection failed", error.message);
    });
  }
  return server.candidatePool;
}
