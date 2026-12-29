# Candidate Desk

A searchable directory of six fictional candidates. The Next.js App Router renders the list from PostgreSQL on each request. Search matches a literal, case-insensitive substring of the name or role.

## Run locally

Use Node.js 22.18+ and npm as a regular user. The development dependency `embedded-postgres` runs a local PostgreSQL 17 server. It requires a supported OS and CPU, including Apple silicon macOS, x64 Linux or x64 Windows.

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

The current version is read-only. Profiles, recruiter actions and rule tests are still pending.
