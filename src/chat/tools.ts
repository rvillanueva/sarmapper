import { z } from "zod";
import { names } from "../data/behaviors";
import { MAP_STYLES } from "../services/map/mapStyles";

/**
 * Tools the chat assistant can call. Every tool runs in the browser, where the
 * map and stores live (see `executeTool.ts`); the server only relays them to
 * Claude. Each tool has a JSON schema sent to the API and a Zod schema the
 * client checks the input against before running it.
 */

const profileKeys = Object.keys(names.profiles) as [string, ...string[]];
const environmentKeys = Object.keys(names.environments) as [string, ...string[]];
const terrainKeys = Object.keys(names.terrain) as [string, ...string[]];
const styleIds = MAP_STYLES.map((s) => s.id) as [string, ...string[]];

export const SUBJECT_COUNTS = [1000, 2500, 5000, 10000] as const;

const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);

export const toolInputSchemas = {
  get_app_state: z.object({}),
  search_places: z.object({ query: z.string().min(1).max(200) }),
  set_last_known_point: z
    .object({
      lat: lat.optional(),
      lng: lng.optional(),
      marker_id: z.string().optional(),
      name: z.string().max(80).optional(),
      fly_to: z.boolean().optional(),
    })
    .refine(
      (v) => v.marker_id !== undefined || (v.lat !== undefined && v.lng !== undefined),
      "Give lat and lng, or marker_id.",
    ),
  set_direction_of_travel: z
    .object({
      bearing_degrees: z.number().optional(),
      toward_lat: lat.optional(),
      toward_lng: lng.optional(),
      toward_marker_id: z.string().optional(),
    })
    .refine(
      (v) =>
        v.bearing_degrees !== undefined ||
        v.toward_marker_id !== undefined ||
        (v.toward_lat !== undefined && v.toward_lng !== undefined),
      "Give bearing_degrees, toward_marker_id, or both toward_lat and toward_lng.",
    ),
  clear_search_setup: z.object({
    which: z.enum(["direction_of_travel", "last_known_point", "both"]),
  }),
  add_marker: z.object({
    lat,
    lng,
    name: z.string().min(1).max(80),
    notes: z.string().max(500).optional(),
  }),
  update_marker: z.object({
    marker_id: z.string(),
    name: z.string().min(1).max(80).optional(),
    notes: z.string().max(500).optional(),
    lat: lat.optional(),
    lng: lng.optional(),
  }),
  remove_map_object: z.object({ id: z.string() }),
  set_subject_profile: z.object({
    profile: z.enum(profileKeys).optional(),
    environment: z.enum(environmentKeys).optional(),
    terrain: z.enum(terrainKeys).optional(),
  }),
  set_map_view: z.object({
    lat: lat.optional(),
    lng: lng.optional(),
    zoom: z.number().min(0).max(22).optional(),
    fit: z.enum(["search_area", "simulation_core", "simulation_extent"]).optional(),
  }),
  set_map_style: z.object({ style: z.enum(styleIds) }),
  configure_simulation: z.object({
    subjects: z
      .number()
      .refine((n) => (SUBJECT_COUNTS as readonly number[]).includes(n), {
        message: `subjects must be one of ${SUBJECT_COUNTS.join(", ")}`,
      })
      .optional(),
    hours_missing: z.number().min(0).max(24 * 60).nullable().optional(),
    display_mode: z.enum(["final", "paths"]).optional(),
    show_tracks: z.boolean().optional(),
    show_outlines: z.boolean().optional(),
    walk_trails: z.boolean().optional(),
    flood_ring: z.enum(["none", "25", "50", "75"]).optional(),
  }),
  set_time_last_seen: z.object({
    last_seen: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "last_seen must look like 2026-07-04T14:30.")
      .nullable(),
  }),
  run_simulation: z.object({}),
  clear_simulation: z.object({}),
  select_trail_segment: z.object({ rank: z.number().int().min(1).nullable() }),
  select_search_assignment: z.object({ rank: z.number().int().min(1).nullable() }),
  show_panel: z.object({
    panel: z.enum(["simulation", "search_stats", "behavior_details", "map_objects", "export"]),
  }),
} as const;

export type ToolName = keyof typeof toolInputSchemas;

export function isToolName(name: string): name is ToolName {
  return Object.prototype.hasOwnProperty.call(toolInputSchemas, name);
}

/** Short labels for the tool-call chips in the chat. */
export const TOOL_LABELS: Record<ToolName, string> = {
  get_app_state: "Read map state",
  search_places: "Search places",
  set_last_known_point: "Set last known point",
  set_direction_of_travel: "Set direction of travel",
  clear_search_setup: "Clear search setup",
  add_marker: "Add marker",
  update_marker: "Edit marker",
  remove_map_object: "Remove from map",
  set_subject_profile: "Set subject profile",
  set_map_view: "Move map",
  set_map_style: "Change map style",
  configure_simulation: "Configure simulation",
  set_time_last_seen: "Set time last seen",
  run_simulation: "Run simulation",
  clear_simulation: "Clear simulation",
  select_trail_segment: "Select trail segment",
  select_search_assignment: "Select search assignment",
  show_panel: "Open panel",
};

