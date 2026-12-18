# SARMapper

SARMapper (Search and Rescue Mapper) is a mapping tool for search and rescue operations, built with statistical behavior profiles and interactive Mapbox-powered maps.

## Tech Stack

- **Framework** -- [Next.js](https://nextjs.org/) (App Router, React 19)
- **Analytics** -- [Vercel Web Analytics](https://vercel.com/docs/analytics) (`@vercel/analytics/next`)
- **Styling** -- [Tailwind CSS 4](https://tailwindcss.com/)
- **State Management** -- [Zustand](https://zustand-demo.pmnd.rs/)
- **Maps** -- [Mapbox GL JS](https://docs.mapbox.com/mapbox-gl-js/)
- **Monitoring** -- [Better Stack](https://betterstack.com/errors) error tracking, through the Sentry SDK (`@sentry/nextjs`)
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
   SENTRY_DSN=<your-better-stack-dsn>
   NEXT_PUBLIC_SENTRY_DSN=<your-better-stack-dsn>
   AI_GATEWAY_API_KEY=<your-vercel-ai-gateway-key>
   MAPBOX_ACCESS_TOKEN=<optional-server-side-mapbox-token>
   ```

   Errors and traces go to [Better Stack](https://betterstack.com/docs/errors/collecting-errors/sentry-sdk/), which accepts the Sentry SDK. Create an application under **Errors → Applications** and copy its DSN (`https://<token>@<ingesting-host>/<application-id>`) from the **Ingest** tab. `SENTRY_DSN` enables server-side error reporting and `NEXT_PUBLIC_SENTRY_DSN` enables it in the browser (the server also falls back to it). If neither is set, error reporting is off and a warning is logged on startup.

   The assistant reaches Claude through the [Vercel AI Gateway](https://vercel.com/docs/ai-gateway) (its Anthropic-compatible Messages API). On a Vercel deployment it authenticates with the project's OIDC token, so no key is needed: enable AI Gateway for the team and add credits or a budget. Locally, set `AI_GATEWAY_API_KEY`, or run `vercel link` and `vercel env pull .env.local` to get a `VERCEL_OIDC_TOKEN`. Without gateway credentials, an `ANTHROPIC_API_KEY` calls Anthropic directly instead. Through the gateway, requests are pinned to Anthropic as the provider.

   These credentials are read on the server only. They power the assistant, a chat agent on Claude Sonnet that operates the map: it adds markers, designates the last known point (IPP / LKP), sets the direction of travel and behavior profile, moves and restyles the map, and configures and runs the movement simulation. A new search opens with a "Who's missing?" dialog over the map: the planner's free-text incident description (typed, or picked from the example incidents) becomes the assistant's first message, and the assistant sets up the map from it. The same credentials name each search from its first message. Without credentials the chat reports that the assistant is not configured, and planners can still set up the map by hand (right-click or long-press the map, or use the map objects panel to add markers and designate the IPP and direction of travel).

   The assistant is public, so the chat API limits what one visitor can spend: 20 typed messages of up to 4,000 characters per conversation, 12 model requests per message, a cap on the size of the conversation, 8,000 output tokens per request, and a per-IP rate limit (40 requests a minute, 150 an hour, 400 a day, counted per server instance). Once a conversation passes about 30k input tokens, the API clears the oldest tool results before the model reads them. Each request logs a `chat_usage` line with its backend and token counts. `CHAT_MODEL` (default `anthropic/claude-sonnet-5.5` through the gateway, `claude-sonnet-5-5` direct) and `CHAT_EFFORT` (`low` to `max`, default `medium`) trade answer quality for cost; for a hard cap on spend, set a budget in AI Gateway (or a spend limit on the Anthropic workspace, for a direct key).

   To find named places, the assistant searches from the server in both the Mapbox Search Box API and OpenStreetMap [Nominatim](https://nominatim.org/). Mapbox uses `MAPBOX_ACCESS_TOKEN` if set, otherwise the app's public token. The public Nominatim instance allows one request per second and may reject requests from shared cloud IPs; to use a Nominatim-compatible provider instead (e.g. `https://us1.locationiq.com/v1`), set `NOMINATIM_URL` and `NOMINATIM_API_KEY`. If one source fails, the other is still used.

   Each search also tracks when the subject was last seen (the clock button on the map, or the assistant's `set_time_last_seen` tool), in local time at the last known point. The panel shows the time missing and hourly historical weather at the LKP since then from [Open-Meteo](https://open-meteo.com/): temperature range, coldest feels-like temperature, precipitation and snow, wind and gusts, and hours of darkness, by day. Setting the time also sets the simulation's hours missing. Weather is requested from the browser and cached in it for an hour per 2 km (reports of settled past days are kept; no key; Open-Meteo's free tier is limited per IP and for non-commercial use), from the forecast API for the last 85 days and the historical archive before that. The time last seen and the LKP's time zone are saved with the search.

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
| `npm run benchmark` | Calibration backtest and incident benchmark (minutes)                       |
| `npm run benchmark:snapshot` | Store a terrain generation for the calibration backtest (network)  |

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

## Incident Database

`src/data/incidents.json` is a seed database of publicly documented SAR
missions. Each record carries a **last known point** (`lkp`) and the location
where the subject was **found**, shown on the map as a hollow ring joined to a
filled dot. They have their own page at `/incidents` (the database icon in the
navbar): a list beside a map, where selecting an incident shows its details,
sources and location-uncertainty radii. Each is tagged with its behavior
category, terrain and estimated time missing (derived from the missing and
found dates). Each incident links back to the
planning map with its last known point as the planning point, to compare the
outcome against the statistical behavior model. `/incidents?id=<id>` links
straight to one incident.

Coordinates are inferred from public reports rather than taken from official
SAR records, so every point records how it was derived:

| `precision`                  | Meaning                                                           |
| ---------------------------- | ----------------------------------------------------------------- |
| `published_coordinates`      | Coordinates stated in a cited source                              |
| `named_feature`              | A cited source names a place, located with a gazetteer            |
| `estimated_from_description` | Placed from a narrative description (e.g. "a mile north-east of") |

`uncertaintyM` is the estimated radius of error in metres and `derivation`
explains where the coordinates came from. The schema and validation rules live
in `src/services/incidents/Incident.ts`; `pnpm test` validates every record.

## Movement Simulation (experimental)

> **Experimental.** The distance and direction inputs come from the LPB statistics, but the movement strategies, their mix for each profile, and the terrain weights are estimates. They haven't been validated against historical incidents. Treat simulation output as a planning aid alongside the statistical rings, not a replacement for them.

`src/services/simulation/` contains a Monte Carlo engine. It simulates lost-subject movement over real terrain and turns the results into ranked search hotspots. To use it in the app, open the dice button under the layer switcher and choose **Run simulation**.

**How it works**

1. **Terrain** (`MapboxTerrainProvider`, `TerrainGrid`) builds a metric grid around the IPP. Elevation comes from Mapbox Terrain-RGB tiles. Trails, roads, streams and water come from Mapbox Streets v8 vector tiles, always fetched at zoom 14 because lower zooms omit footpaths (z13 tiles keep roads and tracks only). For large searches, the street tiles cover a central area around the IPP (up to 324 tiles, about ±17 km), with a warning. The same trail and road lines also become a graph (`TrailNetwork.ts`): vertices within 3 m merge, trail ends within 12 m of another trail join it, nodes with three or more edges are junctions, and nodes on a local summit are high points. The graph is split into segments of at most 1.5 km between junctions and trail ends. Lakes and water polygons are barriers. Rivers and streams mapped as lines are passable drainages. Each cell is classified as open, trail, road, stream or water, and the engine computes distance fields so agents can sense nearby trails, roads and drainages. Tiles are cached per session. If tiles fail to load, the run continues on flat or featureless terrain with a warning.
2. **Agents** (`engine.ts`) each draw three things from the selected LPB profile: a target straight-line distance from the distance quantiles, an intended heading from the dispersion quantiles, and a movement strategy (route, random, direction, view-enhancing, downhill or drainage). Agents then take cell-sized steps. Each step samples a heading weighted by:
   - persistence and intent,
   - slope effort (Tobler's hiking function) and up/downhill preference,
   - trail, road and stream attraction.

   Open water is a barrier. Ground steeper than the profile's limit is strongly avoided; an agent that steps onto it anyway may fall (`fallChance`), and then slides to the foot of the steep ground. An agent stops when it reaches its target distance, runs out of time (if hours missing is set), gets boxed in, falls, or wanders too long.

   **Trail behavior (experimental, off by default: "Walk the trail network first" in the panel, `walkTrails` in code).** When the IPP is within 150 m of a trail or road, the profile's `trail.start` share of agents (90% of hikers) start on the network and walk the graph instead of the grid. They keep going along the trail, choose branches at junctions mostly by their intended heading, and turn back at short spurs and dead ends. They can leave the network at a steady rate per km walked, at junctions, at high points (descending the wrong side of a summit) and where a mapped trail ends. Agents that never leave end on the trail, as subjects stopped by injury, heat or cold are. Agents that leave switch to the profile's off-trail strategy mix (mostly downhill and drainage following), and `offTrailRouteFactor` (default 1, no change) can scale down their trail attraction, on the reasoning that lost subjects who find a trail again mostly walk out and are not SAR finds. The rates in `strategies.ts` (`TrailBehavior`) are estimates. It stays off by default: it widens dispersion further in the calibration backtest below, and on the incident benchmark it ranked finds lower than plain cross-country movement (median share above the find 0.74–0.76 against 0.56), mostly on summit finds, where with no known route subjects spread over every trail near the trailhead.
3. **Hotspots** (`hotspots.ts`) smooth the final-location density and segment it into basins with a watershed. Each basin reports its probability of area (POA) and its area.
4. **Map display** (`contours.ts`, `SimulationLayer.ts`) traces smooth vector outlines in the worker and draws them beneath the basemap's trails, roads and labels:
   - 50/75/95% containment lines, with a light fill that deepens toward the most likely area;
   - numbered hotspot badges that hide each other on collision (rank 1 wins), with POA and area on hover;
   - an outline for the hotspot selected in the panel or on the map.

   - ranked trail segments (T1, T2, ...), by the share of agents ending on or beside each, for hasty-search assignments; the panel lists the top eight.

5. **Search assignments** (`assignments.ts`) suggest hasty-team routes (A1, A2, ...) in two tiers. Each route starts where a team can get onto the network: the point nearest the IPP, or anywhere on a road (teams are driven to trailheads). It walks the shortest way to a trail segment worth searching, then carries on along connected segments (looking two segments ahead) while they're still worth it, up to 5 km one way including the approach. Routes are chosen greedily: the best goes first, the trail it sweeps is struck off, and the next is chosen from what is left.
   - **Inside the flood ring** ("Assign all trail within" in the details sheet, `flood_ring` for the assistant; the 50% ring by default, or 25%, 75% or none), every mapped trail is assigned whatever the simulation says, valued by its length plus the simulated subjects on it (1% of subjects counts like 1 km of trail), so the busiest stretches still go first if the routes run out. Up to ten routes; the panel reports how many km of the trail inside the ring they cover, since trail out of reach of the LKP or a road within the route limit is left over.
   - **Beyond the ring**, up to six routes go to the hotspots: the trail where the most simulated subjects ended, stopping when a route would sweep under 1% of them.

   Roads are left to vehicle patrols. Each route reports its length, climb and an estimated time at 3 km/h plus an hour per 600 m of climb, out and back unless it finishes on a road. The simulation panel lists them; selecting one draws its route solid with a dot where the team sets off, and frames it. They're drawn as dashed lines, included in GPX/KML exports as named routes, and the assistant sees them in its app state and can select them (`select_search_assignment`).

   Islands in the sparse outer tail that hold under 0.4% of the probability are dropped. Travel corridors and sample tracks are optional views.

On featureless terrain the simulated distances and dispersion angles reproduce the LPB quantiles; unit tests cover both. Agents stop exactly on their target distance, so short distances don't overshoot by a grid cell. Terrain then moves that probability onto the real ground. The per-profile strategy mixes and weights in `strategies.ts` are heuristic defaults based on Koester's lost-person strategies. They are not fitted to incident data; the calibration backtest below checks that they keep the LPB statistics intact.

**Calibration backtest.** `npm run benchmark -- calibration` (`tools/benchmark/calibration.bench.test.ts`) checks that the simulation still reproduces the LPB statistics it is built from once it runs on real ground. It samples last known points (seeded) in ten backcountry regions across temperate/dry and mountain/flat, moves half of them onto a nearby trail like a trailhead start, sets a random direction of travel, and runs six profiles (hiker, hunter, child 4–6, dementia, despondent, angler). For each run it compares the simulated distance quantiles with the LPB distance rings (as a ratio) and the simulated dispersion angles with the LPB dispersion table (as a difference in degrees). This tests the movement heuristics against the statistics rather than fitting them to a handful of imprecise incident records. It can't say whether probability lands in the right places on the ground, only whether terrain and trails distort the statistics. `BENCH_POINTS` (per region, default 2), `BENCH_PROFILES`, `BENCH_SEED`, `BENCH_WALK_TRAILS=1` and `BENCH_PROFILE` (JSON overrides) change the run.

Latest results (120 runs):

| Setting | Distance, simulated ÷ LPB (25/50/75/95%) | Dispersion, simulated − LPB (25/50/75/95%) | Runs within ±20% distance / ±15° dispersion |
| --- | --- | --- | --- |
| Default | 0.97 / 0.97 / 0.97 / 0.97 | +10° / +16° / +14° / +12° | 78% / 19% |
| Walk the trail network | 0.98 / 0.97 / 0.97 / 0.97 | +15° / +24° / +20° / +16° | 78% / 8% |

Distances hold. Simulated subjects end up 10–25° further from the direction of travel than LPB subjects: each agent's intended heading is drawn from the LPB dispersion, which already includes terrain's effect, and terrain then deflects it again. Trail starts, despondent subjects (view enhancing) and anglers (drainages) spread the most.

**Stored terrain.** The calibration backtest runs on frozen terrain, so it runs offline, gives the same answer every time, and can be compared across code changes. `npm run benchmark:snapshot` samples the seeded points, fetches their terrain once, and stores it as a *generation* in `tools/benchmark/terrain/<date>-<source>/`: a `manifest.json` (points, travel bearings, seed, data sources, commit, date) and one gzipped file per point holding elevation, land classes, and the trail and road lines (`tools/benchmark/terrainStore.ts`). The trail network and distance fields are rebuilt from these with the current code on load, so changes to `TrailNetwork` and the engine are tested; changes to tile loading or rasterization need a new generation. The calibration run reads the newest generation, or the one named in `BENCH_TERRAIN`; `BENCH_TERRAIN=live` fetches terrain instead. Profiles whose distance rings reach past the stored terrain are skipped. Take a new generation when the map data or loading changes, and keep the old ones to compare against (`BENCH_GENERATION` sets the date part of the name; `BENCH_POINTS`, `BENCH_SEED` and `BENCH_PROFILES` as above).

Terrain comes from one of two sources, chosen with `BENCH_SOURCE`:

- `open` (default, `tools/benchmark/OpenDataTerrainProvider.ts`): USGS 3DEP elevation (public domain) and OpenStreetMap trails, roads and water (© OpenStreetMap contributors, ODbL), read as z14 vector tiles from a [Protomaps](https://protomaps.com) daily planet build. These generations can be committed and shared, with the attribution and licence in `tools/benchmark/terrain/README.md`. Features are classified as the Mapbox provider classifies Mapbox Streets, with two differences: trails and water are mapped over the whole grid rather than the central 16–20 km, and intermittent streams (desert washes) count as drainages, because the tiles don't mark them (the app ignores Mapbox's `stream_intermittent` class). 3DEP covers the US only, as do the sampled regions.
- `mapbox`: the tiles the app uses. Mapbox's terms restrict storing their data, so these generations (`*-mapbox`) are git-ignored and stay local.

The public Overpass API was tried first for OpenStreetMap data and can't serve 60 km squares reliably; Protomaps builds are read tile by tile with HTTP range requests. Downloaded tiles are cached in `tools/benchmark/.cache/` (git-ignored).

Snapshots store lines compactly (pieces cut at tile edges joined, vertices within 1 m of the line dropped except at junctions, decimetre varints, brotli), so the rebuilt networks match the fetched ones to within about 0.1% in trail length and junction count. A 20-point open-data generation is about 20 MB, most of it suburban road grids (San Gabriel, Pine Barrens), and takes about 7 minutes to fetch; a calibration run on it takes about 5 minutes with no network. On the first open-data generation (2026-12-11) the calibration gives distance ratios of 0.99 / 0.98 / 0.97 / 0.97 (83% of runs within ±20%) and dispersion differences of +10° / +14° / +13° / +11° (20% within ±15°), in line with the Mapbox results above.

**Incident benchmark.** `npm run benchmark -- incidents` scores how highly the map ranks each find location in `src/data/incidents.json`, in the spirit of Twardy et al.'s MapScore. The records are few and many coordinates are estimated, so treat it as a sanity check, not a target.

Both write JSON to `tools/benchmark/results/`. The incident benchmark and live Mapbox runs need Mapbox access; snapshots and live runs need network access. Run one at a time: parallel runs can be rate-limited by Mapbox, and missing tiles silently change the score.

The simulation runs in a Web Worker (`simulation.worker.ts`), so the map stays responsive. 5,000 agents take a few seconds.

## Assistant and projects

The assistant is an agent that works the map for the planner. Each search is a **project** at `/p/<id>`, with the assistant on the left and the map on the right (on phones, a Chat/Map switch in the navbar). `/` opens a new search with the start dialog over it; skipping the dialog (or opening `/?manual`) places a planning point in the middle of the map to drag into place, with the assistant as a slim column that offers to explain the rings or run the simulation, and the column widens into the main view once it's used. A new search is saved, and moves to its `/p/<id>` URL, only once it has a conversation or a planning point, so an abandoned one leaves nothing behind. Projects, with their conversation and map state, are saved in the browser's localStorage (`src/store/projects.ts`) and listed on `/searches` (the logo links there), which also has the prompt to start one. Old share links with `?ipp=…&dir=…&b=…` open as a new project. A new search is named from its first message the way a SAR team would name it ("Mirror Lake", "Mt Whitney Trail"), by a short Claude call in `src/server/nameFromPrompt.ts`; until that returns, or without an API key, the title is the message's first sentence.

 Each turn goes through `POST /api/chat` (`src/server/chatAgent.ts`), which streams one Claude turn back as NDJSON. The agent loop runs in the browser (`src/store/chatStore.ts`) because the tools act on the live map: when Claude calls a tool, the browser validates the input and runs it (`src/chat/executeTool.ts`), then posts the results back for the next turn. Assistant turns are sent back unchanged, thinking blocks included.

- **Tools** (`src/chat/tools.ts`): read map state, search places (server action over the Mapbox/Nominatim geocoder), set or clear the last known point and direction of travel, set the behavior profile, fly or fit the map, change map style, configure, run and clear the simulation, select a trail segment or search assignment, and open panels.
- **Context**: every user message carries an `<app_state>` JSON snapshot (`src/chat/appState.ts`) of the markers, profile and ring distances, map view, and simulation settings and results, so the assistant always sees what is on the map.
- **Model**: Claude Sonnet 5.5 (`anthropic/claude-sonnet-5.5` through AI Gateway, `claude-sonnet-5-5` direct) at medium effort, with progress updates between tool calls, which the chat shows in italics. Direct calls also use server-side refusal fallbacks. Replies render as Markdown, and each run of tool calls collapses to one line showing the latest step. A user message gets at most 12 tool rounds.

`e2e/chat.spec.ts` drives the chat against a scripted `/api/chat`, so it runs without an API key.

## Configuration Files

### `next.config.ts`

Default Next.js configuration. Tailwind CSS 4 is compiled through `@tailwindcss/postcss` (`postcss.config.mjs`), and the Sentry SDK (reporting to Better Stack) is initialised in `src/instrumentation.ts` (server) and `src/instrumentation-client.ts` (browser).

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
