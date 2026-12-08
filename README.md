# Search and Rescue Mapper

A mapping tool for search and rescue operations, built with statistical behavior profiles and interactive Mapbox-powered maps.

## Tech Stack

- **Framework** -- [Next.js](https://nextjs.org/) (App Router, React 19)
- **Analytics** -- [Vercel Web Analytics](https://vercel.com/docs/analytics) (`@vercel/analytics/next`)
- **Styling** -- [Tailwind CSS 4](https://tailwindcss.com/)
- **State Management** -- [Zustand](https://zustand-demo.pmnd.rs/)
- **Maps** -- [Mapbox GL JS](https://docs.mapbox.com/mapbox-gl-js/)
- **Monitoring** -- [Sentry](https://sentry.io/) (via `@sentry/nextjs`)
- **Testing** -- [Vitest](https://vitest.dev/) (unit) + [Playwright](https://playwright.dev/) (e2e)
- **Linting / Formatting** -- [oxlint](https://oxc.rs/docs/guide/usage/linter) + [oxfmt](https://oxc.rs/)

## Prerequisites

- Node.js >= 22.12

## Getting Started

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure environment variables**

   Create a `.env.local` file in the project root with the following (optional) variables:

   ```dotenv
   SENTRY_DSN=<your-sentry-dsn>
   NEXT_PUBLIC_SENTRY_DSN=<your-sentry-dsn>
   ANTHROPIC_API_KEY=<your-anthropic-api-key>
   MAPBOX_ACCESS_TOKEN=<optional-server-side-mapbox-token>
   ```

   `SENTRY_DSN` enables server-side error reporting and `NEXT_PUBLIC_SENTRY_DSN` enables it in the browser (the server also falls back to it). If neither is set, Sentry is disabled and a warning is logged on startup.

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
| `npm run dev`       | Start the Next.js dev server on port 3000                                   |
| `npm run build`     | Build for production (outputs to `.next/`)                                  |
| `npm run preview`   | Build, then serve the production build locally                              |
| `npm start`         | Serve the production build from `.next/`                                    |
| `npm test`          | Run unit tests with Vitest                                                  |

## Data for LLMs and agents

The behavior statistics behind the range rings are served as plain Markdown so LLMs, agents and scripts can query them without running the map:

| Path | Returns |
| --- | --- |
| `/llms.txt` | Instructions for agents ([llms.txt](https://llmstxt.org/) convention) |
| `/data.md` | Every profile with distances, dispersion and sample size |
| `/data.md?profile=hiker&environment=temperate&terrain=mtn` | Closest matching profile (same fallback as the map), its percentiles, and a map link. `b=hiker,temperate,mtn` also works |

Agents find these via `robots.txt`, and via `<link rel="alternate" type="text/markdown">` and `<link rel="help">` in the page head. Rendering lives in `src/services/markdown/dataMarkdown.ts`; route handlers are `src/app/data.md/route.ts` and `src/app/llms.txt/route.ts`.

## Project Structure

```
├── e2e/                    # Playwright end-to-end tests
├── src/
│   ├── actions/            # Client-side actions (e.g. downloads)
│   ├── app/                # Next.js App Router: layout, page, route handlers
│   ├── components/         # React components (App, Navbar, Map, etc.)
│   ├── config/             # App configuration (env, Mapbox keys)
│   ├── data/               # Static data / datasets
│   ├── lib/                # Shared library utilities
│   ├── server/             # Server-only code (Server Actions, geocoding)
│   ├── services/           # Domain services (statistics, geometry)
│   ├── store/              # Zustand stores
│   └── utils/              # General-purpose utilities
├── tools/                  # Test setup and tooling scripts
├── next.config.ts          # Next.js config
├── postcss.config.mjs      # Tailwind CSS (PostCSS plugin)
├── vitest.config.ts        # Vitest unit test config
├── playwright.config.ts    # Playwright e2e test config
└── tsconfig.json           # TypeScript configuration
```

## Configuration Files

### `next.config.ts`

Default Next.js configuration. Tailwind CSS 4 is compiled through `@tailwindcss/postcss` (`postcss.config.mjs`), and Sentry is initialised in `src/instrumentation.ts` (server) and `src/instrumentation-client.ts` (browser).

### `vitest.config.ts`

- Environment: `jsdom`
- Excludes: `node_modules`, `dist`, `e2e`, `build`

### `playwright.config.ts`

- Test directory: `./e2e`
- Base URL: `http://localhost:3000`
- Runs `pnpm preview` as the web server before tests
- CI-specific settings for retries, workers, tracing, and video capture

### `tsconfig.json`

- Target: ES2022, JSX: `react-jsx`, Next.js TypeScript plugin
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
