"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CandidateProfile } from "@/domain/eligibility";
import { Avatar } from "./avatar";
import { useProfile } from "./use-profile";

type Job = CandidateProfile["openings"][number];
type Application = CandidateProfile["applications"][number];

const eligibilityLabels = {
  AVAILABLE: "Available",
  RESERVED: "Reserved",
  ACTIVE_APPLICATION: "Already applied",
  CLOSED: "Closed",
  SUMMARY_REQUIRED: "Summary required",
  INVALID_STATUS: "Unavailable",
};

function JobInfo({ job, application }: { job: Job; application?: Application }) {
  const eligibility = job.add.allowed ? "AVAILABLE" : job.add.code;
  return (
    <div className="job-info">
      <div className="job-heading">
        <h3 id={application ? `title-${application.id}` : job.id}>{job.title}</h3>
        {!application && (
          <span className="badge eligibility" data-eligibility={eligibility}>
            {eligibilityLabels[eligibility]}
          </span>
        )}
      </div>
      <div className="job-meta">
        {job.clientName}
        {application ? (
          <span className={`badge ${application.status}`}>
            {application.status[0].toUpperCase() + application.status.slice(1)}
          </span>
        ) : (
          <span className="job-status">{job.status === "open" ? "Open position" : "Closed position"}</span>
        )}
      </div>
    </div>
  );
}

function OpeningRow({ job, disabled, add }: {
  job: Job;
  disabled: boolean;
  add: () => void;
}) {
  const { activeApplicationId, add: decision } = job;
  const row = useRef<HTMLElement>(null);
  const viewLink = useRef<HTMLAnchorElement>(null);

  useLayoutEffect(() => {
    if (activeApplicationId && document.activeElement === row.current) {
      viewLink.current?.focus();
    }
  }, [activeApplicationId]);

  return (
    <article className="opening" ref={row} aria-label={job.title} id={`opening-${job.id}`} tabIndex={-1}>
      <JobInfo job={job} />
      {decision.allowed ? (
        <button disabled={disabled} aria-describedby={job.id} onClick={event => {
          // Keep keyboard focus on a stable element while the button is replaced.
          if (event.detail === 0) row.current?.focus({ preventScroll: true });
          add();
        }}>
          <span aria-hidden="true">+ </span>Add as draft
        </button>
      ) : (
        <>
          {activeApplicationId ? (
            <a ref={viewLink} href={`#application-${activeApplicationId}`} aria-describedby={job.id}>
              View application
            </a>
          ) : decision.code === "RESERVED" && (
            <a href="#applications">View applications</a>
          )}
          <p className="reason">
            {decision.message} {decision.code !== "ACTIVE_APPLICATION" && decision.nextStep}
          </p>
        </>
      )}
    </article>
  );
}

function ApplicationRow({ application, job, disabled, edit, present, withdraw }: {
  application: Application;
  job: Job;
  disabled: boolean;
  edit: () => void;
  present: () => void;
  withdraw: () => void;
}) {
  const { id, status, present: decision } = application;
  const blocked = status === "draft" && !decision.allowed;
  return (
    <article className="application" aria-label={job.title} id={`application-${id}`} tabIndex={-1}>
      <JobInfo job={job} application={application} />
      {blocked && (
        <p className="reason">
          {decision.message} {decision.code !== "SUMMARY_REQUIRED" && decision.nextStep}
        </p>
      )}
      {application.withdraw.allowed && (
        <div className="actions">
          {decision.allowed && (
            <button disabled={disabled} aria-describedby={`title-${id}`} onClick={present}>Present to client</button>
          )}
          {blocked && decision.code === "SUMMARY_REQUIRED" && (
            <button disabled={disabled} onClick={edit}>Edit summary</button>
          )}
          <button className="secondary" disabled={disabled} aria-describedby={`title-${id}`} onClick={withdraw}>Withdraw</button>
        </div>
      )}
    </article>
  );
}

function Feedback({ actions }: { actions: ReturnType<typeof useProfile> }) {
  const { notice, pending, loadError } = actions;
  return (
    <div className="feedback">
      <div role="status" aria-live="polite">
        {(pending || (notice && !notice.error)) && (
          <div className="notice">
            {pending || notice?.message}
            {!pending && <button onClick={actions.dismiss} aria-label="Dismiss">×</button>}
          </div>
        )}
      </div>
      {notice?.error && (
        <div className="notice warning" role="alert">
          <span>
            {notice.message}{" "}
            {notice.showApplications && <a href="#applications">View applications</a>}
          </span>
          <button onClick={actions.dismiss} aria-label="Dismiss">×</button>
        </div>
      )}
      {loadError && (
        <div className="notice warning" role="alert">
          {loadError} The information below may be out of date.
          <button className="secondary" onClick={actions.retry}>Retry</button>
        </div>
      )}
    </div>
  );
}

