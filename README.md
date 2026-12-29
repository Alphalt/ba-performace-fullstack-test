# Candidate Desk

A searchable directory of six fictional candidates. The Next.js App Router renders the list from PostgreSQL on each request. Search matches a literal, case-insensitive substring of the name or role.

## Run locally

Use Node.js 24 and npm as a regular user. The development dependency `embedded-postgres` runs a local PostgreSQL 17 server. It requires a supported OS and CPU, including Apple silicon macOS, x64 Linux or x64 Windows.

In a fresh checkout, run these commands from the repository root.

```sh
npm ci
cp .env.example .env.local
npm run db:local
```

Leave that terminal running. Once it prints “Local database ready”, open a second terminal in the same directory.

```sh
npm run db:reset
npm run dev
```

Open [Candidate Desk](http://127.0.0.1:3000). Search for `Peter` to find Peter Vale or `support` to find five candidates. Clear the search to see all six.

Stop each process with Ctrl+C. On subsequent runs, start `npm run db:local` and `npm run dev` in separate terminals. The database persists in the ignored `.postgres/` directory. Run `npm run db:migrate` when new migrations are added.

## Database commands

- `npm run db:local` starts PostgreSQL on 127.0.0.1 port 55432 and creates the development database if needed. The example credentials are for local use only.
- `npm run db:migrate` applies pending SQL files in filename order to `DATABASE_URL`. Each applied filename is recorded in `schema_migrations`.
- `npm run db:reset` **replaces all application data** in the local development database. It applies pending migrations, resets the identity sequence and loads the sample in one transaction. It accepts only `candidate_desk_dev` on 127.0.0.1 without connection URL options.

To use a separate PostgreSQL installation, create an empty local database named `candidate_desk_dev`, set `DATABASE_URL` in `.env.local` accordingly and skip `db:local`. An exported `DATABASE_URL` takes precedence. Keep database credentials server-side.

## Check the setup

Run `npm run lint`, `npm run typecheck` and `npm run build`. To check the production build locally, stop the development server and run `npm start -- --hostname 127.0.0.1` while PostgreSQL is running.

Running `npm run db:reset` twice should leave 2 recruiters, 3 clients, 5 openings, 6 candidates and 5 applications. The sample has no recruiter attribution, so the five applications have a null recruiter ID. The partial unique index limits each candidate and opening to one draft or presented application while preserving withdrawn history.

## Test the API and recruiter workflow

After `npm ci`, run the commands individually from the project root. The development database and app can stay stopped.

| Command | What it checks |
| --- | --- |
| `npm test` | Production build, unit tests and HTTP tests for the rules in all eight cases |
| `npm run test:case8` | Peter Vale's simultaneous presentations, both possible winners, HTTP responses and saved rows |
| `npm run test:browser` | All eight cases, keyboard controls, narrow layouts and error recovery in headless Chrome. Requires Google Chrome installed locally. |

Each command builds the app, starts two local Next.js processes and creates a disposable PostgreSQL cluster with a randomly generated connection URL. The tests apply the migrations and restore the sample before each HTTP and browser case. They close both processes and remove the temporary database afterward. Test resets never use the development or hosted database URL.

## HTTP API

Select a recruiter in the header and open a candidate from the search results. Use **Add as draft** to save an eligible application in one click. Present or withdraw from the Applications panel. Each browser tab keeps its recruiter selection in session storage.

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

An application's recruiter ID records the most recent recruiter to change its status. Sample rows start with no attribution. Summaries are trimmed. Clearing a summary blocks future presentations and preserves existing ones. Withdrawals remain available after an opening closes.

## Concurrent writes

Every write uses a single pooled connection and a short `READ COMMITTED` transaction. In [the application service](src/services/applications.ts), `withCandidate` locks the candidate with `SELECT ... FOR UPDATE`. Both of Peter's drafts belong to the same candidate, so requests on different servers contend for the same PostgreSQL row. Other candidates can proceed independently.

After acquiring the lock, application changes load [a fresh snapshot](src/db/applications.ts) and evaluate [the profile decisions](src/domain/eligibility.ts). The first presentation commits. The next transaction sees the reservation and returns 409 with the winning client's name. The other draft stays saved. A reservation lasts until the last presentation for that client is withdrawn. The partial unique index separately guards against duplicate active applications for one opening.

[The concurrency test](tests/api.test.ts) holds Peter's row briefly while the two requests reach separate servers. It verifies that two PostgreSQL sessions are waiting before releasing the row. One run launches both requests together. Two further runs control which request reaches the lock first while keeping both in flight. Each run compares the responses with both stored applications.
