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

export function reservationFor(state: CandidateState) {
  const presented = state.applications.find(app => app.status === "presented");
  return state.openings.find(job => job.id === presented?.openingId);
}

function restriction(opening: Opening, reservation: Opening | undefined, presenting: boolean) {
  if (opening.status === "closed") {
    return blocked("CLOSED", "This opening is closed.", "Choose an open position.");
  }
  if (reservation && reservation.clientId !== opening.clientId) {
    const client = reservation.clientName;
    const detail = presenting ? " Your draft is still saved." : "";
    return blocked("RESERVED", `Reserved for ${client}.${detail}`,
      `Withdraw all presented applications with ${client} to release the reservation.`);
  }
}

export function canPresent(
  application: Application, opening: Opening, reservation: Opening | undefined, summary: string,
) {
  if (application.status !== "draft") {
    return blocked("INVALID_STATUS", `This application is already ${application.status}.`,
      "Select a draft to present.");
  }
  const reason = restriction(opening, reservation, true);
  if (reason) return reason;
  if (!summary.trim()) {
    return blocked("SUMMARY_REQUIRED", "A summary is required before presentation.", "Edit summary.");
  }
  return allowed;
}
