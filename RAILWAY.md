# Set up tournament check-in on Railway

The public website stays on GitHub Pages. Railway runs the existing Node.js API and stores attendance in a persistent SQLite database. The deadline is December 22, 2026, at 11:59 PM Philippine time.

These instructions generate the live signatures on Railway. The signatures already generated on your computer are for the local database only. Since those codes have not been distributed, use the Railway-generated CSV for the live tournament.

## 1. Publish the implementation

The check-in changes must be committed and pushed before a GitHub-connected Railway service can deploy them. From the FTAP folder in PowerShell:

```powershell
git status
git add .
git commit -m "Add individual tournament attendance check-in"
git push origin main
```

`.data/`, `.env`, the private signature CSV and the database are ignored by Git. They are also excluded from the Docker image. Keep them out of the public deployment.

## 2. Connect the FTAP service

Open your existing Railway project and select the FTAP backend service. If the project only has unrelated services, add a service for FTAP instead of replacing another app.

In the FTAP service settings:

- Connect the GitHub repository `majorhash22/FTAP`.
- Set the source branch to `main`.
- Use the repository root as the root directory.
- Use the existing root `Dockerfile`; it supplies Node.js 24. Leave the custom build command empty.
- Run one replica for this SQLite-backed service.

Railway detects the Dockerfile and can deploy new commits automatically. See [Railway services](https://docs.railway.com/services).

## 3. Add persistent storage and a public domain

For a new FTAP deployment, attach a volume to the FTAP service with mount path:

```text
/app/.data
```

Create this volume in Railway's dashboard. Railway rejects Dockerfile `VOLUME` instructions during build validation, so the Dockerfile leaves storage mounting to Railway.

If your existing FTAP backend already has a database, preserve its volume and database path. The paths below assume the mount point above; do not replace an existing database to add check-in.

In the service's **Settings → Networking → Public Networking**, select **Generate Domain** and use target port `3000`. Copy the HTTPS URL, for example:

```text
https://your-ftap-service.up.railway.app
```

References: [persistent volumes](https://docs.railway.com/volumes), [public networking](https://docs.railway.com/networking/public-networking).

## 4. Configure variables and startup

Add these variables in the FTAP service's **Variables** tab:

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `PORT` | `3000` |
| `PUBLIC_ORIGIN` | Your actual Railway HTTPS origin, without a trailing path |
| `DATABASE_PATH` | `/app/.data/ftap.sqlite` |
| `RAILWAY_RUN_UID` | `0` |

`PUBLIC_ORIGIN` is the Railway backend address, not the GitHub Pages address. `RAILWAY_RUN_UID=0` is needed for writes to Railway's root-owned volume with the repository's current Dockerfile. See [Railway volume permissions](https://docs.railway.com/volumes#permissions).

In **Settings → Deploy**, set the custom start command to:

```sh
/bin/sh -c "npm run setup:checkin && exec node server/index.mjs"
```

Use this as the **start command**, not a build or pre-deploy command: the volume is available when the service starts. Setup creates codes for new roster entries and preserves existing signatures, confirmations and match results on later starts.

Set the healthcheck path to:

```text
/api/health
```

Check-in needs no admin password or OpenDota API key. Preserve any existing admin variables if you also use match administration.

Review Railway's staged changes and deploy. See [start-command behavior](https://docs.railway.com/deployments/start-command).

## 5. Verify the backend

Open these addresses using your real Railway domain:

```text
https://your-ftap-service.up.railway.app/api/health
https://your-ftap-service.up.railway.app/checkin/
```

The health endpoint should show `"ok": true`. `"adminConfigured": false` is fine for attendance check-in. The masterlist should show all 35 players grouped into six teams, with confirmation buttons and shared attendance connected. For an existing installation, any previous confirmations remain visible.

If deployment fails, inspect Railway's logs. An HTTPS-origin error means `PUBLIC_ORIGIN` is missing or wrong. A database permission error usually means the volume path or `RAILWAY_RUN_UID` needs correction.

## 6. Download the live signature masterlist

On your computer, open PowerShell in the FTAP folder. Install the CLI once and sign in:

```powershell
npm install -g @railway/cli
railway login
railway link
```

When linking, choose your FTAP project, production environment and FTAP service. Then download the live CSV:

```powershell
railway volume files download /checkin-signatures.csv .data/checkin-signatures-railway.csv
```

Choose the FTAP volume if prompted. The remote path is relative to the volume root: `/checkin-signatures.csv` corresponds to `/app/.data/checkin-signatures.csv` inside the container. The distinct local filename preserves the earlier local-only CSV and avoids confusing the two sets of codes.

Open `.data/checkin-signatures-railway.csv` locally. **Distribute codes from this Railway CSV only.** Send each player only their own code after they contact you. Never put the complete CSV in the public site, repository or team chat.

If your CLI does not recognize `volume files`, update it with `npm install -g @railway/cli`. References: [Railway CLI installation and login](https://docs.railway.com/cli), [volume downloads](https://docs.railway.com/cli/volume).

## 7. Connect GitHub Pages to the backend

In `community.js`, replace the empty `matchApiBaseUrl` with your real Railway URL:

```js
matchApiBaseUrl: 'https://your-ftap-service.up.railway.app/',
```

Commit and push the public setting:

```powershell
git add community.js
git commit -m "Connect the public site to the Railway backend"
git push origin main
```

After GitHub Pages finishes deploying, open your existing public site's `/checkin/` page. It should show **Shared attendance is up to date**. The same backend supplies match results and check-in status; no secret belongs in `community.js`.

## 8. Confirm the complete flow

Use your own player entry and your own Railway-generated signature when you are ready to make your real attendance commitment. A successful submission should show **Personally confirmed** with the PHT timestamp. Reload and open the masterlist on another device to verify the same status appears there.

Do not use another player's live signature just to test: a valid submission records their attendance. The confirmation code works once. The server closes submissions after December 22, 2026, at 11:59 PM PHT.

Keep the volume attached on future deployments. Use Railway volume backups for recovery. Check Railway's usage page after deployment to monitor the service's resource use.
