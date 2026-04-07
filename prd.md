Project is at /Users/fellix/Documents/Work/projects3/jtswppp/fieldops

To run locally:


cd /Users/fellix/Documents/Work/projects3/jtswppp/fieldops
npm run dev
Login credentials (seeded):

Email: admin@fieldops.com
Password: admin123
Role: admin → redirects to /admin

# Product Requirements Document: FieldOps

**FieldOps** is a workforce check-in and job reporting system designed to eliminate manual data entry by capturing job data directly from the field and syncing it to accounting software.

---

## 1. Problem Statement

**Current Workflow:** Staff work → write notes → admin types data into Excel → admin re-enters data into QuickBooks.
**Problems:** Duplicate work, human error, time-consuming, delayed accounting updates, poor job tracking.
**Goal:** Staff check-in/out in app → data saved to Postgres → admin reviews → export CSV OR push to QuickBooks.

---

## 2. Product Goals

* **Primary:** Replace manual Excel job logging with a mobile job capture system.
* **Secondary:**
  * Reduce admin workload
  * Improve time tracking accuracy
  * Capture location proof with GPS
  * Standardize job reports via service task selection
  * Automate QuickBooks entry
  * Track distance between check-in and check-out locations
  * Future: track full field staff route during job

---

## 3. Target Users

### Field Staff (Mobile Browser → PWA)
**Tasks:** Select service tasks, check in, complete job form, upload photos, check out.
**Requirements:** Super fast mobile UI, works offline, minimal typing, no app install required initially.

### Admin / Manager (Desktop Web)
**Tasks:** Review job records, approve entries, view GPS locations, export accounting data, sync to QuickBooks, manage staff and projects.

---

## 4. Service Task Types

Field staff select one or more tasks per job visit. Some tasks require a quantity input.

| Task | Quantity Required |
|---|---|
| Inspections | No |
| Cleanup Projects | No |
| Common Plan SWPPP | No |
| General Plan SWPPP | No |
| NOI Only | No |
| Camera Install | No |
| Sign Install | No |
| Inlet Protection Install | No |
| Straw Waddle (25 ft) | Yes (units) |
| Extra Projects (Hourly) | Yes (hours) |

---

## 5. Core Features

### 5.1 Authentication
* Email/Password login.
* Roles: Admin, Staff.
* Session persists on mobile (no re-login on every visit).

### 5.2 Mobile App: Job Workflow
* **Project List:** View assigned projects (Name, Client, Address, Date, Status).
* **Task Selection:** Staff selects one or more service tasks for the visit. Quantity input shown for applicable tasks.
* **Check-In:** Records Staff ID, Project ID, selected tasks, Timestamp, and GPS Location (Lat/Lng/Accuracy).
* **Job Form:** Issues found, notes, materials used.
* **Photo Upload:** Capture or upload photos. Stored to Railway Volume (local disk) via abstracted `storage` service — path swappable to Cloudflare R2 or Cloudinary in future with no app changes.
* **Check-Out:** Records check-out Timestamp and GPS Location. Calculates job duration and straight-line distance from check-in to check-out (Haversine formula). Prevents further edits after checkout.

### 5.3 Admin Dashboard (Web)
* **Overview:** Metrics — Pending Reviews, Active Staff, Today's Hours.
* **Live Map:** Toggleable map showing GPS check-in locations of active field staff.
* **Job Records (Timesheets):** Table of all job logs — Project, Staff, Tasks, Check-in/out times, Duration, Distance, Status.
* **Job Detail Inspector:** Full job view — GPS map pins, photos, notes, task checklist, duration, distance.
* **Field Team Management:** Table of staff — Role, Status, Hours this week, Jobs completed.
* **Project Management:** Create/edit projects, assign staff.
* **Accounting Export:** Export records to CSV/Excel. QuickBooks sync in Phase 3.

---

## 6. Offline Capability

