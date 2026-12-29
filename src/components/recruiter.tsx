"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

type Recruiter = { id: string; name: string };
const RecruiterContext = createContext<Recruiter | undefined>(undefined);
const storageKey = "candidate-desk-recruiter";

export function useRecruiter() {
  return useContext(RecruiterContext);
}

export function RecruiterProvider({ children }: { children: ReactNode }) {
  const [recruiters, setRecruiters] = useState<Recruiter[]>([]);
  const [selected, setSelected] = useState("");
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch("/api/recruiters", { signal: controller.signal });
      if (!response.ok) throw new Error();
      const people: Recruiter[] = await response.json();
      if (!people.length) throw new Error();
      setRecruiters(people);
      // sessionStorage keeps Dana and Omar independent in different windows.
      try {
        setSelected(sessionStorage.getItem(storageKey) ?? "");
      } catch {
        // The layout still preserves the selection when storage is unavailable.
      }
    }
    load().catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [attempt]);

  function select(id: string) {
    setSelected(id);
    try {
      sessionStorage.setItem(storageKey, id);
    } catch {
      // Browser storage may be disabled.
    }
  }

  const current = recruiters.find(person => person.id === selected) ?? recruiters[0];
  return (
    <RecruiterContext.Provider value={current}>
      <header className="masthead">
        <div className="wrap topbar">
          <div className="brand">
            <svg width="34" height="34" viewBox="0 0 34 34" fill="none" aria-hidden="true">
              <rect width="34" height="34" rx="9" fill="currentColor" />
              <g stroke="white" strokeWidth="2" strokeLinecap="round">
                <circle cx="14" cy="13" r="3.5" />
                <path d="M7.5 24c0-7 13-7 13 0M22 11h4m-4 5h4m-1 5h1" />
              </g>
            </svg>
            Candidate Desk
          </div>
          {failed ? (
            <button className="secondary" onClick={() => {
              setFailed(false);
              setAttempt(attempt + 1);
            }}>Retry loading recruiters</button>
          ) : (
            <label className="recruiter">
              Recruiter
              <select value={current?.id ?? ""} disabled={!current}
                onChange={event => select(event.target.value)}>
                {!current && <option value="">Loading…</option>}
                {recruiters.map(person => (
                  <option key={person.id} value={person.id}>{person.name}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      </header>
      {children}
    </RecruiterContext.Provider>
  );
}
