# Tournament attendance check-in

The public masterlist is at `/checkin/`, with all 36 current players grouped alphabetically by team, including sixth men. Search by player or team and filter by team or attendance status. Players can check their status and confirm attendance on the masterlist. The homepage shows team lineups without check-in links or attendance status.

The confirmation deadline is **December 22, 2026, 11:59 PM Philippine time (UTC+8)**. The server accepts confirmations through that final minute and closes at December 23, 00:00 PHT. This records a personal commitment to attend the December 26–27 tournament; it is separate from being physically present on match day.

## Start and distribute signatures

Use Node.js 24 or newer. No packages need to be installed.

```powershell
npm run setup:checkin
npm start
```

Open `http://127.0.0.1:3000/checkin/`. Check-in does not require an admin account or OpenDota configuration.

Setup creates an independently random, player-specific signature for each roster entry. The private organizer masterlist is `.data/checkin-signatures.csv`, next to the SQLite database. Open it locally in a spreadsheet or text editor. It is grouped by team and contains each player's name, role, roster key and signature. Send each player only their own signature after they contact you through their known account. They find their name, paste the signature and explicitly confirm their own availability. A valid submission changes the shared status to **Personally confirmed** and records the server time, displayed in PHT.

The CSV and `.data/ftap.sqlite` are ignored by Git and excluded from the Docker image and public server. Keep a private backup of both. Plaintext signatures are in the CSV only; the database stores their hashes. Repeating setup preserves existing signatures and confirmations and issues codes only to newly added players. It cannot recover plaintext codes if the CSV is lost. Do not regenerate an independent database after distributing codes: the server must use the matching database.

Codes work only for their assigned player and can confirm attendance once before the check-in deadline. Keep the code after check-in. Each roster player can also use it to sign in to the [playoff prediction contest](ADMIN.md#perfect-bracket-contest), including substitutes and players who missed attendance confirmation. Anyone with the code can view the player’s bracket and edit it until the contest closes. There is no captain or administrator action to mark another player confirmed. Codes can be forwarded; possession of a code is the verification method. The organizer's direct conversation is the identity check.

## Hosting

For a complete Railway walkthrough, follow [RAILWAY.md](RAILWAY.md): connect the repository, attach persistent storage, configure startup, download the live signature masterlist, and connect GitHub Pages.

Live attendance requires the existing Node service and a persistent SQLite database. Static hosting alone can display and search the roster but cannot save or verify shared attendance. When the API is unavailable, the page explicitly displays **Status unavailable** and disables confirmations; it does not store a pretend confirmation in the visitor's browser.

For a separately hosted static site, set the existing public `matchApiBaseUrl` in `community.js` to the backend HTTPS base URL. Both match results and attendance use that backend. Public check-in reads and code-authenticated submissions support cross-origin requests without administrator cookies.

Run `npm run setup:checkin` against the production database on the Node host and distribute that host's private CSV, or securely transfer the already generated database and CSV to its persistent private volume before starting the service. Never place these private files in the static website or commit them. With a custom `DATABASE_PATH`, the CSV is written beside that database. Database credentials and volume configuration follow [ADMIN.md](ADMIN.md).

## Roster updates and verification

`tournament/index.html` remains the roster source. After editing players or photos, run:

```powershell
npm run build:checkin
npm run setup:checkin
npm test
```

`build:checkin` updates `checkin-data.js`, which contains only the public roster and event settings. The API reads the roster from `tournament/index.html` on startup, so restart after roster changes. Codes for removed entries are retained privately but cannot confirm a player absent from the active roster. A changed team or IGN creates a new roster key and requires a new signature.

The automated tests cover roster completeness, unique code generation, hash-only database storage, wrong-player rejection, explicit consent, single use, persistence, setup idempotence, private-file blocking, cross-origin requests, rate limits, and the exact PHT deadline boundary.
