# Utsav Entry

Entry passes for the Hexaware Utsav festival. Next.js 15, TypeScript, Tailwind, PostgreSQL (Neon), Vercel.

## How the day works

1. **Organizer** (`/admin`) uploads the Excel/CSV list (`Emp ID`, `Emp Name`, `Status` Yes/No), previews it, saves it. Re-uploading updates people; it never duplicates them and never clears entries.
2. **Organizer** sets the gate PIN, prints the check-in QR poster (`/admin/poster`) and clicks **Open check-in** on event day.
3. **Employees** scan the poster, type their Emp ID on `/checkin`:
   - Status Yes: green entry pass with their first name and a personal QR.
   - Status No or not on the list: red "Not registered, please wait at the entry desk".
4. **Volunteers** (4-5 phones) open `/gate`, sign in with their name + gate PIN, and point the camera at passes:
   - `/gate` can only scan. Manual entry by Emp ID is on **`/gate-manual`**, which can also scan and needs a separate **manual-entry PIN** the organizer sets in `/admin` (give it only to trusted volunteers). The server refuses manual lookups and admits from phones signed in with the ordinary gate PIN.
   - Green ALLOW with the full name and Emp ID (compare with the badge). Returns to scanning by itself after 2.5 s, or tap **Next scan**. The camera never stops, so there is no lag.
   - Red ALREADY ENTERED at time, by volunteer, with name.
   - Red NOT REGISTERED / NOT A VALID PASS (on `/gate-manual` with an **Enter ID manually** button; on `/gate` "send them to the manual-entry desk"): look up the ID, admit (works for Status No and for people not on the list, who are recorded as walk-ins). Every manual entry is logged with the volunteer's name.
   - **Attendance** button shows live counts.
5. **Organizer** Attendance tab: who entered and when, filters, search, undo a mistaken entry, **Download Excel**.

## Security

| Threat | Defence |
| --- | --- |
| Forged or guessed pass QR | QR holds a random 128-bit value plus an HMAC-SHA256 signature (key from `UE_SECRET`). No Emp ID in the QR. Forgeries are rejected before the database is touched. |
| Same pass used twice / two gates scanning together | One atomic SQL `UPDATE ... WHERE entered_at IS NULL`; PostgreSQL row locking guarantees exactly one green. Tested with 50 simultaneous scans of one pass and a 1,000-person double-scan load test. |
| Someone typing other people's IDs | Same red answer for "not on list" and "Status No"; only the first name is shown; per-phone limit (10 tries, 5 misses per 15 min), per-ID limit (10 per 15 min), per-network ceiling (`UE_RL_IP_MAX`). A pass is bound to the first phone that opens it; other phones are sent to the desk. Max 3 passes per phone. |
| Pass screenshot shared with someone else | Pass works once; volunteers compare the full name on screen with the badge. |
| Volunteer/organizer brute force | Gate PIN: Argon2id hash, 6-12 digits, weak PINs refused, 10 wrong tries per IP and 100 overall per 15 min. Organizer password from env, constant-time compare, rate limited. |
| Lost volunteer phone | Change the PIN (or "Sign out all volunteers"): every volunteer session dies instantly. |
| CSRF / clickjacking / XSS | Same-origin check on every POST, httpOnly SameSite cookies, strict CSP, `frame-ancestors 'none'`, camera allowed only for this site. |
| Data leakage | Database holds only Emp ID, name, status and entry record. Full list and exports are organizer-only; volunteers see counts and the person they are checking. Errors never expose internals. |
| Tampering | Audit log of imports, settings, logins (and failures), passes issued, every scan and manual entry, undo, export. |

## Setup

```bash
cp .env.example .env.local   # fill DATABASE_URL, UE_SECRET (openssl rand -base64 32), UE_ADMIN_PASSWORD
npm install
npm run db:migrate
npm run dev
```

On Vercel: add a Neon database from the Marketplace, set `UE_SECRET` and `UE_ADMIN_PASSWORD`, deploy. Migrations run on every build (`vercel.json`). Region is `sin1` (Singapore), the same region as the Neon database, so each database call is a short hop.

## Tests

```bash
npm run typecheck
UE_TEST_PG=postgres://postgres:postgres@127.0.0.1:5432/postgres npm test     # unit + real PostgreSQL
# load test against a running server (next start) on the same database:
UE_LOAD_BASE_URL=http://localhost:3123 UE_LOAD_DATABASE_URL=postgres://... UE_ADMIN_PASSWORD=... npm run test:load
```

Local load-test result (1,000 people, 5 gates, every pass scanned by two gates at the same instant, 40 requests in flight): 2,000 scans in 3.6 s, 0 errors, exactly 1,000 green and 1,000 "already entered"; scan p50 54 ms, p95 88 ms under that load, about 7 ms when quiet (plus network on the real site).
