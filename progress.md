# JT SWPPP CRM / FieldOps

## What This App Is

Mobile-first field operations app for JT SWPPP crews plus an admin operations dashboard.

Field staff use the app on their phone to:
- check in with GPS
- select a project during the shift
- record service tasks with optional quantity, notes, and photos
- check out

Admin uses the app to:
- review timesheets and task history
- monitor who is currently checked in
- inspect GPS/task/photo details
- manage users, companies, projects, and task rates
- export weekly reports to Google Sheets or Excel
- sync accounting data to QuickBooks

## Stack

- SvelteKit 5
- TypeScript
- Tailwind CSS v4
- Better Auth
- Drizzle ORM
- PostgreSQL
- Leaflet + OSM
- IndexedDB offline queue
- Mapbox server-side reverse geocoding

## Current Field Flow

1. Login
2. `/app` redirects straight to `/app/job/quick`
3. `/app/job/quick` finds or creates the fallback `General` project and redirects to `/app/job/[projectId]`
4. Field page shows:
   - map + check-in button before check-in
   - mileage row after check-in
   - project dropdown after check-in
   - task list for the selected project
   - completed tasks list for the current shift
5. Task behavior:
   - selecting the project dropdown sets context only
   - tapping a simple task saves it immediately
   - tapping a quantity task opens an active editor
   - quantity tasks are saved only when `Done Task` is pressed
   - `Cancel` discards the active quantity-task draft
6. Checkout is still explicit and ends the shift

## Current Admin Flow

- `/admin` is the main operations dashboard
- Dashboard shows a live small card for currently checked-in crew
- `Reports` contains:
  - `Timesheets`
  - `Summary`
  - `Weekly Reports`
- Timesheets rows open a right-side detail drawer
- Timesheet detail now shows:
  - check-in / check-out details
  - mileage
  - task list
  - project summary for multi-project shifts
  - project labels on task cards
  - route map
  - notes
  - photos

## Important Current Behavior

- Reverse geocoding happens server-side only
- Check-in, checkout, and task completion each reverse geocode independently
- Raw coordinate fallback is hidden in field completed-task cards
- Offline queue supports check-in, tasks, photos, and checkout
- Task/photo timestamps are preserved when syncing later
- User role enum is:
  - `admin`
  - `supervisor`
  - `sales`
  - `field`
  - `builder`
- Legacy `staff` input is normalized to `field` in the user APIs

## Recent Completed Work

- Fixed offline queue contract so queued tasks/photos/checkouts match server APIs
- Preserved offline timestamps for check-in, task completion, photo upload, and checkout
- Restored intended field entry flow so `/app` returns to the field check-in page
- Added explicit task UX:
  - simple task tap = save
  - quantity task tap = edit
  - explicit `Done Task` / `Cancel`
- Added project context in admin timesheet detail for multi-project shifts
- Fixed task reverse-geocode env access to use `env.MAPBOX_TOKEN`
- Hid raw lat/lng fallback from field completed-task UI
- Moved admin `Timesheets` into the `Reports` section as a sub-tab
- Removed generated avatars from the admin team and summary tables
- Added a live dashboard card for currently checked-in crew
- `npm run check` passes

## Known Gaps / Next Practical Work

- Real-world mobile QA on the field flow
- Clean up admin Svelte warnings in `src/routes/admin/+page.svelte`
- Decide whether admin should also hide raw coordinate fallback strings
- Decide whether `General` quick project should remain permanent or be replaced later with assignment-driven entry

## Main Routes

- `/login`
- `/app`
- `/app/job/quick`
- `/app/job/[projectId]`
- `/app/history`
- `/app/summary`
- `/admin`

## Main APIs

- `/api/checkin`
- `/api/checkout`
- `/api/job-tasks`
- `/api/job-notes`
- `/api/photos`
- `/api/projects`
- `/api/admin/records`
- `/api/admin/weekly-reports`
- `/api/users`
- `/api/users/[id]`
- `/api/settings`
- `/api/qb/*`
- `/api/auth/microsoft/*`

## Canonical Project Notes

This file is the single source of truth for:
- what the app is
- how the current UX works
- what was recently changed
- what should happen next