* **Requirement:** Mobile must support check-in, task selection, form completion, photo capture, and check-out without internet.
* **Storage:** Data queued in IndexedDB on device. Photos stored as base64 blobs temporarily.
* **Sync:** Auto-syncs all queued records and uploads photos when connection returns.
* **Timestamps:** Captured at moment of action on-device — accurate even if sync is delayed.
* **UI Feedback:** Clear status indicator — "Saved locally — syncing..." vs "Synced ✓".

---

## 7. GPS & Distance Tracking

* Check-in and check-out each record GPS coordinates.
* Distance calculated server-side using Haversine formula.
* Admin can see both GPS pins on a map per job.
* **Phase 4 (Native App):** Periodic GPS pings stored during job for full route tracking.

---

## 8. Photo Storage

* **Now:** Railway Volume (attached to web/API service) — files saved to `/data/photos/`, served via API endpoint.
* **Future:** Swap to Cloudflare R2 (S3-compatible) or Cloudinary by updating `storage.ts` only — no changes to app logic.
* Photos organized by: `/photos/{project_id}/{checkin_id}/{filename}`.
* Cost: Railway Volume ~$0.25/GB/month — cheap for early stage.

---

## 9. QuickBooks Integration (Phase 3)

Approved job records synced to QuickBooks Online via API.
* **Objects:** TimeActivity (work hours), Invoice (billing), Expense records.
* **Flow:** Admin approves → System maps data → API sends to QB → QB returns ID → System stores sync status.
* **DB fields added from day one:** `qb_sync_status` (pending | synced | failed), `qb_id`.

---

## 10. Technical Architecture

### Frontend
* **Framework:** SvelteKit — fast, compiles to minimal JS, unified mobile + admin codebase.
* **Styling:** Tailwind CSS.
* **Mobile:** Mobile browser first. PWA (service worker + manifest) added in Phase 2. Capacitor native wrapper in Phase 4.

### Backend
* **API:** SvelteKit server endpoints (`+server.ts`) — no separate backend service needed.
* **ORM:** Drizzle ORM — lightweight, TypeScript-native, easy migrations.
* **Database:** PostgreSQL (Railway managed).
* **File Storage:** Railway Volume (Phase 1) → Cloudflare R2 (Phase 3+).
* **Hosting:** Railway (web service + Postgres + Volume).

### Database Schema (Core Tables)

```
users              → id, name, email, password_hash, role, phone, created_at
sessions           → id, user_id, expires_at   ← Lucia auth sessions
projects           → id, client_name, project_name, address, lat, lng, status, created_at
tasks              → id, name, requires_quantity, unit_label
assignments        → id, user_id, project_id, date
checkins           → id, user_id, project_id, timestamp, lat, lng, accuracy, synced_at
checkouts          → id, checkin_id, timestamp, lat, lng, duration_mins, distance_km
job_tasks          → id, checkin_id, task_id, quantity, notes
photos             → id, checkin_id, file_path, file_size, timestamp
job_notes          → id, checkin_id, issues, materials, general_notes
accounting_records → id, checkin_id, qb_sync_status, qb_id, exported_at
```
> All 11 tables created in Neon DB as of 2026-03-13.

---

## 11. Build Phases & Task List

### Phase 1 — Foundation & Auth ✅ COMPLETE
> Goal: Project scaffold, database, login working.
> Status: Done — 2026-03-13

- [x] Scaffold SvelteKit project with Tailwind CSS v4
- [x] Set up PostgreSQL on Neon (dev) — Railway Postgres for prod
- [x] Configure Drizzle ORM + push schema to DB (all 11 tables)
- [x] Build `users` + `sessions` tables + seed admin user (`admin@fieldops.com`)
- [x] Email/password auth with Lucia + Argon2 hashing
- [x] Login page (mobile-optimised, Plus Jakarta Sans, indigo design)
- [x] Role-based route guards (`/admin` → admin only, `/app` → any auth user)
- [x] Seed 10 service tasks into `tasks` table
- [ ] Railway deployment pipeline — **next step before Phase 2**

### Phase 2 — Mobile Job Workflow (Core) 🔄 IN PROGRESS
> Goal: Field staff can check in, do tasks, take photos, check out.
> Status: UI scaffolded with mock data — needs real GPS + DB writes wired up

