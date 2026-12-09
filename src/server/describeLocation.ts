"use server";

import * as Sentry from "@sentry/nextjs";
import { nameLocation } from "./geocode";

/** Names a search after its last known point (reverse geocoding). */
export async function describeLocation(lat: unknown, lng: unknown): Promise<string | null> {
  if (
    typeof lat !== "number" ||
    typeof lng !== "number" ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180
  ) {
    return null;
  }
  return Sentry.startSpan({ name: "Naming search from its location" }, async () => {
    try {
      return await nameLocation(lat, lng);
    } catch (error) {
      Sentry.captureException(error);
      return null;
    }
  });
}
