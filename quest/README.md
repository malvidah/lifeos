# Quest

Quest is the page at `/`. The previous dashboard lives at `/classic` (branch `daylab-classic` has the full old version).

- `public/quest/index.html`: the whole app, one file, no framework. Edit it directly.
- `quest/bridge.js`: signing in, saving and photos, on top of Supabase. After editing, rebuild it:
  `npx esbuild@0.25 quest/bridge.js --bundle --minify --format=iife --target=safari16,chrome111 --define:process.env.NODE_ENV='"production"' --outfile=public/quest/bridge.js`
- `lib/questImport.js`: copies classic entries into Quest the first time someone opens it. It only reads classic tables.
- `app/api/quest/*`: settings, first import, food estimates, private photos.
- Data: table `quest_docs`, bucket `quest-photos` (private).

Not connected to Quest: Strava, Oura, Garmin, Apple Health, Google Calendar and Tasks, project notes, map and trips. They keep working in `/classic`.

## Email sign-in

Built, but hidden: it only shows at `/?email`. Supabase's own sender only reaches the project's team. To open it to everyone:

1. Set up a sender in Supabase (Authentication > Emails > SMTP settings), for example Resend with the domain daylab.me.
2. In the "Magic link or OTP" and "Confirm sign up" templates, include both `{{ .ConfirmationURL }}` and `{{ .Token }}` (the iPhone app needs the code).
3. Set `EMAIL_SIGN_IN = true` in `app/api/quest/config/route.js`.
