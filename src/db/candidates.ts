import { getPool } from "./pool";

type Candidate = {
  id: string;
  name: string;
  role: string;
  summary: string;
};

export async function listCandidates(search: string) {
  const result = await getPool().query<Candidate>(
    `SELECT id, name, role, summary
       FROM candidates
      WHERE strpos(lower(name), lower($1)) > 0
         OR strpos(lower(role), lower($1)) > 0
      ORDER BY name, id`,
    [search.trim()],
  );

  return result.rows;
}
