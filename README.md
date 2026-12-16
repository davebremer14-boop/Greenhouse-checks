# Daily greenhouse checklist - Indian Ocean Hydroponics / Cocos

Phone web app version of the paper *Daily greenhouse checklist*. Each submitted day is saved to a Google Sheet and a PDF of the day is filed in Google Drive. It works without signal: days wait on the phone and sync when it is back online.

App link (after GitHub Pages is on): `https://davebremer14-boop.github.io/Greenhouse-checks/`

## What it does
- Header: date, time / shift, checked by, air temperature at crop height
- Trough readings T1-T6: pH, EC, water temperature, automatic "Read at" time, adjustment / amount, recheck pH, recheck EC, automatic "Rechecked at" time
- Out-of-range pH, EC and low tank levels are highlighted (targets set on the History tab)
- Tank levels, crop counts (totals, "copy crops from last entry"), spraying (earliest harvest from the WHP), cleaning, general comments
- Every part can be marked N/A; Submit checks nothing is left blank
- History of past days; a corrected day can be re-synced and replaces its rows and PDF

## Files
- `index.html` - the app
- `config.js` - the Google script link and token (fill in, see below)
- `sw.js`, `manifest.webmanifest`, `icon.svg` - offline use and "add to home screen"
- `splash.png` - splash screen photo (upload it to the repo root)
- `apps-script/Code.gs`, `apps-script/appsscript.json` - goes into the Google Sheet

While `SCRIPT_URL` in `config.js` is blank, the app runs as a prototype with sample data and pretend syncing.

## 1. Turn on GitHub Pages
Repo Settings > Pages > Deploy from a branch > `main` / `(root)` > Save.

## 2. Set up the Google Sheet
Do this signed in to the Google account whose Drive should hold the Sheet and PDFs.
1. Create a Google Sheet named **Greenhouse daily**.
2. Extensions > Apps Script.
3. Project Settings (gear) > tick **Show "appsscript.json" manifest file in editor**.
4. Back in Editor: replace `appsscript.json` with `apps-script/appsscript.json` and `Code.gs` with `apps-script/Code.gs`. Save.
5. In `Code.gs` change `TOKEN = 'change-me'` to your own secret word.
6. Choose the function **authorize** in the toolbar > **Run** > approve the permissions (Google warns the app is unverified: Advanced > Go to project). This creates the folder **Greenhouse checklists** in My Drive.
7. Deploy > New deployment > type **Web app** > Execute as **Me** > Who has access **Anyone** > Deploy. Copy the Web app URL (ends `/exec`).

## 3. Connect the app
Edit `config.js` in this repo: paste the URL into `SCRIPT_URL` and the same secret word into `TOKEN`. Commit. Open the app link on a phone (reload once) and add it to the home screen.

The tabs **Daily, Troughs, Tanks, Crops, Spraying, Notes** are created on the first sync. PDFs are filed in `Greenhouse checklists / yyyy-mm / IOH_Daily_<date>_<name>.pdf`.

## Changing things later
- Edited `Code.gs`: Deploy > Manage deployments > pencil > Version **New version** > Deploy (the link stays the same).
- Edited any app file: bump `CACHE` in `sw.js` (`gh-v2`, `gh-v3` ...) so phones pick up the change.

## Notes
- Data stays on each phone until it syncs. A day is one record: re-syncing it replaces its rows and PDF (the old PDF goes to the Drive bin for 30 days).
- The repo is public, so the token in `config.js` can be read by anyone who finds it. Someone with it could post fake days to the Sheet. It cannot read or delete anything.
- The Sheet script asks for access to the whole Drive of that account (needed to file PDFs), so a dedicated Google account is a good idea.
