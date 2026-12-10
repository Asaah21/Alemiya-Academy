# Alemiya Academy School Management System

Version 1 of a simple school system for a small basic school (Nursery 1 to JHS 3): students, weekly student attendance, daily staff attendance, results and report cards, cash fees with receipts, parent portal, and term reports.

**The build plan is the source of truth:** https://claude.ai/artifact/CfQmuD4oXb1DU3QFN46rip
Read sections 1 to 7 and 10 before changing anything. Pick a task from the Task Tracker (section 8), mark it In progress, and add a Handoff Log row (section 9) when you finish.

## Stack

React, Vite, TypeScript, Tailwind CSS, React Router, Supabase (database, login, row-level security), Netlify (hosting and functions).

## Run it locally

```bash
npm install
cp .env.example .env.local     # then paste the Supabase public (anon) key into .env.local
npm run dev                    # open the address it prints
npm test                       # run the rule tests
npm run build                  # type-check and build into dist/
```

## Starting fresh: clear all data (run once, before the pilot)

`supabase/reset_for_pilot.sql` wipes every record (students, scores, payments, staff list and so on) and sets the school up again: the 2026/2027 year with its three terms, the 13 classes with their subjects, the 1 to 9 grading scale, and school fees of GH₵ 355 (pre-school) and GH₵ 345 (primary) for every term. It keeps the Admin and Staff logins and the school details. It cannot be undone, so download the Excel export and full backup first (Set up > Backup and export). It does nothing until you change `NO` to `YES` near the top.

After the main migrations, also run `supabase/migrations/20261209000100_simplify_setup.sql` if you set the database up earlier (`run_all.sql` already contains it for a new project).

## How the school's rules work

- **Scores are 70/30.** Teachers type each pupil's class mark and exam mark, both out of 100, as on the paper report card. The system keeps 30% of the class mark and 70% of the exam mark; the subject total is out of 100 and gets a grade on the 1 to 9 (WASSCE) scale.
- **Fees.** Each class has fee lines per term (GH₵ 355 pre-school, GH₵ 345 primary). A pupil can pay in parts. A *Partial scholar* pays a fixed GH₵ 205; a *Scholar* owes nothing (the Admin sets this on the student's page). Everything that shows balances uses the same rule.
- **Report cards** follow the school's two paper cards: pre-school (Nursery and KG) and primary (Basic and JHS).
- There is one academic year with three terms; the Admin edits their dates in Set up > Academic year and terms.

## Database setup (T02)

The database tables are defined in `supabase/migrations/` (seven numbered files). For a new, empty Supabase project:

1. Open Supabase, then **SQL Editor > New query**.
2. Open `supabase/run_all.sql` in this repository, copy everything, paste it into the editor, and click **Run**.
3. Check it worked: **Table Editor** should list 23 tables, each marked "RLS enabled". Or run `select count(*) from information_schema.tables where table_schema = 'public';` and expect 23.

Row-level security is switched on in T02. T03 (`20261118000800_roles_and_policies.sql`) adds the access rules: Admin and Staff roles, and the browser can read or write nothing for anyone without an active profile.

### First Admin (T03)

1. Supabase > Authentication > Sign In / Providers: turn **off** "Allow new users to sign up" (accounts are invite-only).
2. Supabase > Authentication > Users > Add user > Create new user: the headmaster's email and a password, with **Auto Confirm User** ticked.
3. SQL Editor: run `supabase/migrations/20261118000800_roles_and_policies.sql`, then `supabase/bootstrap_first_admin.sql` after replacing the name and email placeholders.
4. Log in at the site. Add everyone else from **Users** (Admin only).

Changing the database later: add a new numbered file in `supabase/migrations/`, run `npm run db:bundle`, and run only the new file in Supabase. Run `npm test`: `supabase/tests/schema.test.ts` applies every migration to a local test database and checks the rules (A4 days absent, score limits, payments never edited or deleted, no deletions, history of corrections).

## Environment variables

| Name | Where to find it | Secret? |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Supabase > Project Settings > API > Project URL | No |
| `VITE_SUPABASE_ANON_KEY` | Supabase > Project Settings > API > `anon` public key | No (protected by row-level security) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase > Project Settings > API > `service_role` key | **Yes**: tick "contains secret values". Used only by `netlify/functions/manage-users.mts` |

Set all three in Netlify under Site configuration > Environment variables. **Never** put the `service_role` key in this repository, in front-end code or in chat. It belongs only in Netlify environment variables used by functions in `netlify/functions/`.

## Folder layout

```
src/features/       one folder per module: setup, students, attendance, staff-attendance,
                    results, report-cards, fees, reports, parent
src/lib/            shared calculations and their tests (attendance, totals, grades, positions,
                    balances, turnover). Every business rule in the plan gets a test.
src/pages/          screens
supabase/migrations/  database changes, in order (one numbered file per change)
supabase/run_all.sql  generated: all migrations in one file for the first setup
supabase/tests/       database tests (schema, rules, later access rules)
scripts/              helper scripts (npm run db:bundle)
netlify/functions/    server code (invites, parent access codes, parent login)
```

## Working rules

- One branch per task, named with the task ID, for example `T02-database-tables`.
- Every task ends in a working app: `npm test` and `npm run build` must pass.
- No secrets in code. Records are never deleted; they are voided with a reason.
- Do not change a decision or business rule from the plan without owner approval.

## Time-savers

- **Start new year** (Set up > Academic year and terms): creates the next year with its three terms (dates moved one year on) and copies the fees. It does not change the current term or move students; make Term 1 current when the year begins, then run Year-end promotion.
- **Autosave on Enter Scores:** marks are saved a moment after typing stops, and a copy is kept on the device so a refresh or lost signal loses nothing.
- **Marks from Excel:** on Enter Scores, press "Download sheet", fill in the marks, save as CSV and upload it. The boxes are filled in for checking; students are matched by admission number or name.

## Loading the real school data (pilot)
1. Run `supabase/migrations/20261209000100_simplify_setup.sql` and `20261209000200_locality_hometown.sql` and `20261210000100_gender_optional.sql` and `20261210000200_partial_scholar_fee.sql` and `20261210000300_payment_collector.sql` (or let `run_all.sql` do a fresh database).
2. Optional clean start: `supabase/reset_for_pilot.sql` (change `'NO'` to `'YES'`). It also sets up the 13 classes, subjects and fees.
3. Set up > Import students: upload the student sheet (Locality is imported).
4. `supabase/seed_staff.sql`: adds the staff and their classes.
5. `supabase/mark_all_paid.sql`: records everyone as fully paid this term; then correct the exceptions on the Payments screen.
