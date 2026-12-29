import { expect, test } from "vitest";
import { profileFor, type CandidateState } from "../src/domain/eligibility";

const state: CandidateState = {
  candidate: { id: "k1", name: "Lucia Ferro", role: "Customer support", summary: "  \n" },
  openings: [
    { id: "o1", title: "Customer Support Agent", status: "open", clientId: "c1", clientName: "Example Dental" },
    { id: "o2", title: "Office Assistant", status: "open", clientId: "c1", clientName: "Example Dental" },
  ],
  applications: [
    { id: 1, candidateId: "k1", openingId: "o1", status: "draft", recruiterId: "r1" },
  ],
};

test("Even untrimmed whitespace from storage is insufficient to present a draft", () => {
  const profile = profileFor(state);
  expect(profile.reservation).toBeNull();
  expect(profile.applications[0].present).toMatchObject({ allowed: false, code: "SUMMARY_REQUIRED" });
  expect(profile.applications[0].withdraw.allowed).toBe(true);
  expect(profile.openings[1].add.allowed).toBe(true);
});

test("Closing a presented opening leaves its reservation in effect until withdrawal", () => {
  const profile = profileFor({
    ...state,
    openings: [
      { ...state.openings[0], status: "closed" },
      { id: "o3", title: "Sales Representative", status: "open", clientId: "c2", clientName: "Example Roofing" },
    ],
    applications: [{ ...state.applications[0], status: "presented" }],
  });
  expect(profile.reservation?.clientId).toBe("c1");
  expect(profile.openings[1].add).toMatchObject({ allowed: false, code: "RESERVED" });
  expect(profile.applications[0].withdraw.allowed).toBe(true);
});
