// Relay URL resolution order: device override (set from an invite link or
// the profile — the multi-relay fabric's user-visible seam), build-time env,
// same-origin when the relay serves this build.
const RELAY_OVERRIDE_KEY = "klk.relay";

export function relayOverride(): string | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(RELAY_OVERRIDE_KEY) : null;
  } catch {
    return null;
  }
}

export function setRelayOverride(url: string | null): void {
  try {
    if (url === null) localStorage.removeItem(RELAY_OVERRIDE_KEY);
    else localStorage.setItem(RELAY_OVERRIDE_KEY, url);
  } catch {
    // storage unavailable — override simply doesn't persist
  }
}

export const RELAY_URL =
  relayOverride() ??
  (import.meta.env.VITE_RELAY_URL as string | undefined) ??
  (typeof location !== "undefined"
    ? `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}`
    : "ws://localhost:3334");

// HTTP origin of the relay API — api.pinya.club in prod (VITE_API_ORIGIN);
// otherwise derived from RELAY_URL (ws→http), which covers same-origin.
export const API_ORIGIN =
  (import.meta.env.VITE_API_ORIGIN as string | undefined) ?? RELAY_URL.replace(/^ws/, "http");

// Canonical app origin for share/invite links. Prod serves the app at
// app.pinya.club; defaults to wherever this build is served.
export const APP_ORIGIN =
  (import.meta.env.VITE_APP_ORIGIN as string | undefined) ??
  (typeof location !== "undefined" ? location.origin : "http://localhost:3334");

// Cohort gate: collect an email before the app opens. Default on for the
// cohort launch; '0' disables (local dev).
export const COHORT_GATE = (import.meta.env.VITE_COHORT_GATE as string | undefined) !== "0";

// PostHog EU analytics — the project key is publishable by design, so it
// ships as the default; override to point at another project/self-host.
export const POSTHOG_KEY =
  (import.meta.env.VITE_POSTHOG_KEY as string | undefined) ??
  "phc_nZLNAtVNFTH7tLrhA2VgXuv7MC8CS9WgNKSUet8tDDrz";
export const POSTHOG_HOST =
  (import.meta.env.VITE_POSTHOG_HOST as string | undefined) ?? "https://eu.i.posthog.com";

export const APP_NAME = "Pinya";

// Discovery range-select cap (days). Single day or a span up to this many.
export const MAX_RANGE_DAYS = Number(import.meta.env.VITE_MAX_RANGE_DAYS ?? 21);
