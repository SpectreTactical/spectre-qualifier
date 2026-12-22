# Spectre Qualifier

A separate, offline-first PWA for firearm qualifiers (live at https://spectretactical.github.io/spectre-qualifier/, Firebase project `spectre-qualifier`,
separate from the club's Spectre Scoring project and logins). A qualifier is a **config file**; the engine scores any config.
First config: Federal Air Marshal TPC (verified course, 19 Dec 2026 build). FBI pistol / FBI shotgun are **TODO stubs** (no course data, cannot score).

## Release status (12 Dec 2026)
- **Live on the site today:** scoring, corrections, online shooter registration, indemnity forms, match directors (hosts), and the login fix (the app waits for the saved login before any anonymous sign-in).
- **Staged, NOT live until Gideon approves a release:** landscape + Spectre-branded A4 results sheet, write-only cloud backup, and the code-review fixes (this folder).
- **The Firestore rules are published separately** in the Firebase console / CLI (the copy in this repo is not deployed by GitHub Pages). Publish `firestore.rules` before or with the site files, otherwise directors see "not saved – Missing or insufficient permissions" on the cloud backup and registration cannot store indemnity times.

## Files
| File | What |
|---|---|
| `index.html` + `app.js` | the app: Match · Shooters · Score · Results (localStorage `spectreQualifier.v1`), director sign-in, registration set-up, cloud backup, optional dark mode (`spectreQualifier.theme`) |
| `engine.js` | pure scoring engine (browser + Node): validate, parChecks, evaluate, stripPii, looksPii, cloudClean, cloudPrivacyOk |
| `stagedef.js` | import a Stage Designer briefing (`kind: "stagedef"`, `v: 1`) from a JSON file or `#stagedef=` hash; sanitizes the SVG diagram |
| `qualifiers/fam-tpc.js` | FAM TPC config (verified) |
| `qualifiers/fbi-*.todo.js` | placeholders, `status:"todo"`, shown disabled |
| `register.html` | shooter registration page + match director indemnity view (`&org=1`); network-first, never cached |
| `reg-core.js` | registration, opt-in ID/cell (admin-only), indemnity PDF, in-app dialogs |
| `firebase-config.js` | the ONE swappable Firebase config; refuses the main `spectre-scoring-5ddda` project |
| `firestore.rules`, `firebase.json` | rules for the qualifier's own project (see below) |
| `sw.src.js` → `build.sh` → `sw.js` | service worker; run `./build.sh` after any change: the cache name is a hash of the cached files. The Firebase SDK cache is kept across updates. |
| `indemnity-pdf.js`, `indemnity-form.pdf`, `qrcode.js`, `icons/`, `fonts/`, `manifest.webmanifest` | libraries, club form, icons, Barlow fonts for the results PDF |
| `results-pdf.js`, `vpdf-logo.js`, `vendor/jspdf.umd.min.js` | A4 landscape results PDF (real text, embedded Barlow, vector logo, archive QR; no `window.print()`). Sub-rows stay compact: no stage titles, `Points short: 110 / 135`, `Missing: S1, S2, tally`. |

## Scoring
Per par check the RO taps **Within par** / **Over par** (optional time; a time that disagrees with the flag is a warning only). Time fields are decimal text inputs (`.` or `,`). On a combined-par stage with more than one string, the RO can enter each string time (`Str 1`, `Str 2`, …); the app stores those in `par[key].strings` and writes the rounded sum to `par[key].time`. Older scores that only have `time` still load. After the last stage: one tally (inner / outer / miss).
PASS = within par on every check AND points ≥ minPoints. Hits ≠ total rounds → warning, still scored. Missing flag/tally → INCOMPLETE (DNF). Any over-par → FAIL.
Saved results lock; "Correct this result…" records every change in an edit history (kept in backups, never in the archive export). Time exactly on par = within par.

## Stage Designer hand-off (briefing only)
Match tab → **Stage briefing**: import a `stagedef` JSON file, or open a `#stagedef=…` link from the Stage Designer. The payload after `#stagedef=` is the same `Z`/`P` + base64url packing as the Stage Designer / Scoring QR codes (`Z` = deflate-raw). The app checks `kind === "stagedef"` and `v === 1`, sanitizes the inline SVG `thumb` (no `<script>`, no `on*` handlers, no external `href`), and shows title, subtitle, firearms, par, limited/cover, target counts, rounds, rules and the diagram on the Match and Score tabs.
Importing a stage definition **does not** change a verified qualifier course: FAM TPC (and any other verified config) stays a fixed code file and is scored exactly as before. Shooter ID numbers, cell numbers and e-mails in an imported file are dropped and never stored or shown.

## Registration and match directors
- A **match director** signs in with a club email (Match tab → Match director card). Their uid must be listed in `hosts/{uid}` (added by hand in the Firebase console; admins in `admins/{uid}`). Create the login in the app first, then add the uid.
- Match tab → Shooter registration → **Create a registration…**: match name, date, venue, closing time, **indemnity form time in / out** (default 09:00 / 16:30), divisions, squads, classes, categories, note. Shooters get one link / QR (`register.html?m=CODE`).
- A registration is held by one phone (the "main phone"): the match director who created or took it. Another listed match director can take it only when it is unclaimed; there is no mid-shoot handover. Claiming gives no ID/cell access.
- **Import as shooters** copies only scoring fields (never e-mail, ID, cell or the edit token). Each shooter keeps a one-way registration id (`rid`), so a re-import updates the same shooter even after a rename, and two visitors with the same name and no member number stay separate. Older data without ids matches on name + member number.
- Indemnity forms print the registration's time in / out; ID and cell numbers are filled in only for a signed-in club admin, from the opt-in private records.

## Cloud backup (write-only safety net)
Only for a phone signed in as a match director (never an anonymous login). The phone stays the source of truth and scores fully offline; the app never reads the cloud copy back.
- Where: `backups/{uid}/matches/{mid}` (one doc per match; `mid` is new for each "New match") + marker `backups/{uid}` = { v, at }.
- Doc: { v, at, matchId, matchName, date, qual, shooters (count), scores (count), data }. `data` is the same JSON as "Save backup file" (match, shooters, scores incl. edit history), scrubbed by `stripIdCell` (reg-core), `stripPii` and `cloudClean` (engine: ID / cell / e-mail keys dropped, look-alike values blanked) and checked by `cloudPrivacyOk`; the rules repeat the check and cap `data` at 500 000 characters.
- When: 5 s after the last save (debounced), every 3 min while a match is open (only if changed), at once when the app is hidden or the phone is back online, 3 s after launch. Offline or no reply in 20 s → "waiting for signal", retried after 15 s, 30 s, 1, 2, 4 min, then every 5 min. Status line: Match tab → This phone.
- Rules: the owner director creates/updates own docs; owner or admin reads; admins list; nobody deletes from a client.
- Restore is not built: an admin copies the doc's `data` field from the console into a .json file and uses "Load backup file…".

## Results and the Spectre archive (manual step)
1. Results tab → **Download A4 PDF** (landscape, Spectre branded, works offline and in installed Home Screen apps) or **Export results (JSON)**.
2. The export is an archive record `{ id, idx, data, qualId }` with `kind:"qualifier"`. The id is `Q` + date + qualifier id + a 4-character suffix from the match (fits the archive's `[A-Z0-9]{12,20}` rule), so two matches on one day never collide and re-exporting a match gives the same id. Fields are only ever added; the qualifier id is in `qualId` and `data.qualifier.id`.
3. After Gideon approves, a publisher writes `archive/{id}` and `archive/{id}/data/main` in the MAIN project. The archive page must already know `kind:"qualifier"` (listed with club shoots, never in the season standings).

## Data protection
The phone keeps names, SWPC member numbers, division/PF/category/class/squad and scores. ID/cell live only in `regs/{code}/private/{token}` (opt-in; the holder may remove them while registration is open, admins may list/read/purge). If removing one fails, the shooter is told and the record stays. Exports and cloud backups never contain e-mail, ID or cell numbers (a scrub plus a final check; the rules refuse them as well).

## Firestore rules (summary)
admins/hosts: read own doc only, written in the console. regs: any signed-in user can read by code; the creator or the claiming match director writes; optional timeIn/timeOut as HH:MM. entries/counts: shooter self-registration with squad-limit checks. private: holder only (admins list/purge). backups: see above. Everything else is denied.

## Tests
PDF generation is covered by `tests/test-results-pdf.js` (`node tests/test-results-pdf.js`; needs `pdftotext`). Decimal time parsing, per-string auto-sum, and the mobile Score tab are covered by `tests/test-score-times.js` (`node tests/test-score-times.js`; needs Chrome). Stage-definition file/hash import, SVG sanitization, briefing rendering, and unchanged verified scoring configs are covered by `tests/test-stagedef.js` (`node tests/test-stagedef.js`; needs Chrome). The older UI / rules suites are **not in this repository**. They live next to the build on the build box (`release-qual-fixes/t/`, run with `t/run-all.sh`; a copy is also in the upload folder under `tests/` if you want to add it). They need Java and firebase-tools, and run only against the local Firebase emulators with a demo project and made-up data; nothing real is touched.
| Suite | What |
|---|---|
| `test-engine.js` | scoring engine, corrections, cloud scrub, service-worker cache cleanup, cleanup checks (Node) |
| `test-rules.js`, `test-rules-hosts.js`, `test-rules-backup.js`, `test-fixes-rules.js` | rules on the emulator: registration, hosts, backups, indemnity times, removal errors |
| `test-hosts-ui.js` | headless Chrome: director sign-in, taking/holding a registration, login survives reload |
| `smoke.js` | headless Chrome: register → import → score → corrections → print → export → offline reload |
| `test-cloudbackup-ui.js` | headless Chrome: backup trigger, offline queue and flush, hidden app, anonymous phone never backs up |
| `test-fixes-ui.js` | headless Chrome: stable-id import, archive id, indemnity times, test hooks off by default |
Test hooks (`window.SQAPP`, `__lastDownload`, `__lastIndem`, `SSREG`) exist only when `window.SQ_TEST_HOOKS === true`, which only the tests set.
