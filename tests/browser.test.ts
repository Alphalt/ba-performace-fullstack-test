import { chromium, type Browser, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import type { CandidateProfile } from "../src/domain/eligibility";
import { db, origins } from "./server";

let browser: Browser;
let page: Page;

beforeAll(async () => {
  browser = await chromium.launch({ channel: "chrome" });
});

beforeEach(async () => {
  const context = await browser.newContext({ baseURL: origins[0], viewport: { width: 1280, height: 900 } });
  context.setDefaultTimeout(5000);
  page = await context.newPage();
});

afterEach(async () => {
  await page.context().close();
});

afterAll(async () => {
  await browser?.close();
});

const support = "Customer Support Agent";
const sales = "Sales Representative";
const engineer = "Support Engineer";
const recruiter = (tab = page) => tab.getByRole("combobox", { name: "Recruiter" });
const opening = (name: string, tab = page) => tab.getByRole("region", { name: /^Openings/ })
  .getByRole("article", { name, exact: true });
const application = (name: string, tab = page) => tab.getByRole("region", { name: /^Applications/ })
  .getByRole("article", { name, exact: true });

async function verifyOpenings(tab: Page) {
  const response = await tab.request.get(`/api${new URL(tab.url()).pathname}`);
  expect(response.ok()).toBe(true);
  const profile: CandidateProfile = await response.json();
  expect(profile.openings).toHaveLength(5);
  const details = tab.getByRole("region", { name: "Candidate details" });
  if (profile.reservation) {
    expect(await details.innerText()).toContain(`Reserved for ${profile.reservation.clientName}`);
    expect(await details.innerText()).toContain("Withdraw all presented applications with this client");
  } else {
    expect(await details.innerText()).not.toContain("Reserved for");
  }
  for (const job of profile.openings) {
    const row = opening(job.title, tab);
    const label = await row.innerText();
    expect(label).toContain(job.clientName);
    expect(label).toContain(job.status === "open" ? "Open position" : "Closed position");
    const badge = row.locator(".eligibility");
    expect(await badge.isVisible()).toBe(true);
    const eligibility = job.add.allowed ? "Available" : {
      ACTIVE_APPLICATION: "Already applied", RESERVED: "Reserved", CLOSED: "Closed",
      INVALID_STATUS: "Unavailable", SUMMARY_REQUIRED: "Summary required",
    }[job.add.code];
    expect(await badge.innerText()).toBe(eligibility);
    const addButton = row.getByRole("button", { name: "Add as draft" });
    if (job.add.allowed) {
      expect(await addButton.isVisible()).toBe(true);
      expect(await addButton.isEnabled()).toBe(true);
    } else {
      expect(await addButton.count()).toBe(0);
      expect(label).toContain(job.add.message);
      if (job.add.code !== "ACTIVE_APPLICATION") expect(label).toContain(job.add.nextStep);
      if (job.activeApplicationId) {
        const link = row.getByRole("link", { name: "View application", exact: true });
        expect(await link.isVisible()).toBe(true);
        expect(await link.getAttribute("href")).toBe(`#application-${job.activeApplicationId}`);
      }
    }
  }
}

async function visit(name: string) {
  await page.goto("/");
  await page.getByRole("link", { name, exact: true }).click();
  await page.getByRole("heading", { name, exact: true }).waitFor();
  await expect.poll(() => recruiter().inputValue()).toBe("r1");
  expect(await page.getByRole("region", { name: /^Openings/ }).getByRole("article").count()).toBe(5);
  await verifyOpenings(page);
}

async function add(name: string) {
  await opening(name).getByRole("button", { name: "Add as draft" }).click();
  await opening(name).getByRole("link", { name: "View application", exact: true }).waitFor();
  await page.getByText(`Draft saved for ${name}.`, { exact: false }).waitFor();
}

async function rows(candidateId: string) {
  const result = await db.query(
    "SELECT opening_id, status, recruiter_id FROM applications WHERE candidate_id = $1 ORDER BY id",
    [candidateId],
  );
  return result.rows.map(row => [row.opening_id, row.status, row.recruiter_id]);
}

test("Case 1 — search, open Lucia and save a draft with one keyboard activation", async () => {
  await page.goto("/");
  await page.getByRole("link", { name: "Lucia Ferro" }).waitFor();
  await recruiter().selectOption("r2");
  const search = page.getByRole("searchbox");
  await search.fill("Lucia");
  await search.press("Enter");
  await page.getByText("Clear search").waitFor();
  const link = page.getByRole("link", { name: "Lucia Ferro" });
  await link.press("Enter");
  await opening(support).waitFor();
  expect(await recruiter().inputValue()).toBe("r2");
  const button = opening(support).getByRole("button", { name: "Add as draft" });
  await button.press("Enter");
  await application(support).getByText("Draft", { exact: true }).waitFor();
  expect(await rows("k1")).toEqual([["o1", "draft", "r2"]]);
  const view = opening(support).getByRole("link", { name: "View application" });
  await expect.poll(() => view.evaluate(link => link === document.activeElement)).toBe(true);
  await page.reload();
  await application(support).getByText("Draft", { exact: true }).waitFor();
  await expect.poll(() => recruiter().inputValue()).toBe("r2");
  await page.getByRole("link", { name: "Search results" }).click();
  await page.getByText("Clear search").waitFor();
  expect(await search.inputValue()).toBe("Lucia");
});

test("Space keeps focus on the opening while saving, then on its View application link", async () => {
  await visit("Lucia Ferro");
  const gate = Promise.withResolvers<void>();
  await page.route("**/api/applications", async route => {
    await gate.promise;
    await route.continue();
  }, { times: 1 });
  const row = opening(engineer);
  try {
    await row.getByRole("button", { name: "Add as draft" }).press("Space");
    await page.getByText("Updating applications…").waitFor();
    expect(await row.evaluate(node => node === document.activeElement)).toBe(true);
  } finally {
    gate.resolve();
  }
  const view = row.getByRole("link", { name: "View application" });
  await view.waitFor();
  expect(await view.evaluate(link => link === document.activeElement)).toBe(true);
  await page.keyboard.press("Enter");
  await expect.poll(() => application(engineer).evaluate(node => node === document.activeElement)).toBe(true);
});

test("Case 2 — Tomas sees the reservation and can join Office Assistant", async () => {
  await visit("Tomas Quill");
  expect(await opening(sales).innerText()).toContain("Reserved for Example Dental.");
  expect(await opening(sales).innerText()).toContain("Withdraw all presented applications");
  expect(await opening(sales).getByRole("button").count()).toBe(0);
  await opening(sales).getByRole("link", { name: "View applications" }).click();
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe("applications");
  await add("Office Assistant");
  expect(await rows("k2")).toEqual([["o1", "presented", null], ["o2", "draft", "r1"]]);
});

test("Case 3 — the last withdrawal immediately enables a different client", async () => {
  await visit("Tomas Quill");
  await application(support).getByRole("button", { name: "Withdraw" }).press("Enter");
  await application(support).getByText("Withdrawn", { exact: true }).waitFor();
  await expect.poll(() => application(support).evaluate(row => row === document.activeElement)).toBe(true);
  await verifyOpenings(page);
  await add(sales);
  expect(await rows("k2")).toEqual([["o1", "withdrawn", "r1"], ["o3", "draft", "r1"]]);
});

test("Case 4 — Naledi can draft, focus the missing summary and then present", async () => {
  await visit("Naledi Stone");
  await add(engineer);
  expect(await application(engineer).innerText()).toContain("A summary is required");
  expect(await application(engineer).getByRole("button", { name: "Present to client" }).count()).toBe(0);
  await application(engineer).getByRole("button", { name: "Edit summary" }).press("Enter");
  const editor = page.getByRole("textbox", { name: "Candidate summary" });
  expect(await editor.evaluate(field => field === document.activeElement)).toBe(true);
  await editor.fill("Resolves technical support requests.");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  const present = application(engineer).getByRole("button", { name: "Present to client" });
  await present.waitFor();
  await expect.poll(() => application(engineer).evaluate(row => row === document.activeElement)).toBe(true);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await application(engineer).getByText("Presented", { exact: true }).waitFor();
  await expect.poll(() => application(engineer).evaluate(row => row === document.activeElement)).toBe(true);
  expect(await rows("k3")).toEqual([["o4", "presented", "r1"]]);
  expect((await db.query("SELECT summary FROM candidates WHERE id='k3'")).rows[0].summary)
    .toBe("Resolves technical support requests.");
});

test("Case 5 — Ivan sees the draft and can jump to it before taking action", async () => {
  await visit("Ivan Marsh");
  expect(await opening(sales).innerText()).toContain("A draft already exists");
  expect(await opening(sales).getByRole("button").count()).toBe(0);
  await opening(sales).getByRole("link").press("Enter");
  await expect.poll(() => application(sales).evaluate(row => row === document.activeElement)).toBe(true);
  expect(await rows("k4")).toEqual([["o3", "draft", null]]);
});

test("Case 6 — Carla keeps withdrawn history beside a new draft", async () => {
  await visit("Carla Nube");
  await add(engineer);
  expect(await application(engineer).count()).toBe(2);
  await application(engineer).getByText("Withdrawn", { exact: true }).waitFor();
  await application(engineer).getByText("Draft", { exact: true }).waitFor();
  expect(await rows("k5")).toEqual([["o4", "withdrawn", null], ["o4", "draft", "r1"]]);
});

test("Case 7 — Bookkeeper is visible, explains the restriction and offers no add action", async () => {
  await visit("Lucia Ferro");
  const closed = opening("Bookkeeper");
  expect(await closed.innerText()).toContain("This opening is closed. Choose an open position.");
  expect(await closed.getByRole("button").count()).toBe(0);
  expect(await rows("k1")).toEqual([]);
});

async function peterWindows() {
  await visit("Peter Vale");
  const omar = await page.context().newPage();
  await omar.goto(page.url());
  await recruiter(omar).selectOption("r2");
  expect(await recruiter().inputValue()).toBe("r1");
  const present = (title: string, tab: Page) =>
    application(title, tab).getByRole("button", { name: "Present to client" });
  const danaButton = present(support, page);
  const omarButton = present(sales, omar);
  await Promise.all([danaButton.waitFor(), omarButton.waitFor()]);
  return { omar, danaButton, omarButton };
}

test("Case 8 — two Chrome windows submit concurrent presentations for Peter", async () => {
  const { omar, danaButton, omarButton } = await peterWindows();
  const response = (tab: Page) => tab.waitForResponse(res => res.url().endsWith("/present"));
  const responses = Promise.all([response(page), response(omar)]);
  // Hold the candidate row until both browser requests are waiting in PostgreSQL.
  await db.query("BEGIN");
  try {
    await db.query("SELECT id FROM candidates WHERE id='k6' FOR UPDATE");
    await Promise.all([danaButton.click(), omarButton.click()]);
    await expect.poll(async () => (await db.query(
      "SELECT DISTINCT pid FROM pg_locks WHERE NOT granted AND pid <> pg_backend_pid()",
    )).rowCount).toBe(2);
  } finally {
    await db.query("ROLLBACK");
  }
  const [danaResponse, omarResponse] = await responses;
  expect([danaResponse.status(), omarResponse.status()].sort()).toEqual([200, 409]);
  const danaWon = danaResponse.ok();
  const loser = danaWon ? omar : page;
  const client = danaWon ? "Example Dental" : "Example Roofing";
  await loser.getByRole("main").getByRole("alert").waitFor();
  expect(await loser.getByRole("main").getByRole("alert").innerText()).toContain(`Reserved for ${client}`);
  expect(await loser.getByRole("main").getByRole("alert").innerText()).toContain("Your draft is still saved.");
  for (const tab of [page, omar]) {
    await application(danaWon ? support : sales, tab).getByText("Presented", { exact: true }).waitFor();
    await application(danaWon ? sales : support, tab).getByText("Draft", { exact: true }).waitFor();
    expect(await tab.getByRole("button", { name: "Present to client" }).count()).toBe(0);
  }
  await loser.getByRole("main").getByRole("alert").getByRole("link", { name: "View applications" }).click();
  await expect.poll(() => loser.evaluate(() => document.activeElement?.id)).toBe("applications");
  const stored = await rows("k6");
  console.log("Dana", danaResponse.status(), "Omar", omarResponse.status(), "PostgreSQL", stored);
  expect(stored).toEqual(danaWon
    ? [["o1", "presented", "r1"], ["o3", "draft", null]]
    : [["o1", "draft", null], ["o3", "presented", "r2"]]);
});

test("A stale window refreshes after the other recruiter has already presented Peter", async () => {
  const { omar, danaButton, omarButton } = await peterWindows();
  await danaButton.click();
  await application(support).getByText("Presented", { exact: true }).waitFor();
  const conflict = omar.waitForResponse(res => res.url().endsWith("/present"));
  const refreshed = omar.waitForResponse(res => res.url().endsWith("/api/candidates/k6"));
  await omarButton.click();
  expect((await conflict).status()).toBe(409);
  expect((await refreshed).status()).toBe(200);
  await omar.getByRole("main").getByRole("alert").waitFor();
  expect(await omar.getByRole("main").getByRole("alert").innerText()).toContain("Reserved for Example Dental");
  await application(support, omar).getByText("Presented", { exact: true }).waitFor();
  expect(await omarButton.count()).toBe(0);
  await application(sales, omar).getByText("Draft", { exact: true }).waitFor();
  expect(await application(sales, omar).innerText()).toContain("Your draft is still saved.");
  await verifyOpenings(omar);
  expect(await opening(engineer, omar).innerText()).toContain("Reserved for Example Dental");
  expect(await opening("Office Assistant", omar).getByRole("button").isEnabled()).toBe(true);
  expect(await rows("k6")).toEqual([["o1", "presented", "r1"], ["o3", "draft", null]]);
});

test("Narrow screens stack the panels and allow a one-click addition", async () => {
  await page.setViewportSize({ width: 390, height: 820 });
  await visit("Lucia Ferro");
  await add(support);
  await opening(support).getByRole("link").click();
  await application(support).getByText("Draft", { exact: true }).waitFor();
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 820 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.evaluate(() => {
      const [openings, applications] = document.querySelectorAll(".workflow section");
      return openings.getBoundingClientRect().bottom <= applications.getBoundingClientRect().top;
    })).toBe(true);
  }
  expect(await rows("k1")).toEqual([["o1", "draft", "r1"]]);
});

