import Form from "next/form";
import { Avatar } from "@/components/avatar";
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
        <Form action="/" role="search" key={search}>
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
        </Form>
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
          {candidates.map(candidate => (
            <li key={candidate.id}>
              <Link className="candidate" aria-label={candidate.name}
                href={{ pathname: `/candidates/${candidate.id}`, query: search ? { q: search } : {} }}>
                <span className="person">
                  <Avatar candidate={candidate} />
                  {candidate.name}
                </span>
                <span className="role">{candidate.role}</span>
                <span className="summary">
                  {candidate.summary || <span className="missing">No summary yet</span>}
                </span>
                <svg className="chevron" width="18" height="18" viewBox="0 0 20 20"
                  fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d="m7 4 6 6-6 6" />
                </svg>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
