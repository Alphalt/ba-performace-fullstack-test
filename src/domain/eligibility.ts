export type Candidate = { id: string; name: string; role: string; summary: string };
export type Opening = {
  id: string;
  title: string;
  status: "open" | "closed";
  clientId: string;
  clientName: string;
};
export type Application = {
  id: number;
  candidateId: string;
  openingId: string;
  status: "draft" | "presented" | "withdrawn";
  recruiterId: string | null;
};
export type CandidateState = {
  candidate: Candidate;
  openings: Opening[];
  applications: Application[];
};

type BlockCode = "CLOSED" | "RESERVED" | "ACTIVE_APPLICATION" | "SUMMARY_REQUIRED" | "INVALID_STATUS";

function blocked(code: BlockCode, message: string, nextStep: string) {
  return { allowed: false, code, message, nextStep } as const;
}
export type Blocked = ReturnType<typeof blocked>;
const allowed = { allowed: true } as const;

function reservationFor(state: CandidateState) {
  const presented = state.applications.find(app => app.status === "presented");
  return state.openings.find(job => job.id === presented?.openingId);
}

function restriction(opening: Opening, reservation: Opening | undefined, action: "add" | "present") {
  if (opening.status === "closed") {
    return blocked("CLOSED", "This opening is closed.", "Choose an open position.");
  }
  if (reservation && reservation.clientId !== opening.clientId) {
    const client = reservation.clientName;
    const detail = action === "present" ? " Your draft is still saved." : "";
    return blocked("RESERVED", `Reserved for ${client}.${detail}`,
      `Withdraw all presented applications with ${client} to release the reservation.`);
  }
}

function canPresent(
  application: Application, opening: Opening, reservation: Opening | undefined, summary: string,
) {
  if (application.status !== "draft") {
    return blocked("INVALID_STATUS", `This application is already ${application.status}.`,
      "Select a draft to present.");
  }
  const reason = restriction(opening, reservation, "present");
  if (reason) return reason;
  if (!summary.trim()) {
    return blocked("SUMMARY_REQUIRED", "A summary is required before presentation.", "Edit summary.");
  }
  return allowed;
}

function canAdd(opening: Opening, reservation: Opening | undefined, active?: Application) {
  const reason = restriction(opening, reservation, "add");
  if (reason) return reason;
  if (active) {
    const message = active.status === "draft"
      ? "A draft already exists for this opening."
      : "This candidate has already been presented for this opening.";
    return blocked("ACTIVE_APPLICATION", message, "View the existing application.");
  }
  return allowed;
}

function canWithdraw(application: Application) {
  if (application.status === "withdrawn") {
    return blocked("INVALID_STATUS", "This application is already withdrawn.",
      "Choose an open position to add a new draft.");
  }
  return allowed;
}

export function profileFor(state: CandidateState) {
  const { candidate, openings, applications } = state;
  const reservation = reservationFor(state);
  const jobs = new Map(openings.map(job => [job.id, job]));
  const active = new Map(applications
    .filter(app => app.status !== "withdrawn")
    .map(app => [app.openingId, app]));

  return {
    candidate,
    reservation: reservation
      ? { clientId: reservation.clientId, clientName: reservation.clientName }
      : null,
    openings: openings.map(opening => ({
      ...opening,
      activeApplicationId: active.get(opening.id)?.id ?? null,
      add: canAdd(opening, reservation, active.get(opening.id)),
    })),
    applications: applications.map(app => {
      const opening = jobs.get(app.openingId);
      if (!opening) throw new Error("Application references a missing opening.");
      return {
        ...app,
        present: canPresent(app, opening, reservation, candidate.summary),
        withdraw: canWithdraw(app),
      };
    }),
  };
}

export type CandidateProfile = ReturnType<typeof profileFor>;
