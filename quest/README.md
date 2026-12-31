# Quest

Quest lives at https://www.questquestquest.app (the page at `/`; daylab.me hands browsers over, see `HOME` in `app/api/quest/config/route.js`). The previous dashboard lives at `/classic` (branch `daylab-classic` has the full old version).

- `public/quest/index.html`: the whole app, one file, no framework. Edit it directly.
- `quest/bridge.js`: signing in, saving and photos, on top of Supabase. After editing, rebuild it:
  `npx esbuild@0.25 quest/bridge.js --bundle --minify --format=iife --target=safari16,chrome111 --define:process.env.NODE_ENV='"production"' --outfile=public/quest/bridge.js`
- `lib/questImport.js`: copies classic entries into Quest the first time someone opens it. It only reads classic tables.
- `app/api/quest/*`: settings, first import, food estimates, private photos.
- Data: table `quest_docs`, bucket `quest-photos` (private).

Calendar: the week list and year view read and write Google Calendar through `app/api/quest/calendar` (helpers in `lib/questCalendar.js`), using the Google link stored by classic. Events with guests are view-only. The calendars shown are saved in `quest_docs` as `meta/calendars`.

Not connected to Quest: Strava, Oura, Garmin, Apple Health, Google Tasks, project notes, map and trips. They keep working in `/classic`.

## Email sign-in

Supabase sends the emails through Resend (Authentication > Emails > SMTP settings). In the "Magic link" and "Confirm sign up"
templates the button points at `https://www.daylab.me/#token_hash={{ .TokenHash }}&type=email`, and `{{ .Token }}` is the code to type
(needed in the iPhone app). `EMAIL_SIGN_IN` in `app/api/quest/config/route.js` shows or hides the option.

## Offline
- `public/sw.js` keeps the page, its script and photos already seen, so Quest opens with no connection. A new page is only kept together with its matching `bridge.js?v=…`.
- `quest/store.js` (IndexedDB) holds the last copy of every document and photos waiting to upload. Unsent changes are in localStorage as `quest-out:<user>:<kind>/<id>` with the version they were based on (`b`, `r`).
- `quest/bridge.js` saves only against the version a change was based on (`updated_at`). If that moved on, `quest/merge.js` merges: list items by id, habit days added and removed, counts added up, journal lines never lost; an edit beats a delete; otherwise the later edit wins.
- Google Calendar can be viewed offline once seen, not changed. Food estimates need a connection.
