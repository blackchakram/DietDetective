# DietDetective

Local-first Android PoC: correlate multimodal meal ingredient logs (Gemini) with overnight wearable biometrics (Galaxy Watch → Samsung Health → Health Connect).

**Product stance:** elimination-diet co-pilot / hypothesis generator. Never diagnoses allergies or medical conditions.

Repo: https://github.com/blackchakram/DietDetective

## Stack

- Expo (Dev Client) + Expo Router + TypeScript
- `expo-camera` / `expo-image-picker` + `@google/genai` (Gemini Flash)
- `react-native-health-connect`
- `expo-sqlite` (on-device source of truth)

## UI preview in the browser (no phone required)

Web runs in **demo mode** automatically: sample meals, HRV nights, and insights are seeded; Gemini uses mock parses; Health Connect is stubbed.

```bash
npm run web
# → http://localhost:8081
```

In Cursor: **Ctrl+Shift+P** → **Simple Browser: Show** → paste `http://localhost:8081`. Edit screens under `app/` and `components/`, then refresh the browser tab.

Force demo on a device build with `EXPO_PUBLIC_DEMO_MODE=1` in `.env`.

## Setup

1. **Node** ≥ 20.19 recommended (Expo SDK 57).
2. Copy env file and add a [Google AI Studio](https://aistudio.google.com/) key:

```bash
cp .env.example .env
```

3. Install deps (already done if you cloned a built tree):

```bash
npm install
```

4. Build a **custom Dev Client** (required for Health Connect — Expo Go is not enough):

```bash
npx expo prebuild --platform android
npx expo run:android
# or: eas build --profile development --platform android
```

5. Start Metro:

```bash
npx expo start --dev-client
```

## Samsung / Galaxy Watch pairing

1. Pair Galaxy Watch 5 with the phone; open **Samsung Health**.
2. Install **Health Connect** (built into Android 14+).
3. In Samsung Health → settings → Health Connect → allow writing sleep, heart rate, HRV (if available), skin temperature.
4. In DietDetective → **Health** tab → request permissions → **Sync last 14 nights**.

**PoC risk:** Some Samsung builds do not write true RMSSD HRV into Health Connect. The sync layer falls back to an overnight HR variability proxy and flags it in warnings.

## App phases

| Days | Behavior |
|------|----------|
| 1–7 | Calibration — baseline only, no ingredient alerts |
| 8–14 | Soft insights (“Early signal…”) with tightened gates |
| 14+ | Active correlations; re-scored on 14/30/60/90-day windows; offer elimination tests |

Each “Find correlations” run rebuilds findings from scratch: longer lookbacks can raise confidence, surface slower patterns, or drop short-lived false alarms that don’t hold over 30+ days.

## Project layout

- `app/` — Expo Router screens (onboarding, capture, meals, health, correlations, experiments)
- `src/lib/gemini/` — meal photo → structured ingredient JSON (not used for correlation math)
- `src/lib/healthConnect/` — permissions + nightly sync (HRV, RHR, sleep stages, SpO₂, respiratory rate, skin temp, steps/exercise confounders)
- `src/lib/db/` — SQLite schema + queries
- `src/lib/correlation/` — deterministic multi-metric hit-rate engine + co-occurrence (local; not Gemini)
- `src/lib/experiments/` — elimination / reintroduction loop
- `src/lib/copy/` — legal insight templates

## Privacy

- Meals, photos, biometrics, and correlations stay on-device in SQLite.
- Gemini is the only required network call (API key in `.env`; rotate if the JS bundle is shared).
- Optional later: Supabase Edge Function as a key proxy only (no user-data warehouse).
