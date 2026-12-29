# Blinto SOP Library

The app at https://sop.blinto.co: read, write and approve Blinto's policies and SOPs.

- **Next.js** (App Router) on Vercel, project `blinto-sop-libary`. A push to `main` deploys it.
- **Neon Postgres** holds everything: people, SOPs, versions, approvals, notifications and settings.
- **Google sign-in** only. People get in by the owner's invite.
- The design is the prototype in `teamblinto/blinto-sop-library-prototype`. Its styles are in `styles/`, unchanged, and `styles/app.css` holds the few additions.

## Run it

1. `npm install`
2. Copy `.env.example` to `.env.local` and fill it in. Use a database that isn't the live one.
3. `npm run db:migrate`, then `npm run db:seed` for the departments and the first account.
4. `npm run dev`, then open http://localhost:3000

Google only returns to addresses on its list. To sign in on your computer, add `http://localhost:3000/api/auth/callback/google` to the OAuth client.

`npm run check` runs the type check, the tests and a build. The tests use a database in memory, never a real one.

## Settings on Vercel

| Name | What it is |
|---|---|
| `DATABASE_URL` | Neon connection string (pooled) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From Google Cloud console, Credentials |
| `APP_URL` | Optional. The site's address, if it isn't https://sop.blinto.co |

Functions run in Singapore (`vercel.json`), next to the database.

## Changing the database

Add the next numbered file to `drizzle/`, update `server/db/schema.ts` to match, and run `npm run db:migrate` with the live `DATABASE_URL` **before** pushing code that needs it. Deploying doesn't change the database.

## Where things are

| Folder | What's in it |
|---|---|
| `app/` | Pages, API routes, and `actions.ts`: everything the browser can ask the server to do |
| `components/` | Screens and shared pieces. The text editor is in `components/editor/` |
| `lib/` | Rules used in the browser and on the server: roles and approval routing (`org.ts`), checks before sending (`checks.ts`), content cleaning and comparing (`html/`), importing (`import/`) |
| `server/` | `workflow.ts` (an SOP's life), `people.ts` (invites, roles, departments), `auth.ts`, `google.ts`, `search.ts`, `queries.ts` |
| `drizzle/` | Database changes, in order |
| `tests/` | Server and content tests |

## Rules worth knowing

- Someone can work in several departments: a main one, and others under "Also works in". They can update the SOPs of all of them, and can be line manager of any of them.
- An employee's SOP goes to the line manager of their main department. A line manager's, an Admin's or the owner's goes to the CEO, and so does everyone's in a department without a line manager. The CEO publishes directly. Nobody approves their own SOP.
- After 2 working days the approver gets a reminder. After 3, the CEO can decide for a line manager. Working days are Monday to Friday without the public holidays in `lib/dates.ts`.
- One update per SOP can be open at a time. An update adds 0.1 to the version, and every published version stays readable.
- Everything that becomes SOP text goes through `cleanHTML` and then a second sanitizer on the server (`server/content.ts`). SOPs are text only.
- Approvals, role changes and settings changes are recorded in the `audit_log` table. There's no screen for it.

## `docs/` and `AI-INSTRUCTIONS.md`

These are the old library's Markdown files and their rules, kept as an archive. The app doesn't read them. To bring one in, open **New SOP**, upload its `.md` file and publish: the title, type, department and tags come with it, and it gets the same address as before.