- [x] `projects`, `tasks`, `assignments` tables created in DB
- [x] Tasks seeded (all 10 service types with quantity flags)
- [x] Mobile: Task selection screen (multi-select, quantity inputs per task)
- [x] Mobile: Check-in UI → GPS capture UI + status card
- [x] Mobile: Job form (notes/materials textarea)
- [x] Mobile: Photo capture/upload UI (add/remove photos)
- [x] Mobile: Check-out UI → duration display + synced state
- [x] Build abstracted `storage.ts` service (local disk → R2 swap-ready)
- [x] `geo.ts` Haversine distance formula
- [x] API: `POST /api/checkin`, `POST /api/checkout`, `POST /api/photos`, `GET /api/projects`
- [ ] Wire mobile UI to real API calls (replace mock setTimeout with fetch)
- [ ] Real GPS capture via `navigator.geolocation` on check-in and check-out
- [ ] Mobile: Project list page (assigned projects from DB)
- [ ] Photo upload: compress client-side before upload (max 1MB)
- [ ] Mobile UI polish — test on real phone

### Phase 3 — Offline Support
> Goal: App works with no signal, syncs when back online.

- [ ] IndexedDB queue for check-in/out/tasks/notes when offline
- [ ] Photo queue (base64 in IndexedDB, upload on reconnect)
- [ ] Auto-sync service on connection restore
- [ ] Sync status indicator in mobile UI
- [ ] Conflict handling — timestamps recorded on-device

### Phase 4 — Admin Dashboard (Real Data)
> Goal: Admin dashboard wired to live DB data.
> Status: UI scaffolded with mock data — needs real DB queries

- [x] Admin: Overview metrics UI (cards)
- [x] Admin: Job records table UI
- [x] Admin: Job detail inspector UI (map placeholder, photos, tasks, notes)
- [x] Admin: Live map toggle UI (placeholder)
- [x] Admin: Staff management table UI
- [ ] Wire all admin views to real DB queries
- [ ] Admin: Real metrics from DB (pending reviews count, active staff, hours today)
- [ ] Admin: Job detail — show real GPS pins on map (Leaflet or Google Maps)
- [ ] Admin: Staff management — real staff from DB, edit roles
- [ ] Admin: Project management (create/edit/assign staff)
- [ ] Admin: Approve / reject job records (update status in DB)

### Phase 5 — Export & Reporting
> Goal: Admin can export data for accounting.

- [ ] CSV/Excel export of job records
- [ ] Filter by date range, staff, project, status
- [ ] Summary report per project (total hours, tasks completed)

### Phase 6 — PWA
> Goal: Mobile app installable, works fully offline.

- [ ] Add service worker (cache app shell)
- [ ] Add web manifest (icon, name, theme)
- [ ] Offline fallback pages
- [ ] Test install on iOS Safari + Android Chrome

### Phase 7 — QuickBooks Integration
> Goal: One-click sync approved records to QuickBooks Online.

- [ ] QuickBooks OAuth2 connection flow
- [ ] Map job records to QB TimeActivity / Invoice / Expense objects
- [ ] Sync endpoint + QB API calls
- [ ] Store `qb_id` and `qb_sync_status` per record
- [ ] Admin UI: sync button + status per record
- [ ] Error handling + retry for failed syncs

### Phase 8 — Native App (Future)
> Goal: Capacitor wrapper for App Store / Play Store distribution.

- [ ] Wrap SvelteKit app with Capacitor
- [ ] Native GPS background tracking (route pings)
- [ ] `gps_pings` table for route reconstruction
- [ ] SQLite local storage (replace IndexedDB)
- [ ] Push notifications for job assignments

---

## 12. Non-Functional Requirements

* Mobile pages must load in under 2 seconds on 4G.
* GPS capture must not block the UI.
* All API responses under 300ms for list endpoints.
* Photos compressed client-side before upload (max 1MB per photo).
* No sensitive data stored in localStorage — use httpOnly cookies for sessions.
