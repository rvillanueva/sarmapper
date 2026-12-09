"use server";

import * as Sentry from "@sentry/nextjs";
import { searchPlaces, type GeocodeCandidate } from "./geocode";

export type LookupPlacesResult =
  | { ok: true; candidates: GeocodeCandidate[] }
  | { ok: false; error: string };

/** Place search for the chat assistant's search_places tool. */
export async function lookupPlaces(input: unknown): Promise<LookupPlacesResult> {
  const query = typeof input === "string" ? input.trim().slice(0, 200) : "";
  if (!query) return { ok: false, error: "query is required." };
  return Sentry.startSpan({ name: "Geocoding place for chat assistant" }, async () => {
    try {
      return { ok: true, candidates: await searchPlaces(query) };
    } catch (error) {
      Sentry.captureException(error);
      return { ok: false, error: "Place search is unavailable right now." };
    }
  });
}
