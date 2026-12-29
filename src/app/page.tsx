import Link from "next/link";
import { listCandidates } from "@/db/candidates";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type PageProps = {
  searchParams: Promise<{ q?: string | string[] }>;
};

export default async function CandidatesPage({ searchParams }: PageProps) {
  const { q } = await searchParams;
  const search = typeof q === "string" ? q.trim() : "";
  const candidates = await listCandidates(search);

  return (
    <>
      <div className="toolbar">
        <h1>Candidates <span className="count">{candidates.length}</span></h1>
        <form action="/" role="search" key={search}>
          <label className="search-field">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="7" />
              <path d="m16 16 5 5" strokeLinecap="round" />
            </svg>
            <input type="search" name="q" aria-label="Search by name or role"
              placeholder="Search by name or role" defaultValue={search} />
          </label>
          <button type="submit">Search</button>
        </form>
      </div>
      {search && (
        <p className="filter">
          Results for <strong>“{search}”</strong> <Link href="/">Clear search</Link>
        </p>
      )}
      {candidates.length === 0 ? (
        <p className="empty">No candidates found. Try another name or role.</p>
      ) : (
        <ul className="directory" aria-label="Candidates">
          <li className="columns" aria-hidden="true">
            <span>Name</span><span>Role</span><span>Summary</span>
          </li>
          {candidates.map(({ id, name, role, summary }) => (
            <li key={id} className="candidate">
              <div className="person">
                <span className="avatar" aria-hidden="true">
                  {name.split(" ").map((part) => part[0]).slice(0, 2).join("")}
                </span>
                {name}
              </div>
              <span className="role">{role}</span>
              <span className="summary">
                {summary || <span className="missing">No summary yet</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
