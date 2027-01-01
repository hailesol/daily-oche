# The iPhone app

A small Swift app around the game in `public/`, which ships inside it. It adds the App Store purchase, vibration, sharing and a daily reminder, and passes `/api` calls to the live server.

No Mac is needed. GitHub Actions builds it (`.github/workflows/iphone.yml`):

- **Every push** that touches the app or the game builds it, runs it in a simulator and saves a picture and a log on the `iphone-check` branch.
- **Actions > iPhone app > Run workflow** signs it and sends it to TestFlight.

## Needed once, for TestFlight

| Where | What |
| --- | --- |
| developer.apple.com > Identifiers | App ID `com.hailesol.dailyoche` |
| App Store Connect > Apps | A new app with that ID |
| App Store Connect > In-App Purchases | Non-consumable `com.hailesol.dailyoche.pro`, £2.99 |
| App Store Connect > App Information | Server notifications (version 2): `https://daily-oche.olih343.workers.dev/api/apple` for production and sandbox, so refunds are noticed |
| App Store Connect > Users and Access > Integrations | A team API key with the Admin role (signing in the cloud needs Admin) |
| GitHub > Settings > Secrets and variables > Actions | `ASC_KEY` (the whole .p8 file), `ASC_KEY_ID`, `ASC_ISSUER_ID`, `APPLE_TEAM_ID` |

The key can change the whole App Store account. Keep it in GitHub's secrets and nowhere else.

Purchases are checked by the server against Apple's own certificate (`src/apple.js`). Nothing in the app or page can grant Pro.
