# Pocket Trips

A simple trip planner: **destinations** and **things to do**, each with a location, activity types, notes,
any number of links and photos, a status (Dreaming, Planning, Booked, Been there) and a favourite star.
Search everything, or filter by activity type, country, status and favourites.

It's a web app that installs like a regular app:

- **iPhone:** open the address in Safari, tap Share, then *Add to Home Screen*. Always open it from that icon.
- **Windows:** open the address in Microsoft Edge, then ⋯ → Apps → *Install this site as an app*.

Everything is kept on the device (IndexedDB). Nothing is stored on this website.

## Sync

Settings → Sync → *Set up sync*: sign in at google.com/device with the shared Google account. Every device
signed in to the same account sees the same trips. The app uses only a **Pocket Trips** folder in that Drive
(scope `drive.file`: it can't see any other files).

- Each device writes `trips.<device id>.json` with all its entries and reads the others' files. An entry changed
  on two devices at once keeps both versions; the entry page asks which to keep.
- Each photo is `photo.<id>.jpg` (shrunk to 1600 px), uploaded once and fetched by the other devices.

The Google app ID ("TVs and Limited Input devices" OAuth client in its own Google Cloud project, scope
`drive.file`, published to production) goes in `config.js`. Without it, Settings asks for one.

## Keeping it to the family

- `config.js` → `passcode`: each device asks for the family passcode once (`node tools/passcode.js "the passcode"`).
- `config.js` → `allowedAccounts`: sync refuses any other Google account (stored as hashes: `node tools/account.js "name@gmail.com"`).
- The page asks search engines not to list it (`robots.txt`, `noindex`).

## Backup

Settings → *Save a backup* makes a zip: `trips.json`, a readable `trips.txt`, and every photo.
*Restore from a backup* adds what's missing and never deletes.

## Files

    index.html, styles.css     the page
    js/db.js                   on-device storage
    js/model.js                entries, merging two devices' copies, search, photo shrinking
    js/sync.js                 Google sign-in and Drive sync
    js/zip.js                  backup zips
    js/app.js                  the screens
    sw.js                      works offline
    tests/e2e.js               two devices against a fake Google Drive, plus backup and restore:
                               serve this folder (npx http-server -p 8123) then node tests/e2e.js http://127.0.0.1:8123/
    tests/gate.js              the passcode screen and the family-account lock
