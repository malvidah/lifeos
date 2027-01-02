# Quest for iPhone

The page at www.questquestquest.app runs inside a native app that adds what a page can't do: reminders, widgets, Siri, Apple Health, real touch and Sign in with Apple. Changes to the page reach the app as soon as they're live. Only changes in this folder need a new version on the App Store.

Open `Quest.xcodeproj` in Xcode 16 or later. (It's made from `project.yml`; after changing that, run `xcodegen generate`.)

| | |
|---|---|
| `App/Page.swift` | the web view, signing in, messages to and from the page |
| `App/Engine.swift` | keeps widgets and notifications in step with the page |
| `App/Health.swift` `App/Touch.swift` `App/Siri.swift` | Apple Health, haptics, Siri and Shortcuts |
| `Shared/Model.swift` `Shared/Store.swift` | the small picture of today, and ticks waiting to be handed to the page |
| `Shared/Planner.swift` | decides what's worth a notification |
| `Widgets/` | Home Screen and Lock Screen widgets |
| `Tests/` `UITests/` | run by `.github/workflows/quest-ios.yml` on every push to the `quest-ios` branch |

**How it fits together.** The page sends `{t:'state'}` with today's habits, tasks and goals (`natState` in `public/quest/index.html`). The app saves that where widgets can read it, and plans the week's notifications from it. A tick made outside the page waits in `waiting.json` until the page has taken it (`questNative.take`), so nothing is lost if Quest is closed. It reaches other devices the next time Quest opens.

## Before the first release
1. **Supabase**: Authentication > Providers > Apple: turn on, Client ID `app.questquestquest.ios`. Authentication > URL Configuration: check that `daylab://auth/callback` is in the redirect list (Google sign-in comes back there).
2. **Supabase SQL**: run `supabase/migrations/20270102000001_premium_guard.sql`.
3. **Stripe**: the webhook should send `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid` and `invoice.payment_failed`. Vercel needs `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID_MONTHLY`, `STRIPE_PRICE_ID_YEARLY`.
4. **Xcode**: choose your team under Signing for both `Quest` and `QuestWidgets`. Run it on your iPhone.
5. **Apple key** (so deleting an account also ends its Sign in with Apple): developer.apple.com > Keys > new key with Sign in with Apple. Add `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`, `APPLE_BUNDLE_ID=app.questquestquest.ios` in Vercel.
6. **App Store Connect**: new app with that bundle ID, text and pictures from `store/`. In Xcode: Product > Archive > Distribute. Try it on TestFlight, then submit.