test("Loading and retry are visible when opening a direct profile link fails", async () => {
  const gate = Promise.withResolvers<void>();
  await page.route("**/api/candidates/k1", async route => {
    await gate.promise;
    await route.abort();
  }, { times: 1 });
  await page.goto("/candidates/k1");
  await page.getByText("Loading candidate…").waitFor();
  gate.resolve();
  await page.getByRole("main").getByRole("alert").waitFor();
  await page.getByRole("button", { name: "Try again" }).click();
  await page.getByRole("heading", { name: "Lucia Ferro" }).waitFor();
});

test("An in-flight draft disables repeat submissions and a failed refresh offers recovery", async () => {
  await visit("Lucia Ferro");
  const gate = Promise.withResolvers<void>();
  await page.route("**/api/applications", async route => {
    await gate.promise;
    await route.continue();
  }, { times: 1 });
  await page.route("**/api/candidates/k1", route => route.abort(), { times: 1 });
  const addButton = opening(support).getByRole("button");
  await addButton.press("Enter");
  await page.getByText("Updating applications…").waitFor();
  expect(await addButton.isDisabled()).toBe(true);
  await recruiter().focus();
  gate.resolve();
  await page.getByRole("main").getByRole("alert").waitFor();
  expect(await addButton.isDisabled()).toBe(true);
  expect(await recruiter().evaluate(select => select === document.activeElement)).toBe(true);
  await page.getByRole("button", { name: "Retry" }).click();
  await application(support).getByText("Draft", { exact: true }).waitFor();
  expect(await rows("k1")).toEqual([["o1", "draft", "r1"]]);
});

