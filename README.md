# Candidate Desk

Recruiters can search six fictional candidates by name or role, open a profile and save a draft in **one click**. Each opening shows its status separately from the candidate's eligibility. A blocked action includes a reason and a next step. Choose Dana or Omar in the header. Each tab keeps its own selection.

**[Open the live app](https://ba-performace-fullstack-test.vercel.app)** · [Run locally](#run-locally)

The public demo uses shared fictional data. No sign-in is required. Changes persist for other visitors, so use only fictional information.

## Run locally

Use Node.js 24 with npm as a regular user. The project includes PostgreSQL 17 through `embedded-postgres`. Use a supported platform such as macOS on Apple silicon or Linux x64. Google Chrome is needed only for the browser tests. Start with ports 55432 and 3000 free and no exported `DATABASE_URL` overriding the local example.

In a fresh checkout, run these commands from the repository root.

```sh
npm ci
cp .env.example .env.local
npm run db:local
```

When the first terminal prints “Local database ready”, leave it running. In a second terminal at the project root, load the sample data and start the app.

```sh
npm run db:reset
npm run dev
```

Open [Candidate Desk](http://127.0.0.1:3000), search for Lucia Ferro, open her profile and select **Add as draft** beside Customer Support Agent. Reload to check that the draft persists.

Stop each process with Ctrl+C. On later runs use `npm run db:local` and `npm run dev` in separate terminals. PostgreSQL stores the data in the ignored `.postgres/` directory. The credentials in `.env.example` are for local use only.

- **Reset** with `npm run db:reset` to restore the original sample before trying each case. This **replaces all application data** and restarts application IDs. It applies pending migrations and loads the sample in one transaction. It accepts only `candidate_desk_dev` on `127.0.0.1` without URL options.
- **Upgrade** with `npm run db:migrate` to apply pending SQL files in filename order while keeping the data. Applied filenames are tracked in `schema_migrations`.
- **Bring your own PostgreSQL** by creating an empty local `candidate_desk_dev` database, setting `DATABASE_URL` in `.env.local` and skipping `db:local`.

## Verification

After `npm ci`, run **`npm run test:all`** for the complete suite including Chrome. No running app or database is required. Run commands separately because they share the production build directory.

| Command | Scope |
| --- | --- |
| `npm test` | Unit, database setup and HTTP integration tests |
| `npm run test:case8` | Three overlapping pairs of HTTP requests, with both responses and stored rows printed |
| `npm run test:browser` | Playwright in headless Google Chrome, including keyboard navigation, narrow layouts, stale profiles and recovery |
| `npm run lint` | ESLint |
| `npm run typecheck` | Strict TypeScript |
| `npm run build` | Next.js production build |

Each test command builds the app. The HTTP and browser suites each start two Next.js processes and a disposable PostgreSQL cluster with its own generated connection URL. They restore the original sample before each case and stop the servers and database afterward. The development and demo databases stay separate.

Verified locally on Apple silicon with Node.js 24.21.0, npm 11.19.0 and PostgreSQL 17.12. The clean install, migrations, two consecutive resets, lint, type checking and production build passed. Both resets matched the original sample across all five tables. All 42 tests passed (27 unit and integration tests plus 15 browser tests). The dedicated Case 8 command reran three of those tests successfully.

To check persistence, save a draft, stop the development server and leave PostgreSQL running. Run `npm run build` followed by `npm start -- --hostname 127.0.0.1`. In the local check, Lucia's draft kept its ID and status across two production server starts.

### Acceptance cases

| Case | What to check from a fresh sample |
| --- | --- |
| 1 · Lucia | One click on Customer Support Agent creates a draft. |
| 2 · Tomas | Sales Representative explains the Example Dental reservation and how to release it. Office Assistant accepts a draft for the same client. |
| 3 · Tomas | Withdraw Customer Support Agent. Sales Representative becomes available immediately. |
| 4 · Naledi | Support Engineer accepts a draft. **Edit summary** focuses the editor. Save a nonblank summary to enable presentation. |
| 5 · Ivan | Sales Representative shows the existing draft. A duplicate API request returns 409. |
| 6 · Carla | Adding Support Engineer creates a new draft alongside the withdrawn application. |
| 7 · Bookkeeper | The closed opening stays visible, explains the restriction and rejects direct additions. |
| 8 · Peter | Dana and Omar present different drafts at once. One succeeds, the other sees a reservation conflict and keeps the draft. |

## Design and assumptions

A single Next.js App Router project keeps the React UI and Node.js API together. [Route handlers](src/app/api) validate input. The [application service](src/services/applications.ts) owns transactions. [PostgreSQL queries](src/db) supply state to [pure eligibility functions](src/domain/eligibility.ts). The UI uses those decisions to explain each action. Every write checks the rules again and the profile refreshes after success or conflict.

- A draft can exist without a summary or alongside drafts for other clients. Presenting updates the same application. Each presented application reserves the candidate for its client until withdrawn. Only the final withdrawal releases the reservation, even if an opening has closed.
- Summaries are trimmed. Clearing a summary blocks future presentations and leaves existing ones in place. The selected recruiter records the most recent status change. Original sample rows have no recruiter attribution.
- The selector provides attribution only. Anyone with access to the demo can change the fictional data. Concurrent summary edits use the last committed value.

### Why Peter's two drafts share a lock

Every write checks out one `pg` connection and starts a short `READ COMMITTED` transaction. `withCandidate` locks the candidate row with `SELECT ... FOR UPDATE`. Dana and Omar target different applications, but both must lock Peter. This works across server instances because PostgreSQL owns the lock.

After acquiring it, each status change reads the profile in a **new statement**. The second writer sees the first committed presentation, rolls back and returns HTTP 409 with the reserving client's name. The losing draft stays intact. The [partial unique index](migrations/001_initial.sql) separately prevents two active applications for one candidate and opening while allowing withdrawn history. By itself it would allow both of Peter's different openings.

Writes for the same candidate can wait, so the transaction contains only database work and rule checks. Other candidates can proceed independently. The [race test](tests/api.test.ts) holds Peter's row until two separate HTTP requests are waiting in PostgreSQL, then releases it and checks both saved rows. It tests simultaneous submission and each possible lock order.

## HTTP API

Write requests use a JSON object and require a valid `recruiterId` such as `r1` or `r2`.

| Method | Path | Result | Additional JSON fields |
| --- | --- | --- | --- |
| GET | `/api/recruiters` | Recruiter list | — |
| GET | `/api/candidates?q=support` | Candidates matching name or role | — |
| GET | `/api/candidates/:id` | Candidate, reservation, all openings and application history | — |
| PATCH | `/api/candidates/:id` | Updated candidate | `summary` |
| POST | `/api/applications` | New draft with a stable ID (201) | `candidateId`, `openingId` |
| POST | `/api/applications/:id/present` | Presented application | — |
| POST | `/api/applications/:id/withdraw` | Withdrawn application | — |

The profile includes an `add` decision per opening and `present` and `withdraw` decisions per application. Blocked decisions carry a reason code, message and next step. Writes evaluate the same rules against current data. Invalid input returns 400, missing resources return 404, conflicts return 409 and a missing summary at presentation returns 422.

## Vercel and Neon setup

Vercel deploys GitHub `main` with Next.js and Node.js 24. The Neon integration is scoped to production. The initial deployment used the Neon SQL editor to apply both migrations, record their filenames and insert the sample in a single transaction after checking that the schema was empty. The steps below cover setting up another instance with the locally tested seed command.

The public check covered the directory, search, direct profiles and saving a draft for Lucia. The draft persisted after reload. After removing the test draft, the five original application rows were verified in Neon.

1. Choose a dedicated, empty demo database in Neon. Keep preview, local and test data separate. Confirm the project, branch and database before running any administrative command.
2. From a trusted checkout with dependencies installed, supply the **direct** database URL as `DEMO_DATABASE_URL` through a temporary secret environment variable. Run `npm run db:seed` once, then remove the variable. It applies migrations, locks all five tables, checks that each is empty and inserts the [original sample](scripts/sample-data.sql) in one transaction. It refuses existing rows and never falls back to `DATABASE_URL`. To restore a used demo, seed a fresh empty database and switch the demo connection after verification. Keep the previous database until the switch is verified.
3. Verify the data with read-only queries. Expect two recruiters, three clients, five openings, six candidates and five applications. Peter should have two drafts, Tomas one presentation, Ivan one draft, Carla one withdrawal and Naledi an empty summary.

```sql
SELECT (SELECT count(*) FROM recruiters) AS recruiters,
       (SELECT count(*) FROM clients) AS clients,
       (SELECT count(*) FROM openings) AS openings,
       (SELECT count(*) FROM candidates) AS candidates,
       (SELECT count(*) FROM applications) AS applications;

SELECT c.name, c.summary = '' AS missing_summary, o.title, a.status
FROM candidates c
LEFT JOIN applications a ON a.candidate_id = c.id
LEFT JOIN openings o ON o.id = a.opening_id
ORDER BY c.id, a.id;
```

4. Import the repository root with the [Next.js preset on Vercel](https://vercel.com/docs/frameworks/full-stack/nextjs), Node.js 24 and `npm run build`. Check the actual integration variable names. Set the server-only production `DATABASE_URL` to the [Neon pooled URL](https://neon.com/docs/connect/connection-pooling). Keep the administrative URL out of the app. Never use a `NEXT_PUBLIC_` prefix. Builds and requests do not migrate or reset data.
5. Deploy with those settings. [Environment changes](https://vercel.com/docs/environment-variables) require a new deployment. In a signed-out private window, check the list, a direct profile URL, a draft and persistence on reload. Restore the sample using the fresh database procedure above and repeat the read-only checks.

## How I used AI

I read the PDF's rules and turn the eight examples into acceptance checks and a phases to implement it through Codex models. Codex helped implement the React profiles, API, PostgreSQL transactions and automated tests. I independently reviewed the build, static checks and test results and tried the recruiter workflow with a keyboard.

I changed an early UI decision after seeing a green “Open” badge on an opening where the candidate was reserved for another client. The position was open, but the badge suggested the recruiter could add the candidate. I asked for separate position and eligibility labels driven by the server. The browser tests now compare every opening with its API decision, including after a conflict.

## Another way

Start with a job opening and show a shortlist of eligible candidates. Group everyone else by the reason they are blocked, with links to the existing application or the missing summary. This would help a recruiter filling one urgent vacancy across a large pool. A recruiter who has just read a strong profile would lose the ability to compare several openings for that person at a glance. I would compare time to first valid draft, successful additions per session and how often recruiters leave the list to resolve a restriction.

## With more time

I would test the workflow with recruiters using a much larger directory, measure search and profile latency, and add pagination where it helps. I would also flag conflicting summary edits before overwriting a colleague's work and run keyboard and screen reader checks across more browsers.
