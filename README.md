# calTrack

A personal health and fitness tracking app built with Next.js. Track your meals, monitor your weight, and plan your workouts — all in a clean dark-themed interface with zero account setup required.

## Features

- **Dashboard** — See today's macro progress at a glance with circular progress rings, current weight, and scheduled workouts
- **Food Log** — Log meals by type (breakfast, lunch, dinner, snack) with full macro tracking (calories, protein, carbs, fat) and date navigation
- **Weight Tracker** — Record daily weigh-ins with a visual progress chart and stats (current, change, total change)
- **Workout Planner** — Create workout routines with exercises, sets, reps, and weights. Includes a barbell plate calculator that shows you exactly how to load the bar

## Tech Stack

- [Next.js](https://nextjs.org) 16 with App Router
- [React](https://react.dev) 19
- [TypeScript](https://www.typescriptlang.org) 5
- [Tailwind CSS](https://tailwindcss.com) 4
- [Recharts](https://recharts.org) for data visualization
- [Lucide](https://lucide.dev) for icons
- localStorage for data persistence (no backend needed)

## Getting Started

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Deploy to Vercel (Web)

Deploy to [Vercel](https://vercel.com) with one click — no environment variables or backend configuration needed.

1. Push your repo to GitHub
2. Import it on [vercel.com/new](https://vercel.com/new)
3. Click **Deploy** — that's it

Vercel auto-detects Next.js and handles everything. The USDA food database is served as a static JSON file from Vercel's CDN (gzip/brotli compressed, ~5-8 MB over the wire). All user data lives in the browser's localStorage and IndexedDB — there is no backend, no database server, and no environment variables to configure.

### Regenerating the USDA food database

The pre-built `public/data/usda-foods.json` is committed to the repo. To regenerate it with the latest USDA data:

```bash
npm run download-usda
```

This downloads ~2 GB of CSV data from USDA FoodData Central and compiles it into a single compact JSON file. The GitHub Actions workflow (`.github/workflows/download-usda.yml`) can also do this automatically.

## Build for iOS (with SQLite)

The iOS app uses a bundled SQLite database with FTS5 full-text search instead of the web's JSON/IndexedDB approach. This gives ~1-5ms search response times with no network calls.

### Prerequisites

- Xcode (with CocoaPods)
- Node.js 18+

### Steps

```bash
# 1. Install dependencies (includes better-sqlite3 for the build script)
npm install

# 2. Generate the SQLite database (downloads ~2GB of USDA CSVs)
npm run build-usda-sqlite

# 3. Build for iOS with the bundled database
npm run ios:prebuild

# 4. Open in Xcode
npm run ios:open

# Or run directly on a simulator
npm run ios:run
```

### How it works on iOS

1. `build-usda-sqlite` generates `public/assets/databases/usda-foods.db` with an FTS5 index
2. `ios:prebuild` builds a static export and syncs it into the Capacitor iOS project
3. On first launch, the database is copied from app assets to device storage (~1s one-time)
4. Searches use FTS5 `MATCH` queries — ~1-5ms response time vs the web's O(n) cursor scan
5. No network calls, no sync delay — the database is bundled with the app

## Architecture: Web vs iOS

| | **Web (Vercel)** | **iOS (Capacitor)** |
|---|---|---|
| **Food database** | Static JSON → IndexedDB | Bundled SQLite with FTS5 |
| **Search** | IndexedDB cursor scan (~200-500ms) | FTS5 MATCH query (~1-5ms) |
| **Initial load** | Downloads JSON from CDN (~5-8 MB) | Database bundled in app binary |
| **User data** | localStorage | localStorage |
| **Build command** | `npm run build` | `npm run ios:prebuild` |
| **Database build** | `npm run download-usda` | `npm run build-usda-sqlite` |

The app automatically detects the platform at runtime and uses the right search backend (`src/lib/usdaSearch.ts`).

## All Scripts

| Script | Description |
|--------|-------------|
| `npm run dev` | Start Next.js dev server |
| `npm run build` | Production build (for Vercel) |
| `npm run start` | Start production server locally |
| `npm run lint` | Run ESLint |
| `npm run test:e2e` | Run Playwright E2E tests |
| `npm run download-usda` | Download USDA data → static JSON (web) |
| `npm run build-usda-sqlite` | Download USDA data → SQLite with FTS5 (iOS) |
| `npm run ios:prebuild` | Build static export + sync to iOS with bundled DB |
| `npm run ios:build` | Build + sync to iOS (without SQLite check) |
| `npm run ios:open` | Open iOS project in Xcode |
| `npm run ios:run` | Run on iOS simulator |