test("A failed write explains the uncertainty and keeps the draft available to retry", async () => {
  await visit("Ivan Marsh");
  await page.route("**/api/applications/*/present", route => route.abort(), { times: 1 });
  const present = application(sales).getByRole("button", { name: "Present to client" });
  await present.click();
  const message = page.getByRole("main").getByRole("alert");
  await message.waitFor();
  expect(await message.innerText()).toContain("Could not confirm the change.");
  expect(await rows("k4")).toEqual([["o3", "draft", null]]);
  await present.click();
  await application(sales).getByText("Presented", { exact: true }).waitFor();
  expect(await rows("k4")).toEqual([["o3", "presented", "r1"]]);
});

test("Cancel leaves the saved summary untouched and returning to search shows a saved edit", async () => {
  await page.goto("/?q=Lucia");
  await page.getByRole("link", { name: "Lucia Ferro" }).click();
  const edit = page.getByRole("button", { name: "Edit summary" });
  const editor = page.getByRole("textbox", { name: "Candidate summary" });
  await edit.click();
  await editor.fill("Unsaved change");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByText("Six years in phone and chat support.").waitFor();
  await edit.click();
  await editor.fill("Supports phone and chat customers.");
  await page.getByRole("button", { name: "Save summary" }).click();
  await page.getByText("Summary saved.", { exact: false }).waitFor();
  await page.getByRole("link", { name: "Search results" }).click();
  await page.getByRole("link", { name: "Lucia Ferro" }).getByText("Supports phone and chat customers.").waitFor();
});
