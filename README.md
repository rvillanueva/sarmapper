# Search and Rescue Mapper

A mapping tool for search and rescue operations, built with statistical behavior profiles and interactive Mapbox-powered maps.

## Tech Stack

- **Framework** -- [TanStack Start](https://tanstack.com/start) (React 19, file-based routing)
- **Build** -- [Vite 7](https://vite.dev/) with [Nitro](https://nitro.build/) server
- **Styling** -- [Tailwind CSS 4](https://tailwindcss.com/)
- **State Management** -- [Zustand](https://zustand-demo.pmnd.rs/)
- **Maps** -- [Mapbox GL JS](https://docs.mapbox.com/mapbox-gl-js/)
- **Monitoring** -- [Sentry](https://sentry.io/) (via `@sentry/tanstackstart-react`)
- **Testing** -- [Vitest](https://vitest.dev/) (unit) + [Playwright](https://playwright.dev/) (e2e)
- **Linting / Formatting** -- [oxlint](https://oxc.rs/docs/guide/usage/linter) + [oxfmt](https://oxc.rs/)

## Prerequisites

- Node.js >= 20

## Getting Started

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure environment variables**

   Create a `.env.local` file in the project root with the following (optional) variable:

   ```dotenv
   VITE_SENTRY_DSN=<your-sentry-dsn>
   ```

   If `VITE_SENTRY_DSN` is not set, Sentry will be disabled and a warning will be logged on startup.

3. **Start the dev server**

   ```bash
   npm run dev
   ```

   Opens at [http://localhost:3000](http://localhost:3000). The page hot-reloads on file changes.

## Scripts

| Command             | Description                                                                 |
| ------------------- | --------------------------------------------------------------------------- |
| `npm run dev`       | Start the Vite dev server on port 3000 (with Sentry instrumentation)        |
| `npm run build`     | Build for production (outputs to `.output/`)                                |
| `npm run preview`   | Preview the production build locally                                        |
| `npm start`         | Run the production server from `.output/server/index.mjs`                   |
| `npm test`          | Run unit tests with Vitest                                                  |

## Project Structure

```
├── e2e/                    # Playwright end-to-end tests
├── src/
│   ├── actions/            # Server actions (e.g. downloads)
│   ├── components/         # React components (App, Navbar, Map, etc.)
│   ├── config/             # App configuration (env, Mapbox keys)
│   ├── data/               # Static data / datasets
│   ├── lib/                # Shared library utilities
│   ├── routes/             # TanStack file-based routes
│   ├── services/           # Domain services (statistics, geometry)
│   ├── store/              # Zustand stores
│   └── utils/              # General-purpose utilities
├── tools/                  # Test setup and tooling scripts
├── vite.config.ts          # Vite + TanStack Start + Tailwind config
├── vitest.config.ts        # Vitest unit test config
├── playwright.config.ts    # Playwright e2e test config
└── tsconfig.json           # TypeScript configuration
```

## Movement Simulation

`src/services/simulation/` contains a Monte Carlo engine. It simulates lost-subject movement over real terrain and turns the results into ranked search hotspots. To use it in the app, open the dice button under the layer switcher and choose **Run simulation**.

**How it works**

1. **Terrain** (`MapboxTerrainProvider`, `TerrainGrid`) builds a metric grid around the IPP. Elevation comes from Mapbox Terrain-RGB tiles. Trails, roads, streams and water come from Mapbox Streets v8 vector tiles. Each cell is classified as open, trail, road, stream or water, and the engine computes distance fields so agents can sense nearby trails, roads and drainages. Tiles are cached per session. If tiles fail to load, the run continues on flat or featureless terrain with a warning.
2. **Agents** (`engine.ts`) each draw three things from the selected LPB profile: a target straight-line distance from the distance quantiles, an intended heading from the dispersion quantiles, and a movement strategy (route, random, direction, view-enhancing, downhill or drainage). Agents then take cell-sized steps. Each step samples a heading weighted by:
   - persistence and intent,
   - slope effort (Tobler's hiking function) and up/downhill preference,
   - trail, road and stream attraction.

   Open water and slopes steeper than the profile's limit are barriers. An agent stops when it reaches its target distance, runs out of time (if hours missing is set), gets boxed in, or wanders too long.
3. **Hotspots** (`hotspots.ts`) smooth the final-location density and segment it into basins with a watershed. Each basin reports its probability of area (POA) and its area. The map shades the 25/50/75/95% containment regions, and can also show travel corridors and sample tracks.

On featureless terrain the simulated distances reproduce the LPB quantiles; this is covered by a unit test. Terrain then moves that probability onto the real ground. The per-profile strategy mixes and weights in `strategies.ts` are heuristic defaults based on Koester's lost-person strategies. They are not fitted to data and should be tuned against local incidents.

The simulation runs in a Web Worker (`simulation.worker.ts`), so the map stays responsive. 5,000 agents take a few seconds.

## Configuration Files

### `vite.config.ts`

Vite is configured with the following plugins:

- `@tanstack/react-start` -- SSR-capable file-based routing
- `@tanstack/devtools-vite` -- TanStack DevTools
- `@tanstack/nitro-v2-vite-plugin` -- Nitro server integration
- `@vitejs/plugin-react` -- React Fast Refresh
- `@tailwindcss/vite` -- Tailwind CSS compilation
- `vite-tsconfig-paths` -- Resolve TypeScript path aliases (`@/*` -> `./src/*`)

### `vitest.config.ts`

- Environment: `jsdom`
- Excludes: `node_modules`, `dist`, `e2e`, `build`

### `playwright.config.ts`

- Test directory: `./e2e`
- Base URL: `http://localhost:3000`
- Runs `yarn preview` as the web server before tests
- CI-specific settings for retries, workers, tracing, and video capture

### `tsconfig.json`

- Target: ES2022, JSX: `react-jsx`
- Module resolution: `bundler`
- Strict mode enabled
- Path alias: `@/*` maps to `./src/*`

## Testing

### Unit Tests

```bash
npm test
```

Runs all unit tests via Vitest with jsdom environment.

### End-to-End Tests

```bash
npx playwright test
```

Runs Playwright tests from the `e2e/` directory against a local preview server.
