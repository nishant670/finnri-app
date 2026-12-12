# finnri-app — notes for coding agents

## What Finnri is

An Indian money app. People log expenses and income by voice, text, a bill scan or a tap (cash, card or any UPI app), AI drafts the entry, and nothing is saved until they confirm. **Tagline: "Track money. Save money."** (Hindi "Hisaab rakho. Paisa bachao."). Tracking is the means; the point is to see money in and out, **find the leaks** and **save towards goals**. Splits are framed as "get your money back". No bank login, no loans, no ads.

The full brief is `PRODUCT_BRIEF.md` in the shared `finnri/docs/` folder, which sits beside this repo and is deliberately not in git: `../docs/` from the main checkout, `../../docs/` from a worktree in `finnri/.worktrees/`. Its index is `docs/README.md` there. Paths below written as `../docs/` mean that folder.

## Brand

The ₹-F mark (R1), charcoal on a coral tile; Mukta wordmark `finnri`. Coral `#FF8865`, coral deep `#E8663F` (coral text on light), charcoal `#2D2D2D`, ink `#1A1A1A` (dark background), blush `#FDF5F7` (light background).

- Brand values: `constants/brand.ts`. Theme roles and the four moods (Finnri, Mint, Sky, Plum, each light and dark): `constants/theme.ts`. Use roles, not hex.
- In the app the mark is always the launcher's **charcoal tile with the coral F** (`APP_TILE`, `FinnriLogoMark`): icon, splash, Home header, widget. It never follows the mood; the splash *background* does (`plugins/withFinnriSplashThemes.js`). Coral tiles are for the web and social.
- Icons, splash and notification icon come from the brand pack in `../docs/brand/` (`app/` folder there). Don't redraw or recolour the mark.

## Rules (most are lint-enforced)

- **PRs go to `testing/receipts-and-statements`**, never `master`. Production moves only through one `testing → master` PR. Work in a worktree: `finnri/.worktrees/finnri-app-<topic>`.
- **Never start a build** (EAS, APK, AAB) unless the user asks. Changes that need a native build wait for one.
- **Dialogs:** `useAppDialog()` from `@/components/ui/AppDialogProvider`. `Alert.alert` is banned.
- **Pressables:** `PressableView` from `@/components/ui/PressableView` with `pressedStyle`. Never `style={({ pressed }) => …}`: NativeWind drops it on a device.
- **Style overrides:** never set a style key to `undefined` on an element with a `className` (`paddingRight: cond ? 4 : undefined`). NativeWind merges `style` over `className`, so the undefined erases the class value. Spread it in instead: `...(cond ? { paddingRight: 4 } : null)`.
- **Bottom buttons:** pad with `useBottomInset(n)` (`hooks/use-bottom-inset.ts`) so the Android nav bar never hides Save or Continue.
- **One transaction form:** every transaction-shaped form uses `components/transactions/TransactionFormModal.tsx` with the same fields. Hide only what can't apply; save everything you show. See `docs/SHARED_TRANSACTION_COMPOSER.md`.
- **Money:** `formatMoney` / `formatMoneyCompact` from `@/lib/money` (Indian grouping). **Motion:** tokens via `useMotion()`. **Haptics:** `@/lib/haptics`. All lint-enforced.
- Anything that opens inline must scroll into view (`RevealScrollView`).
- **Pricing rule:** only AI reads cost credits. Everything else is free, including every saving feature.
- **Claims:** never "Finnri saves you ₹X" in copy; say "Based on what you logged".
- Before a PR: `npm test`, `npx tsc --noEmit` and `npm run lint` pass.
- Start Expo with `npm start` (it runs `--clear`); the Metro cache leaks between worktrees otherwise.

## Variants and releases

- `com.finnri.app` is the Play app. `APP_VARIANT=preview` (the `preview` EAS profile) builds **Finnri Preview**, `com.finnri.app.preview`, against staging, beside it. The Expo slug stays `ez-money` on purpose.
- Release notes ("What's new") live in `lib/whats-new/<version>.ts`; `npm run release-notes:check` runs before every EAS build. It also stops a staging or Play build while the last Play build's notes are missing from the production API, and a daily workflow (`release-notes-published.yml`) fails on the default branch until they are published (`npm run release-notes:publish -- --env production`). Publish to production when a release is promoted; waiting for Play's approval is not needed.

## Where the plans live

In `../docs/`: `PRODUCT_BRIEF.md` (what to build next and why), `DEV_TASKS_CHECKLIST.md` (code tasks, a mandatory pre-flight gate, and the saving features B1–B7), plans for savings goals, money check, afford check and the card system, and `redesign/HANDOFF.md` (screen designs; `redesign/sketch-cards/` is the source of `lib/card-art/`). A doc that seems missing has usually moved to `docs/completed/` or `docs/archive/` under the same name.