interface ToolDefinition {
  name: ToolName;
  description: string;
  input_schema: {
    type: "object";
    properties: Record<string, unknown>;
    required: string[];
    additionalProperties: false;
  };
}

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: "object" as const,
  properties,
  required,
  additionalProperties: false as const,
});

const latProp = { type: "number", description: "Latitude in decimal degrees." };
const lngProp = { type: "number", description: "Longitude in decimal degrees." };

/** JSON schema definitions sent to the Messages API, in a fixed order so the prompt cache holds. */
export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: "get_app_state",
    description:
      "Read the current state of the map: last known point (LKP/IPP), direction of travel, map objects (markers), subject profile and its distance rings, map view and style, and the movement simulation's settings and results. Each user message already carries a snapshot, so call this only to check the effect of earlier actions.",
    input_schema: obj({}),
  },
  {
    name: "search_places",
    description:
      "Search Mapbox and OpenStreetMap for a named place (peak, trailhead, campground, lake, road, town, address) and get candidates from both, each with source, coordinates, category and full location. Include region context in the query, e.g. 'Half Dome, Yosemite National Park'. Candidates can be wrong (same-named places in other states), so check each one's description against the incident before using it, and search again with a different query if none fits.",
    input_schema: obj({ query: { type: "string", description: "Place name with region context." } }, [
      "query",
    ]),
  },
  {
    name: "set_last_known_point",
    description:
      "Place or move the last known point / initial planning point (IPP). The IPP is one of the map's markers, designated as the IPP; the distance rings are drawn around it. With lat and lng, moves the current IPP marker there (or adds one, named `name` or 'IPP'). With marker_id, designates that existing marker as the IPP instead; the previous IPP stays on the map as an ordinary marker. The direction-of-travel arrow follows the IPP.",
    input_schema: obj({
      lat: latProp,
      lng: lngProp,
      marker_id: { type: "string", description: "An existing marker to designate as the IPP." },
      name: { type: "string", description: "Name for the IPP marker, e.g. 'PLS: Glacier Point parking'." },
      fly_to: { type: "boolean", description: "Pan the map to the point. Defaults to true." },
    }),
  },
  {
    name: "set_direction_of_travel",
    description:
      "Set the subject's direction of travel from the last known point: a compass bearing, toward a point, or toward a marker (the heading then follows the marker and the IPP if either moves). The arrow is drawn on the 50% distance ring along that heading. Requires a last known point.",
    input_schema: obj({
      bearing_degrees: {
        type: "number",
        description: "Degrees clockwise from true north (N=0, E=90, S=180, W=270).",
      },
      toward_lat: { type: "number", description: "Latitude of a place the subject was heading toward." },
      toward_lng: { type: "number", description: "Longitude of a place the subject was heading toward." },
      toward_marker_id: {
        type: "string",
        description: "A marker the subject was heading toward (e.g. a destination you added with add_marker).",
      },
    }),
  },
  {
    name: "clear_search_setup",
    description:
      "Clear the direction of travel, remove the last known point marker (which also removes the rings and the direction), or both. Other markers stay on the map.",
    input_schema: obj(
      { which: { type: "string", enum: ["direction_of_travel", "last_known_point", "both"] } },
      ["which"],
    ),
  },
  {
    name: "add_marker",
    description:
      "Add a named marker (waypoint) to the map: a trailhead or vehicle, a destination, a clue, a sighting, a hazard. Markers are listed in the map objects panel and exported as GPX waypoints and KML placemarks. Returns the marker's id, which set_last_known_point and set_direction_of_travel accept.",
    input_schema: obj(
      {
        lat: latProp,
        lng: lngProp,
        name: { type: "string", description: "Short label shown on the map, e.g. 'Subject's car'." },
        notes: { type: "string", description: "Optional details, e.g. source and time of a sighting." },
      },
      ["lat", "lng", "name"],
    ),
  },
  {
    name: "update_marker",
    description: "Rename, move or annotate a marker by its id. Omitted fields keep their value.",
    input_schema: obj(
      {
        marker_id: { type: "string" },
        name: { type: "string" },
        notes: { type: "string", description: "Replaces the notes; an empty string clears them." },
        lat: latProp,
        lng: lngProp,
      },
      ["marker_id"],
    ),
  },
  {
    name: "remove_map_object",
    description:
      "Remove a map object by its id. Removing the IPP marker also removes the rings and the direction of travel; removing the marker the subject was heading toward clears the direction of travel.",
    input_schema: obj({ id: { type: "string" } }, ["id"]),
  },
  {
    name: "set_subject_profile",
    description:
      "Change the lost person behavior profile used for the distance rings and the simulation. Give any of profile, environment and terrain; omitted levels keep their current value. Not every profile has every environment/terrain split, so the result reports the closest available match and its ring distances.",
    input_schema: obj({
      profile: { type: "string", enum: profileKeys },
      environment: { type: "string", enum: environmentKeys },
      terrain: { type: "string", enum: terrainKeys },
    }),
  },
  {
    name: "set_map_view",
    description:
      "Move the map. Either fly to a center (lat, lng, optional zoom), or fit the view: 'search_area' frames the outermost distance ring around the last known point, 'simulation_core' and 'simulation_extent' frame the simulation's core or extent contour.",
    input_schema: obj({
      lat: latProp,
      lng: lngProp,
      zoom: { type: "number", description: "Zoom level, 0 (world) to 22. About 10 shows a 50 km area, 14 a 3 km area." },
      fit: { type: "string", enum: ["search_area", "simulation_core", "simulation_extent"] },
    }),
  },
  {
    name: "set_map_style",
    description: "Switch the base map: topo (default, contours and trails), satellite, streets or dark.",
    input_schema: obj({ style: { type: "string", enum: styleIds } }, ["style"]),
  },
  {
    name: "configure_simulation",
    description:
      "Change movement simulation settings. Omitted settings keep their value. Changing subjects or hours_missing needs a new run to take effect; display_mode, show_tracks and show_outlines apply to the current result immediately.",
    input_schema: obj({
      subjects: {
        type: "integer",
        enum: [...SUBJECT_COUNTS],
        description: "Number of simulated subjects (default 5000).",
      },
      hours_missing: {
        type: ["number", "null"],
        description: "Hours since the subject was last seen; limits how far simulated subjects travel. null removes the limit.",
      },
      display_mode: {
        type: "string",
        enum: ["final", "paths"],
        description: "'final' shades where simulated subjects ended up; 'paths' shades travel corridors.",
      },
      show_tracks: { type: "boolean", description: "Draw a sample of individual simulated tracks." },
      show_outlines: {
        type: "boolean",
        description: "Outline the simulated core and extent over the found-location shading (off by default).",
      },
      walk_trails: {
        type: "boolean",
        description:
          "Experimental, off by default: subjects who start on a trail walk the trail network first and may leave it at junctions, summits and trail ends. On the incident benchmark it was less accurate than plain movement; use it only when the planner asks. Needs a new run.",
      },
      flood_ring: {
        type: "string",
        enum: ["none", "25", "50", "75"],
        description:
          "Suggested search assignments cover all mapped trail inside this LPB distance ring (in percent) before routing teams to hotspots beyond it; 'none' plans hotspot routes only. Default '50'. Needs a new run.",
      },
    }),
  },
  {
    name: "set_time_last_seen",
    description:
      "Record when the subject was last seen (the time they went missing), as wall-clock time at the last known point in 24-hour 'YYYY-MM-DDTHH:mm'. Resolve relative times ('yesterday around 3 pm') against search.local_time_now in the app state. This also sets the simulation's hours_missing to the time elapsed, and loads Open-Meteo's modelled hourly weather at the LKP from then until now (temperatures, feels-like, precipitation, snow, wind, hours of darkness). Returns the time missing and the weather summary. null clears it.",
    input_schema: obj(
      {
        last_seen: {
          type: ["string", "null"],
          description: "Local time at the LKP, e.g. 2026-07-04T14:30. null clears it.",
        },
      },
      ["last_seen"],
    ),
  },
  {
    name: "run_simulation",
    description:
      "Run the Monte Carlo movement simulation from the last known point with the current profile, direction and settings, wait for it to finish (a few seconds), and return the simulated core and extent areas, ranked trail segments, suggested search assignments and summary statistics. Experimental: the movement rules are unvalidated estimates.",
    input_schema: obj({}),
  },
  {
    name: "clear_simulation",
    description: "Remove the simulation result from the map.",
    input_schema: obj({}),
  },
  {
    name: "select_trail_segment",
    description:
      "Highlight a ranked simulation trail segment (T1, T2, ...) by its rank number on the map and fly to it. null clears the selection.",
    input_schema: obj({ rank: { type: ["integer", "null"] } }, ["rank"]),
  },
  {
    name: "select_search_assignment",
    description:
      "Highlight a suggested search assignment (A1, A2, ...) by its rank number: draws its route solid with a dot where the team sets off, and frames it on the map. null clears the selection.",
    input_schema: obj({ rank: { type: ["integer", "null"] } }, ["rank"]),
  },
  {
    name: "show_panel",
    description:
      "Open part of the interface for the user: the simulation panel, the search stats panel (time missing and weather), the behavior details dialog (ring statistics), the map objects panel (markers, the IPP and direction of travel, with coordinates), or the export dialog (GPX/KML download).",
    input_schema: obj(
      {
        panel: {
          type: "string",
          enum: ["simulation", "search_stats", "behavior_details", "map_objects", "export"],
        },
      },
      ["panel"],
    ),
  },
];
