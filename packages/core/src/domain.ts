import { circleCoord } from "@klk/proto";
import type { CircleTier } from "@klk/proto";

export interface Circle {
  coord: string; // "31950:<owner>:<slug>"
  slug: string;
  owner: string;
  name: string;
  tier: CircleTier;
  members: string[]; // pubkeys
  /** public circles accept anyone; private are invite-only */
  visibility?: "public" | "private";
  /** the relay this circle lives on — circles can span servers, and the
   * realm routes reads/writes accordingly. Absent means the primary
   * connection (the common single-server case). */
  homeRelay?: string;
  inviteSecret: string;
}

export interface CalendarEvent {
  id: string; // `d` tag
  coord: string;
  pubkey: string;
  title: string;
  starts: number;
  ends?: number;
  location?: string;
  geo?: readonly [number, number];
  summary?: string;
  eventId: string; // latest revision hash — republished events keep `id`, change this
  image?: string; // NIP-52 image URL
  color?: string; // accent hue picked at creation
  suggestable?: boolean;
  /** anyone with the link may RSVP without joining the circle */
  guestsOpen?: boolean; // members may propose changes (kind 31926)
  delegatedBy?: string; // delegator pubkey when authored by an agent under a scope
}

export interface Suggestion {
  eventId: string; // target event's `d`
  coord: string;
  pubkey: string; // suggester
  title?: string;
  starts?: number;
  ends?: number;
  location?: string;
  geo?: readonly [number, number];
  note?: string; // free-text rationale (content)
  suggestedAt: number;
  delegatedBy?: string; // delegator pubkey when proposed by an agent under a scope
}

/** Kind-0 profile card — what other users see. */
export interface Profile {
  pubkey: string;
  name?: string;
  username?: string;
  city?: string;
  updatedAt: number;
}

export interface RSVP {
  pubkey: string;
  eventId: string;
  coord: string;
  status: "yes" | "no" | "maybe";
  delegatedBy?: string; // delegator pubkey when set by an agent under a scope
}

export function circleFromDef(
  coord: string,
  owner: string,
  content: string,
  inviteSecret: string,
  visibility?: "public" | "private",
): Circle {
  let name = "";
  let tier: CircleTier = "hosted";
  try {
    const parsed = JSON.parse(content) as { name?: string; tier?: CircleTier };
    name = parsed.name ?? "";
    tier = parsed.tier ?? "hosted";
  } catch {
    name = content;
  }
  return {
    coord,
    slug: coord.split(":")[2] ?? "",
    owner,
    name,
    tier,
    members: [owner],
    ...(visibility !== undefined ? { visibility } : {}),
    inviteSecret,
  };
}

export function coordFor(owner: string, slug: string): string {
  return circleCoord(owner, slug);
}

// Deterministic per-circle accent — hash the coord into a muted set so
// every member sees the same pin/badge color without a protocol field.
const CIRCLE_COLORS = [
  "#1F6C9F", // ocean
  "#346538", // moss
  "#8A4B2A", // clay
  "#5B4E8C", // indigo
  "#A03123", // brick
  "#2E7D74", // teal
  "#96631E", // ochre
  "#6B3A5B", // plum
];

export function circleColor(coord: string): string {
  let h = 5381;
  for (const ch of coord) h = (h * 33) ^ ch.charCodeAt(0);
  return CIRCLE_COLORS[Math.abs(h) % CIRCLE_COLORS.length]!;
}

/** Great-circle distance in km — for radius-bound discovery filtering. */
export function haversineKm(
  a: readonly [number, number],
  b: readonly [number, number],
): number {
  const R = 6371;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLon = ((b[1] - a[1]) * Math.PI) / 180;
  const la1 = (a[0] * Math.PI) / 180;
  const la2 = (b[0] * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
