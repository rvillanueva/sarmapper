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

   Create a `.env.local` file in the project root with the following (optional) variables:

   ```dotenv
   VITE_SENTRY_DSN=<your-sentry-dsn>
   ANTHROPIC_API_KEY=<your-anthropic-api-key>
   MAPBOX_ACCESS_TOKEN=<optional-server-side-mapbox-token>
   ```

   If `VITE_SENTRY_DSN` is not set, Sentry will be disabled and a warning will be logged on startup.

   `ANTHROPIC_API_KEY` is read on the server only. The new-search dialog sends the planner's free-text incident description to Claude (Sonnet), which extracts the subject profile, last known point and direction of travel. Without it the dialog reports that parsing is not configured, and planners can skip it and place markers by hand.

   To find named places, Claude searches from the server in both the Mapbox Search Box API and OpenStreetMap [Nominatim](https://nominatim.org/). Mapbox uses `MAPBOX_ACCESS_TOKEN` if set, otherwise the app's public token. The public Nominatim instance allows one request per second and may reject requests from shared cloud IPs; to use a Nominatim-compatible provider instead (e.g. `https://us1.locationiq.com/v1`), set `NOMINATIM_URL` and `NOMINATIM_API_KEY`. If one source fails, the other is still used.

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

## Data for LLMs and agents

The behavior statistics behind the range rings are served as plain Markdown so LLMs, agents and scripts can query them without running the map:

| Path | Returns |
| --- | --- |
| `/llms.txt` | Instructions for agents ([llms.txt](https://llmstxt.org/) convention) |
| `/data.md` | Every profile with distances, dispersion and sample size |
| `/data.md?profile=hiker&environment=temperate&terrain=mtn` | Closest matching profile (same fallback as the map), its percentiles, and a map link. `b=hiker,temperate,mtn` also works |

Agents find these via `robots.txt`, and via `<link rel="alternate" type="text/markdown">` and `<link rel="help">` in the page head. Rendering lives in `src/services/markdown/dataMarkdown.ts`; routes are `src/routes/data[.]md.ts` and `src/routes/llms[.]txt.ts`.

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
