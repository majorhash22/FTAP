# FTAP match administration

The site includes a Node.js service, a persistent SQLite database, and /admin/. The existing public website and team banners remain in place.

## Perfect bracket contest

Open **Predict the bracket** on the tournament page, or visit `/predictions/` on the Node host. The contest opens with the release. Submissions and edits close automatically at **5:00 PM Philippine time on December 26, 2026** (09:00 UTC). The server checks the deadline during the database write. No scheduled job or manual lock is required.

All current roster players with an existing [FTAP check-in signature](CHECKIN.md) can enter, including substitutes and players who did not confirm attendance. Use **Enter signature** to access the same bracket on another device. The signature identifies one player and should be kept private. The prediction service only reads check-in records. Sign-in does not confirm attendance or change the attendance deadline.

Invited guests use **Enter signature** with their case-sensitive guest pass. Each invitation is valid for one guest and tournament. Guests appear as **Guest** in the prediction list and count toward the contest total. They have no team or attendance record. Only the public verification key belongs in the guest list. Keep the actual pass private.

Place the six teams into the four upper and two lower opening slots. Pick each series winner through the Grand Finals. Changing an earlier pick clears dependent picks whose matchups changed. **Submit bracket** records one complete entry. **Update bracket** replaces that entry before the deadline. Only the last successfully saved version counts. Unsaved edits are lost on reload. If two devices edit the same version, the second save is rejected until the player reloads.

In **Match desk → Predictions**, select an entry to inspect its eight series, or choose **Expand all**. Search by player, team or champion. **Refresh** reloads all entries. Scoring starts at the deadline and uses the official results published under **Playoffs**. Each series requires the correct team pair in that slot, in either order, and the correct winner. Series scores are irrelevant. After all eight results are published, filter by **Winner** for every perfect entry. Official corrections recalculate the results without rewriting anyone’s predictions.

Sessions last up to 12 hours and end on server restart. The persistent SQLite database holds one bracket per tournament and roster key. Keep the existing database and signature list. For release checks, verify the public bracket is open until the cutoff, signature access is available, and unauthenticated requests to `/api/admin/predictions` return 401. Restore the prior deployment if startup, the deadline or privacy checks fail. Keep the database volume intact. The new `bracket_entries` table is additive.

## Start locally

Use Node.js 24 or newer. There are no npm dependencies to install.

~~~powershell
npm run setup:admin
npm start
~~~

Setup prompts for an admin username and a password of at least 14 characters. Password input is hidden. Only a salted scrypt hash is saved in .env; neither .env nor the database is committed to Git.

Open http://127.0.0.1:3000/admin/ and sign in. The public groups are at http://127.0.0.1:3000/tournament/#groups.

Use the same hostname and port as PUBLIC_ORIGIN. The default is 127.0.0.1, rather than localhost, so session and request-origin validation are predictable.

## Tournament Management

Sign in and open **Tournament Management**. Select a team in the relevant match and click **Publish winner**. This works for private lobbies without a match ID. **Reset pick** discards an unsaved selection and restores the last published winner, if any. To correct a published win, choose the other team and click **Update winner**. To return just that game to pending, click **Reset result** and confirm. If another admin changed the same result first, refresh before trying again.

The tournament page’s **Groups** section shows match winners and team records in the original team order. It refreshes every 15 seconds while visible. The six results are stored independently in SQLite. Saving or removing an imported MVP result does not change them.

## Playoffs

Open **Playoffs** below **MVP Card Creation**. All 16 match slots start as TBD. Select teams and click **Publish** to post a matchup, or also select the winner and final score to post the result. Upper round 1 and lower rounds 1–2 normally use BO1. Upper round 2 and lower round 3 are BO3. Grand Finals is BO5.

In **Lower round 1**, Kat and Friends have a **twice-to-beat** advantage against Kneegrow. Record only games played. If Kat and Friends win Game 1, they advance 1–0. If Kneegrow win Game 1, publish **Kneegrow 1–0 · Game 2 required** to keep the series open. After Game 2, select Kat and Friends to advance at 1–1 or Kneegrow to advance at 2–0. The public bracket marks the advantage and highlights the winner even at 1–1.

Assign four teams to upper round 1 and the other two to **Team 2** in each lower round 1 game. Group standings never seed the bracket automatically. Each upper round 1 loser fills **Team 1** in the corresponding lower round 1 game. The upper round 2 loser drops to lower round 3. Winners advance automatically. The Champion slot follows the Grand Finals winner and returns to TBD if the result is reset.

Slots marked **From bracket** follow their earlier result. To remove a manual assignment, select **TBD** and publish. **Reset pick** discards unsaved changes. **Reset result** asks for confirmation, keeps that matchup and clears any later results whose teams change. The tournament bracket at `/tournament/#playoffs` refreshes every 15 seconds while visible.

## MVP Card Creation

### Manual entry

