# Finnri app

**Track money. Save money.** Finnri is an Indian money app: log what you spend and earn by voice, text, a bill scan or a tap, see where your salary leaks, get back what friends owe you, and save towards your goals. No bank login, no loans, no ads.

This repo is the Expo / React Native app (Android first, `com.finnri.app` on Google Play). The API is `finnri-api` and the website and dashboard are `finnri-web`. Agent and contributor rules are in [CLAUDE.md](CLAUDE.md).

## Get started

```bash
npm install
npm start
```

`npm start` runs Expo with `--clear`. Use `npm run android` for an Android device or emulator.

## Google login

Google OAuth does not work in Expo Go. Expo Go redirects with an `exp://...` URL, and Google rejects that redirect before the app can receive a token. Test Google login from a Finnri development build instead:

```bash
npx expo run:android
```

Set a mobile OAuth client ID before starting the development build:

```bash
EXPO_PUBLIC_GOOGLE_MOBILE_CLIENT_ID=your-mobile-client-id
```

`EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`, or the legacy `EXPO_PUBLIC_GOOGLE_CLIENT_ID` are also accepted. The backend must include the same client ID in `GOOGLE_CLIENT_IDS` so it can verify the returned ID token.

## Checks

```bash
npm test
npx tsc --noEmit
npm run lint
```

## Builds

EAS profiles are `development`, `preview` (Finnri Preview, `com.finnri.app.preview`, against staging) and `production`. Builds are started only when the owner asks. Each release needs its notes in `lib/whats-new/<version>.ts` (checked by `npm run release-notes:check`).

## Docs

- [CLAUDE.md](CLAUDE.md): product summary, brand tokens and repo rules.
- [docs/SHARED_TRANSACTION_COMPOSER.md](docs/SHARED_TRANSACTION_COMPOSER.md): the one transaction form every flow uses.
- [docs/KEYBOARD_REGRESSION_CHECKLIST.md](docs/KEYBOARD_REGRESSION_CHECKLIST.md): screens to check after an Expo or React Native upgrade.
- Product plans live in the shared `finnri/docs/` folder beside this repo (not in git), starting at `PRODUCT_BRIEF.md`.
