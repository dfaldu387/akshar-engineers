# Akshar Engineers – ERP

Production planning and administration for Akshar Engineers: React (Vite) frontend, Express + Drizzle + PostgreSQL API, and a shared package for schemas and permission constants.

```
apps/web        React 19 · Vite 7 · Tailwind · TanStack Query · react-hook-form + Zod
apps/api        Express 5 · Drizzle ORM · PostgreSQL · JWT (HttpOnly cookies) · Swagger
packages/shared Zod schemas, permission catalogue, role presets, API types
database/       Migrations: `migrations` for each company, `platform-migrations` for companies and billing
```

## Features

- **Production planning** – work orders (the **WIP** page) follow a route (cutting, turning, milling, outsource, inspection, dispatch). The planning board shows which stage each job is in, for how long, and flags it as stuck once it exceeds that stage's day limit. Each work order is a digital route card (F/PRD/04) with start, complete, hold, resume and reopen. A process that was missed can be added under **Edit details**, after the work already finished. The printed card shows the job's own processes and the marking typed on it.
- **Authentication** – login, forgot/reset password, access JWT (15 min) with rotating refresh sessions (7-day sliding), HttpOnly cookies, CSRF double-submit protection, account lockout after repeated failures, login rate limiting, login history.
- **Profile** – personal information, avatar upload (PNG/JPEG/WebP, magic-byte checked), password change (signs out other sessions), session list with revoke, account activity.
- **Sales** – customers and sales orders (Order Acceptance, F/MKT/08) with GST, totals, a remark for each item and printing. Goods are dispatched against each item, either directly or by raising a work order: completing its Dispatch stage records the dispatch on the order.
- **Purchase** – suppliers, purchase orders (F/PUR/01) and goods receipts by heat number. One receipt may cover several orders. Status and balances are always worked out from what was received.
- **Finish Product** (under Sales) and **Item Master** (under Purchase, raw material only: RM-Bar, RM-Casting, Ready Made or Other, each with its HSN code) – each part or material is saved once (name, metal, size, code, weights, drawing). Products are picked on sales and work orders, raw material on purchase orders, material issues and opening stock. Orders keep their own copy, so editing the list never changes them.
- **Material stock** – every batch and heat in the store with its balance in kg and nos. Goods receipts add to it; material already in the store is entered as opening stock; a physical count corrects it and records the difference. Balances are derived from the movements and can never go below zero.
- **Material issue** – material issued to a work order, and surplus returned, on numbered slips. The "Issued Material Details" of the route card fill in from the slips. A goods receipt cannot be cancelled while its material is in use.
- **Tax invoices** – raised from dispatches that have not been billed, one customer and GST rate per invoice, with HSN codes and three marked copies for printing. Numbers continue in the style of the last invoice of the financial year. An invoice cannot be edited, only cancelled, which frees its dispatches. E-invoice (IRN) and e-way bill portals are not connected; the e-way bill number is typed in.
- **Job cards** – one operation of a work order given to a machine and operator, with quantity, cycle time and instructions, printed for the shop floor. Cards are numbered per financial year (`JC/26-27/1`) and cannot cover more pieces than the job has in any setup. Production logged on a card fills its progress, starts the stage on the work order and completes the card once all pieces are made.
- **Production floor** – daily production log (F/PRD/05) with target and efficiency, and a machine plan (F/PRD/01) that shows expected end times, clashes and jobs that will miss their delivery date.
- **Reports** – order register (F/MKT/03), purchase register (F/PUR/02), tax invoice and material issue registers, production report and rejection register (F/QC/07), with Excel (CSV) export and printing. A report needs `reports.view` and the view permission of its own module.
- **Search** – the box in the top bar finds work orders, sales orders, customers, parts, purchase orders, suppliers, invoices, job cards, goods receipts and stock (number, name, code or heat number). Each person finds only what their role may see.
- **Team Chat** – public and private channels, direct and group messages, threads, mentions (`@name`, `@channel`, `@here`), reactions, files, pins, saved messages, reminders, scheduled messages, search, status and do-not-disturb. New messages arrive live. Private channels and direct messages are readable only by their members, whatever role others hold. A person needs `chat.view` to use it.
- **Huddles** – voice, camera and screen sharing inside any chat conversation, for up to 8 people. A direct conversation rings the others; in a channel people join from the header. Sound and pictures go straight between the browsers, are not recorded and do not pass the API. Browsers only allow a microphone on `https://` addresses and on `localhost`.
- **Order chats** – every sales order and work order has its own channel (`so-1498`, `wo-r-2140`), made with the order. The **Chat** button on the order opens it beside the page. Everyone who may see the order is in it from the start, new people included; nobody else can read it. Orders from before this, and imported ones, get their channel when somebody first opens the chat.
- **Day-end report** – sent to `#day-end` once a day (20:00 Indian time unless changed in Settings) to everyone with `reports.view`: production, stages completed, dispatches, new orders, purchase and store, stuck and overdue jobs. It has quantities, no prices. If the API was down at that time, it follows later the same day.
- **KPI dashboard** – the start page. _Today_: pieces and value to dispatch, late order items, late purchase orders, stock, dispatches without invoice, stuck jobs. _Performance_ for this month, 3 or 6 months or the financial year, against the same stretch before: orders, on-time delivery, lead time, rejection, machine efficiency, purchase, invoicing. Everyone sees only the parts their permissions cover.
- **AI access (MCP)** – an AI program can read the ERP at `/api/v1/mcp`. See [AI access](#ai-access-mcp).
- **Live dashboard** (`/live`, permission `reports.view`) – what the company did today: new orders, material in and out, operations done, good and rejected pieces, dispatch, jobs at every stage, every machine, who entered what. Renews itself every 15 seconds; any earlier day can be opened. `/tv` shows the same on a television, see below.
- **Dashboard** – live counts from PostgreSQL (users, roles, permissions, sign-ins by range), role distribution and status charts, recent activity.
- **User management** – search, status and role filters, pagination, create/edit/deactivate/delete, role assignment with anti-escalation checks.
- **RBAC** – roles, granular `module.action` permissions, permission matrix with preview before save, deny-by-default, Super Admin role locked, last-Super-Admin protection.
- **Subscription & Billing** (a tab of the profile page, for those with `subscription.view`) – the company's plan, renewal date, users against the plan's limit, payment history with an invoice for each payment, and how to pay. There is no payment gateway: payments are recorded by the master admin.
- **Master admin panel** (`/master`) – for the ERP provider, with its own accounts. Create companies, record payments (which move the end date and create the invoice), change a plan or date, stop or restore a company's access, and manage each company's owners.
- **Development notice** – a strip on every page with the version. Change `APP_VERSION`, or set `UNDER_DEVELOPMENT` to `false` to hide it, in `packages/shared/src/constants/app.ts`. It is never printed on documents.
- **Layout** – collapsible sidebar (state persisted), mobile drawer, breadcrumbs, notifications.

The **Settings** page holds the company details and logo printed on documents (`settings.edit` to change them), and shows the running configuration and security policy. The home state is fixed, because it decides CGST/SGST or IGST.

## Prerequisites

- Node.js 20+ (tested on 24) and npm 10+
- PostgreSQL 16+ (Docker Compose is provided, or use a local server)

## Setup

```bash
npm install
cp .env.example apps/api/.env        # then edit values; never commit .env
```

Generate a strong `JWT_ACCESS_SECRET` (at least 32 characters):

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

### Database

Option A – Docker:

```bash
npm run docker:db                    # starts postgres:16 using POSTGRES_* from .env
```

Option B – an existing PostgreSQL server: create a role and database, then set `DATABASE_URL` in `apps/api/.env`.

Then apply migrations and seed the permission catalogue and default roles (idempotent, safe to re-run):

```bash
npm run db:migrate
npm run db:seed
```

Optional sample work orders (marked `DEMO-`, plus two transcribed from real route cards):

```bash
npm run db:seed-demo
npm run db:seed-items               # Finish Product and Item Master lists from the client's documents (real data, also for live)
npm run db:import-sheets -- "<folder>"  # checks the client's Excel data sheets; add --apply to save them (real data, also for live)
npm run db:import-jobs               # checks jobs R-2140 and R-2971 from the client's PDFs; add -- --apply to save them (real data, also for live)
npm run db:seed-demo-orders          # sales, purchase, stock and production samples; run after db:seed-demo
npm run db:seed-demo -- --remove     # removes the DEMO- work orders with their log, plan and stock
```

### Create the first Super Admin

No default credentials exist in the code. Pick the email and name, then supply the password through one of:

```bash
# Interactive hidden prompt (recommended)
npm run admin:create-super -- --email you@company.com --name "Your Name"

# Or non-interactively, from an environment variable that is unset after reading
SUPER_ADMIN_PASSWORD='...' npm run admin:create-super -- --email you@company.com --name "Your Name"
```

The command refuses to run if an active Super Admin already exists.

### Create the master admin

The master admin panel at `/master` has its own accounts, separate from every company:

```bash
npm run admin:create-master -- --email you@provider.com --name "Your Name"   # asks for the password
npm run admin:create-master -- --email you@provider.com --reset              # sets a new password
```

Then sign in at http://localhost:5173/master, add your plans and prices, and fill in the payment details companies should see and your business details for invoices.

## Companies and subscriptions

- **Separate data.** Each company has its own set of tables in its own PostgreSQL schema. The first company (Akshar Engineers) stays in `public`; others are created as `company_<name>_<code>`. Companies, plans, payments and master admins live in the `platform` schema. The database user needs the `CREATE` privilege on the database.
- **One login page.** An email belongs to one company only, and that decides which company a person signs in to.
- **Dates.** Recording a payment sets the end date. A reminder shows from 15 days before it. After it, the ERP keeps working for the company's grace days (7 unless changed), then only billing and profile stay open. No data is deleted. A company without an end date is never closed.
- **Corrections.** The latest payment or change can be cancelled, which restores the previous plan and date. Entries are never deleted.
- **Invoices.** Recording a payment creates an invoice from the provider to the company, numbered `SUB/26-27/001` onwards in one series per financial year. The amount received includes GST; a provider without a GSTIN gets a plain invoice without tax. No invoice is made until the business details are filled in under Settings in the master panel; earlier payments then have a "Create invoice" button. Invoices keep the names, addresses and rate of the day they were made. Cancelling a payment marks its invoice cancelled, and the number is not used again.
- **Plans.** A plan with a blank price shows no price. The user limit of a plan is enforced. Its list of features is text for the billing page and does not switch modules on or off.
- **Home state.** The state chosen when a company is created decides between CGST/SGST and IGST, and cannot be changed later.
- `npm run db:migrate` and `npm run db:seed` update every company. Schema changes: `db:generate` for the ERP tables, `db:generate-platform` for `platform` (both in `apps/api`).

## Running

```bash
npm run dev            # API on :4000 and web on :5173 (Vite proxies /api and /uploads)
```

If a port is in use, the next free one is taken and the address is printed at the start. The addresses below are the usual ones.

- Web app: http://localhost:5173
- API health: http://localhost:4000/api/v1/health
- Swagger UI (non-production): http://localhost:4000/api/docs

## Live dashboard on a television

1. Open `https://<host>/tv` in the browser of the TV. It shows a code of 6 digits.
2. In the ERP: **Live Dashboard → Show on TV**, type the code and a name (needs `settings.edit`).

- The TV stays connected after a restart, until it is disconnected in the same dialog. Its key opens this one page, read-only, without prices; only a hash of the key is stored.
- Clicking a job (or choosing it with the remote) opens its whole process: every operation with machine, operator, pieces and days. It goes back to the dashboard after 3 minutes without input.
- It fits itself to any screen, lying or upright, and turns long lists by itself; only a phone scrolls. It loads anew every 6 hours, which also brings new versions.
- The web build targets browsers from about 2019 on. If the browser of a TV is older, use a TV stick or a small computer on its HDMI port.
- Codes are kept in the memory of the API for 10 minutes: restarting it means a new code, connected TVs are not affected.

## AI access (MCP)

Make a key under **Settings → AI access (MCP)** (needs `settings.edit`). It is shown once; only a hash is stored. In Claude Code:

```bash
claude mcp add --transport http akshar-erp https://<host>/api/v1/mcp --header "Authorization: Bearer <key>"
```

- **Read-only, twice**: the server only offers functions that read, and its database connection refuses every change.
- A key shows what its owner may see, checked on every call. It stops when it is removed or expires, or when its owner is deactivated or the company suspended.
- Tools: `list_records`, `get_record`, `planning_board`, `run_report`, `day_summary`, `kpis`. Team Chat, passwords and the activity log are not offered.
- What the AI program reads leaves the server and goes to its maker. Give keys only to people who may share this data.

## Quality checks

```bash
npm run typecheck      # shared, api and web
npm run lint           # ESLint (flat config at eslint.config.mjs)
npm test               # API (Vitest + Supertest, real database) and web (Vitest + Testing Library)
npm run build          # shared → api → web production builds
```

API tests use a separate database. Set `DATABASE_URL` in `apps/api/.env.test` (for example `akshar_admin_test`). The test setup refuses to run unless `DATABASE_URL` names the `akshar_admin_test` database, so it cannot wipe development data.

## Configuration

See `.env.example` for every variable. Key settings:

| Variable                                              | Purpose                                                                             |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `JWT_ACCESS_SECRET`                                   | Signs access tokens. Required; the API refuses placeholder values in production.    |
| `WEB_ORIGIN`                                          | The only origin allowed by CORS (the web app).                                      |
| `COOKIE_SECURE`                                       | Must be `true` in production (HTTPS). Enables HSTS.                                 |
| `LOGIN_MAX_FAILED_ATTEMPTS` / `LOGIN_LOCKOUT_MINUTES` | Lockout policy.                                                                     |
| `REFRESH_TOKEN_TTL_DAYS`                              | Idle session lifetime.                                                              |
| `PASSWORD_RESET_TTL_MINUTES`                          | Reset link lifetime (single use).                                                   |
| `UPLOAD_DIR`, `MAX_AVATAR_BYTES`                      | Avatar storage.                                                                     |
| `MAX_CHAT_FILE_BYTES`                                 | Largest chat file, 25 MB by default. Kept in `<UPLOAD_DIR>-private`, not public.    |
| `TRUST_PROXY`                                         | `loopback` when a web server on the same machine forwards requests to the API.      |
| `HUDDLE_STUN_URLS`                                    | Lets huddles connect between different networks, e.g. `stun:turn.example.com:3478`. |
| `HUDDLE_TURN_URLS`                                    | Passes huddles on when a firewall blocks a direct connection (coturn).              |
| `HUDDLE_TURN_SECRET`                                  | `static-auth-secret` of that coturn server. Passwords made from it last 12 hours.   |

## Sign-in messages in Slack

1. In Slack, make an app with an incoming webhook for the wanted channel (api.slack.com/apps → Create New App → From scratch → Incoming Webhooks → Add New Webhook to Workspace).
2. Put its address in `apps/api/.env` as `SLACK_LOGIN_WEBHOOK_URL=` and restart the API.

Every sign-in to the ERP (all companies) and the master panel then posts the name, role, company, device and time. Email addresses and IP addresses are not sent. Opening the ERP while still signed in is not a sign-in. A sign-in never waits for Slack; failures are written to the server log as `[slack]`.

## Security notes

- Passwords are hashed with bcrypt (cost 12). Refresh and reset tokens are stored only as SHA-256 digests.
- Auth cookies are HttpOnly and SameSite=Strict. The refresh cookie is scoped to `/api/v1/auth`.
- Permissions are loaded from the database on every request, so revoking a role takes effect immediately.
- Responses never include password hashes, stack traces, or internal error details.
- Swagger is disabled when `NODE_ENV=production`.

## Email (password reset)

No SMTP transport is wired up yet. In development the reset link is printed to the API console. In production, `apps/api/src/utils/mailer.ts` throws rather than silently dropping the email, so add a transport there before enabling password reset in production.

## Production checklist

1. Set `NODE_ENV=production`, `COOKIE_SECURE=true`, a real `WEB_ORIGIN` and `API_PUBLIC_URL`.
2. Put the API and web build behind HTTPS, and keep the API on a private network if possible.
3. Review and run `npm run db:migrate` against production **only with explicit approval**, then `npm run db:seed` **on every update**: it gives the default roles the permissions of new modules. Without it only the Super Admin can use them. It is safe to repeat.
4. Create the Super Admin with the CLI. Store the password in a password manager.
5. When a web server such as nginx on the same machine forwards requests to the API:
   - set `TRUST_PROXY=loopback` and have it send `X-Forwarded-For` (nginx: `$proxy_add_x_forwarded_for`), otherwise the login history and login limit see one address for everybody;
   - allow request bodies as large as `MAX_CHAT_FILE_BYTES` (nginx: `client_max_body_size 26m`);
   - do not buffer `/api/v1/chat/stream` and allow it to stay open (nginx: `proxy_buffering off; proxy_read_timeout 1h`).
6. Run one API process. Live chat events are passed on in memory, so a second process would not see them.
7. Back up `<UPLOAD_DIR>-private` with the database: it holds the files sent in the chat.
8. Configure email delivery (see above) before relying on password reset.

## Project layout

```
apps/api/src
  config/        env validation
  database/      Drizzle schema, migrations runner, idempotent bootstrap, seed
  middleware/    authenticate, authorize, CSRF, validation, rate limits, errors
  modules/       auth, profile, users, roles, permissions, dashboard, notifications, settings, rbac,
                 planning, parties, sales, invoices, purchase, items, stock, production, reports,
                 master (companies, plans, subscriptions)
  docs/          OpenAPI definition
  scripts/       create-super-admin, create-master-admin
apps/web/src
  features/      auth, dashboard, users, roles, permissions, profile, settings, errors,
                 planning, orders, sales, invoices, purchase, stock, production, reports, master
  components/    ui (primitives), common (tables, matrix, dialogs), layout
  services/      typed API clients       contexts/   auth, sidebar
  routes/        route table and guards  lib/        API client, formatting
```