1. Open **MVP Card Creation**. **Manual entry** works without a match ID. Choose the roster player directly, or choose a team first to narrow the list. The roster provides the name, photo, role, team logo and colors.
2. Choose a hero. Enter kills, deaths, assists, GPM and XPM as whole numbers. Zero is valid. The preview updates with every change.
3. Select any of the six inventory slots or the neutral slot. Search by name or abbreviation, then select an icon or press Enter for the first result. The neutral slot lists neutral items first. Search covers both groups. Leave unused slots empty or choose **Clear slot**.
4. Under **Match details**, optionally select the opponent, enter both scores and add the duration in minutes and seconds (for example, 38:15). The scores are displayed from the MVP team’s perspective.
5. Review the preview and choose **Download PNG**. It saves the exact 1080 × 1350 canvas. **Reset card**, sign-out and reload clear the draft.

Names and search keys are bundled from [OpenDota dotaconstants](https://github.com/odota/dotaconstants) 10.10.0. The picker uses Steam thumbnails. The export uses the existing authenticated image route. Missing images fall back to names. If an entry is absent, enter its name and select **Use typed name**.

### Optional screenshot autofill

Choose, drop or paste a screenshot into **Manual entry**. Use the English Dota 2 post-game **Overview** with one player selected. Include the hero portraits, player name, inventory, K/D/A and the complete **vs your averages** panel. Keep the original proportions. The reader accepts PNG, JPEG or WebP up to 15 MB, 16 megapixels and 8192 pixels per edge.

A recognized layout replaces the local draft. Check the player, hero and five stats against **Check source screenshot**. If the name is ambiguous, choose the roster player. If text recognition fails, fill in the fields manually. The six inventory icons and neutral icon come from the screenshot. Select a slot to replace the icon, caption the original crop or restore it.

The screenshot stays in the browser. The bundled Tesseract.js worker and English model load from `assets/vendor/ocr/`. Only the worker response allows WebAssembly compilation. Keep the assets and server policy together.

Manual and screenshot cards are download-only. They cannot publish results or change standings. **Match ID** keeps its own independent draft for the import and publishing workflow below.

### Match ID

1. In **Roster account IDs**, optionally save each player's numeric Dota Friend ID, Steam64 ID, or numeric steamcommunity.com/profiles/ URL. Vanity URLs need a numeric ID instead.
2. Enter a completed Dota match ID and select **Fetch match**.
3. When at least three known players on each side identify different roster teams, the portal selects their fixture and sides automatically. Otherwise, select the fixture and the team that played Radiant; Dire is its opponent.
4. Review the API-reported winner, suggested MVP, heroes, final inventory, backpack, neutral item, and player statistics.
5. Select **Publish result** to save the imported game and MVP through `/api/results`. Publish group wins separately in **Tournament Management**.

Each existing round-robin fixture represents **one completed 5v5 game**. Multi-game BO2/BO3 aggregation is not included; this follows the current one-game fixture model.

A Dota match ID can be published against only one fixture. Replacing a fixture result requires the **Replace** checkbox. **Unpublish** returns a fixture to pending; the same ID can be imported again. Publishing, replacement and unpublishing are recorded in the database audit table.

Published results include winner and MVP panels, start time, duration, side scores, heroes, K/D/A, levels, GPM/XPM, net worth, last hits/denies, hero damage, tower damage, healing and final item slots. Wide scoreboards scroll inside their own region on phones.

## MVP definition

### Team-themed MVP card

After fetching a completed match, confirm the fixture and Radiant team, then review **MVP roster player / photo**. A saved Dota account ID automatically selects the corresponding roster identity. For hidden or unmapped accounts, explicitly choose the player from the selected participant's fixture team. Changing the participant, fixture or sides resets that choice. Conflicting account/team mappings require correction or an explicit valid roster choice.

Select **Generate MVP card** to preview a 1080 × 1350 image, then **Download PNG**. Generating or downloading a card does not publish the result. The card uses the DOTA MOTO heading and includes the roster photo and IGN, team logo and existing team palette, hero, K/D/A, GPM, XPM, final six inventory items and neutral item, opponent, score, duration, fixture, match ID and PHT match date. Identity selection changes presentation only; statistics and items always come from the selected imported participant.

Publishing saves the card snapshot with the result. **View MVP card** beside a published result reopens it after refreshing or signing in again. Older results without a saved identity/card continue to display their match results; import that game again and explicitly replace the result if a saved card is needed.

Roster photos and logos are read from `tournament/index.html` when the server starts. Hero and item images are fetched through an authenticated, allowlisted backend image route and cached for a day so PNG exports can include them safely. Missing photos fall back to initials; unavailable hero/item images retain their names. Missing statistics are shown as an em dash. These fallbacks are called out beside the preview.

The admin portal must be opened on the Node/Railway backend, where admin credentials are configured. These MVP changes use the existing database and require no new environment variables, external packages or additional service. Deploy the updated server and static files together. The live Railway service still needs `ADMIN_USERNAME` and `ADMIN_PASSWORD_HASH` configured for sign-in, following the setup instructions above; keep their values private.

### Scoring

The automatic award is labeled **FTAP calculated MVP**. It is not Valve's in-game MVP or a STRATZ award.

Candidates are the five players on the winning side. Each metric is normalized within that side using its minimum and maximum. Equal values receive 0.5. The weighted score uses:

| Metric | Weight |
| --- | --- |
| Kills + assists | 35% |
| Hero damage | 20% |
| Tower damage | 15% |
| Healing + 100 × observer/sentry wards placed | 15% |
| Gold per minute | 10% |
| Fewer deaths | 5% |

Unavailable metrics do not provide a relative advantage; missing public statistics are displayed as —. Equal final scores are resolved by player slot. This is an explicit tournament scoring heuristic, not a claim of role-neutral or official performance measurement.

The admin can select any of the ten participants instead. That award is labeled **Admin-selected MVP**. The match winner always comes from the imported data after side mapping; the browser cannot submit a fabricated winner or scoreboard.

## OpenDota availability

The backend calls the official [OpenDota API](https://docs.opendota.com/) for matches and hero/item constants. No API key is required to begin testing; the optional OPENDOTA_API_KEY belongs only in server secrets. Provider limits and data availability apply.

Basic completed-game data can be available before replay analysis finishes. Missing data is not filled with invented values. **Request detailed analysis** asks OpenDota to parse an available replay; fetch the same match again afterward. Processing may take several minutes. Unavailable or expired replays cannot be recovered by this app. Test recent custom-lobby IDs from the actual tournament setup before relying on imports.

Anonymous or hidden account IDs prevent automatic roster identification. The admin can still map Radiant and Dire manually when match statistics are available.

Published snapshots are stored locally; public visits never refetch each game from OpenDota. Match fetches are cached for one minute and hero/item constants for one day. Only signed-in admins can import matches or request parsing.

## Production hosting

**A Git push alone does not start the backend.** Static-only hosting such as GitHub Pages cannot run Node.js or persist the database.

Use a Node.js 24+ host or the included Dockerfile, with:

- NODE_ENV=production
- HOST=0.0.0.0
- PORT supplied by the host, or 3000
- PUBLIC_ORIGIN set to the backend's HTTPS origin, with TLS terminated by the hosting platform or reverse proxy
- ADMIN_USERNAME and ADMIN_PASSWORD_HASH from local setup, entered into the host's secret settings
- DATABASE_PATH on a **persistent volume**, such as /app/.data/ftap.sqlite
- Optional OPENDOTA_API_KEY in secret settings

Use one service instance with its SQLite volume. Ephemeral serverless filesystems and multiple independent database copies are unsuitable. The service serves the website, API and /admin/ together. Its health endpoint is /api/health.

The Docker image runs as the non-root node user. Git metadata, environment files and local databases are excluded. Mount a persistent volume at /app/.data and supply the production variables above.

To keep a separate static frontend, set matchApiBaseUrl in community.js to the backend's HTTPS origin. Public results permit cross-origin reads. Open `/admin/` directly on the backend for sign-in and updates. Never put passwords or API keys in community.js.

The server exposes an explicit list of public files. Environment files, server source, tooling, Git metadata and database paths are not served.

## Sessions and maintenance

Session tokens are random and stored as hashes in SQLite. Cookies are HttpOnly and SameSite=Strict, with Secure enabled for HTTPS. Writes require the correct origin and session CSRF token. Sign-in and import operations are rate-limited. Sessions expire after 12 hours; restarting the server revokes them.

Run npm run setup:admin again to rotate local credentials, then restart. On managed production hosting, update the secret settings and restart. Do not send the password or hash through chat or commit them.

Back up the persistent database with the host's snapshot feature, or stop the service cleanly before copying ftap.sqlite. Preserve the volume across deployments. The default local path is .data/ftap.sqlite.

## Verification

~~~powershell
npm test
~~~

Match tests cover authentication, CSRF/origin checks, session expiry, login throttling, invalid/incomplete matches, account mapping, auto-matching, MVP selection, duplicate IDs, explicit replacement, unpublishing, persistence, protected files, provider caching/failures and safe rendering.

The deterministic tests use a mocked provider. A live HTTP check also signed in, imported a recent public OpenDota game, published its winner/MVP/items, read the public result, unpublished it and signed out, using only an isolated temporary QA database. Interactive credential setup was verified in a separate temporary folder.

MVP card browser checks used headless Chrome against an isolated in-memory database and simulated match data, with real Steam hero/item images. They covered automatic/manual identity, participant changes, all six team themes, PNG downloads, saved-card reopening, unavailable images, missing statistics, long names and layouts from 320px to 1440px. Exported PNGs were inspected at 1080 × 1350. The connected browser could not attach; physical touch interaction remains unverified. Custom-lobby coverage and production deployment require the owner's hosting configuration and representative match IDs.
