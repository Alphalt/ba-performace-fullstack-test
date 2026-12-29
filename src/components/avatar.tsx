import type { Candidate } from "@/domain/eligibility";

export function Avatar({ candidate }: { candidate: Candidate }) {
  const initials = candidate.name.split(" ").slice(0, 2).map(part => part[0]).join("");
  const tone = candidate.id.charCodeAt(candidate.id.length - 1) % 3;
  return <span className={`avatar tone-${tone}`} aria-hidden="true">{initials}</span>;
}
