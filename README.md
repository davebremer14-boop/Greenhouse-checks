# Daily greenhouse checklist - Indian Ocean Hydroponics / Cocos

Phone web app version of the paper *Daily greenhouse checklist*.

**Status: prototype.** Data is saved in the phone's browser and the "Submit & sync" step is simulated. Syncing to Google Drive is the next step.

## What it does
- Header: date, time / shift, checked by, air temperature at crop height
- Trough readings T1-T6: pH, EC, water temperature, automatic "Read at" time, adjustment / amount, recheck pH, recheck EC, automatic "Rechecked at" time
- Out-of-range pH, EC and low tank levels are highlighted (targets set on the History tab)
- Nutrient and water tank levels, crop counts (with totals and "copy crops from last entry"), spraying (earliest harvest worked out from the WHP), cleaning, general comments
- Every part can be marked N/A, and Submit checks nothing is left blank
- History of past days and a preview of the Google Sheet rows each day will create

## Files
- `index.html` - the whole app
- `splash.png` - splash screen photo (upload it to the repo root)

## Publish on GitHub Pages
Repo Settings > Pages > Deploy from a branch > `main` / `(root)` > Save. After a minute the app is at
`https://davebremer14-boop.github.io/Greenhouse-checks/`

## Next steps
1. Google Sheet "Greenhouse daily" with an Apps Script web app that receives each day (tabs: Daily, Troughs, Tanks, Crops, Spraying, Notes) and saves a PDF to Drive under `Greenhouse checklists / year-month`, as in the EQ Checks app.
2. Offline support (service worker) and install to home screen.
3. Remove the prototype bar and sample data.