export function CandidateView({ id }: { id: string }) {
  const actions = useProfile(id);
  const { profile, loadError, pending, disabled } = actions;
  const [summary, setSummary] = useState<string | null>(null);
  const editing = summary !== null;
  const returnFocus = useRef<string | null>(null);

  // Restore the keyboard position when a control disappears. Leave focus alone
  // if the recruiter has already moved elsewhere while the request was pending.
  useEffect(() => {
    if (editing || pending || !returnFocus.current) return;
    if (document.activeElement === document.body) {
      document.getElementById(returnFocus.current)?.focus();
    }
    returnFocus.current = null;
  }, [editing, pending]);

  function updateRow(rowId: string, change: () => Promise<boolean>) {
    returnFocus.current = rowId;
    void change();
  }

  if (!profile) {
    if (!loadError) return <p className="empty" role="status">Loading candidate…</p>;
    return (
      <div className="empty" role="alert">
        <p>{loadError}</p>
        <button onClick={actions.retry}>Try again</button>
      </div>
    );
  }

  const { candidate, applications, openings } = profile;
  const jobs = new Map(openings.map(job => [job.id, job]));
  const startEditing = (origin: string) => {
    returnFocus.current = origin;
    actions.dismiss();
    setSummary(candidate.summary);
  };

  return (
    <>
      <Feedback actions={actions} />
      <section className="identity panel" aria-label="Candidate details">
        <div className="person">
          <Avatar candidate={candidate} />
          <div>
            <h1>{candidate.name}</h1>
            <p>{candidate.role}</p>
          </div>
        </div>
        <div className="bio">
          {editing ? (
            <form onSubmit={async event => {
              event.preventDefault();
              if (await actions.save(summary)) setSummary(null);
            }}>
              <label htmlFor="summary">Candidate summary</label>
              <textarea id="summary" autoFocus rows={3} value={summary} disabled={!!pending}
                onChange={event => setSummary(event.target.value)} />
              <div className="actions">
                <button disabled={disabled}>Save summary</button>
                <button type="button" className="secondary" disabled={!!pending}
                  onClick={() => setSummary(null)}>Cancel</button>
              </div>
              <p>Save or cancel before changing applications.</p>
            </form>
          ) : (
            <>
              <div className="bio-heading">
                <h2>Summary</h2>
                <button className="text-action" id="edit-summary"
                  onClick={() => startEditing("edit-summary")} disabled={disabled}>
                  <svg viewBox="0 0 20 20" width="15" height="15" fill="none"
                    stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                    <path d="M3 13 13 3q2-2 4 0t0 4L7 17l-5 1zM11 5l4 4" />
                  </svg>
                  Edit summary
                </button>
              </div>
              <p>{candidate.summary || "You can save a draft now. Add a summary before presenting."}</p>
            </>
          )}
        </div>
        {profile.reservation && (
          <p className="reservation">
            <strong>Reserved for {profile.reservation.clientName}</strong>
            <span>Withdraw all presented applications with this client to release the reservation.</span>
          </p>
        )}
      </section>

      <div className="jump-links">
        <a href="#openings">Openings ({openings.length})</a>
        <a href="#applications">Applications ({applications.length})</a>
      </div>
      <div className="workflow" aria-busy={!!pending}>
        <section aria-labelledby="openings" className="panel">
          <h2 id="openings" tabIndex={-1}>Openings <span className="count">{openings.length}</span></h2>
          {openings.map(job => (
            <OpeningRow key={job.id} job={job} disabled={disabled || editing}
              add={() => updateRow(`opening-${job.id}`, () => actions.add(job))} />
          ))}
        </section>
        <section aria-labelledby="applications" className="panel">
          <h2 id="applications" tabIndex={-1}>Applications <span className="count">{applications.length}</span></h2>
          {applications.length === 0 && (
            <div className="no-applications">
              <svg width="56" height="56" viewBox="0 0 56 56" fill="none" aria-hidden="true">
                <circle cx="28" cy="28" r="28" fill="#e8f4f0" />
                <g stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17 18h9l3 4h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H17a2 2 0 0 1-2-2V20a2 2 0 0 1 2-2Z" />
                  <path d="M24 30h8m-4-4v8" />
                </g>
              </svg>
              <h3>No applications yet</h3>
              <p>Choose an opening to save the first draft.</p>
            </div>
          )}
          {applications.toReversed().map(application => {
            const job = jobs.get(application.openingId)!;
            const rowId = `application-${application.id}`;
            return (
              <ApplicationRow key={application.id} job={job} application={application}
                disabled={disabled || editing} edit={() => startEditing(rowId)}
                present={() => updateRow(rowId, () => actions.present(application.id, job))}
                withdraw={() => updateRow(rowId, () => actions.withdraw(application.id, job))} />
            );
          })}
        </section>
      </div>
    </>
  );
}
