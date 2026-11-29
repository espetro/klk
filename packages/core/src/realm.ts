import { atom, map } from "nanostores";
import type { MapStore, WritableAtom } from "nanostores";
import {
  KIND_AGENT_SCOPE,
  KIND_CALENDAR_EVENT,
  KIND_CIRCLE,
  KIND_CIRCLE_MEMBER,
  KIND_CONTACTS,
  KIND_PROFILE,
  KIND_RSVP,
  KIND_SUGGESTION,
  KlkRelay,
  buildAgentScope,
  buildCalendarEvent,
  buildCircleDef,
  buildContacts,
  buildMemberClaim,
  buildProfile,
  buildRSVP,
  buildSuggestion,
  circleCoord,
  circleKeyFromHex,
  circleKeyToHex,
  decodeInvite,
  delegatorOf,
  encodeInvite,
  generateCircleKey,
  generateKeypair,
  newInviteSecret,
  open as cryptoOpen,
  scopeCoord,
  seal as cryptoSeal,
  sign,
} from "@klk/proto";
import type { CircleKey, EventTemplate, Filter, Keypair } from "@klk/proto";
import type { CalendarEvent, Circle, Profile, RSVP, Suggestion } from "./domain.ts";
import { circleFromDef } from "./domain.ts";
import { getLogger } from "./log.ts";
import { cacheRead, cacheWrite } from "./cache.ts";
import { outboxAdd, outboxList, outboxRemove } from "./outbox.ts";
import { storage } from "./storage";
import { usernameFor } from "./username.ts";

const log = getLogger(["klk", "realm"]);

export interface ClientOptions {
  relayUrl: string;
}

export interface NewEventInput {
  coord: string;
  id?: string;
  title: string;
  starts: number;
  ends?: number;
  location?: string;
  geo?: readonly [number, number];
  summary?: string;
  color?: string;
  image?: string;
  suggestable?: boolean;
  /** open guest attendance — anyone with the link may RSVP */
  guests?: boolean;
}

export interface SuggestChangeInput {
  coord: string;
  eventId: string; // target event `d`
  title?: string;
  starts?: number;
  ends?: number;
  location?: string;
  geo?: readonly [number, number];
  note?: string;
}

export interface AgentScopeInput {
  scopeId: string; // `d` tag — scopes replace by (delegator, d)
  agent: string; // agent pubkey hex — signs its own delegated writes
  circles: string[]; // circle coords; must all be circles you're in
  caps: string[]; // CAP_READ / CAP_POST_EVENT / CAP_SET_RSVP
  expiration?: number; // unix seconds; omit = no expiry
  comment?: string;
}

export interface AgentScopeInfo {
  scopeId: string; // `d` tag
  agent: string; // agent pubkey hex
  circles: string[]; // circle coords
  caps: string[];
  expiration?: number; // unix seconds; past = revoked/expired
  comment?: string;
  createdAt: number;
}

export interface ProfileInput {
  name?: string;
  username?: string;
  city?: string;
}

/** Thrown by write paths in guest mode — the UI turns it into a
 * "create identity" prompt instead of an error. */
export class IdentityRequired extends Error {
  constructor() {
    super("create an identity first");
    this.name = "IdentityRequired";
  }
}

/**
 * One full client surface: stores + verbs, scoped to a single identity and
 * relay connection. The app uses the default realm re-exported from
 * `client.ts`; tools that need several in-process clients (the sim
 * harness, multi-actor tests) call `createRealm()` per actor.
 */
export interface Realm {
  $identity: WritableAtom<Keypair | null>;
  $circles: MapStore<Record<string, Circle>>;
  $events: MapStore<Record<string, CalendarEvent[]>>;
  $rsvps: MapStore<Record<string, RSVP[]>>;
  $suggestions: MapStore<Record<string, Suggestion[]>>;
  $profiles: MapStore<Record<string, Profile>>;
  $publicCircles: MapStore<Record<string, Circle>>;
  $publicEvents: MapStore<Record<string, CalendarEvent[]>>;
  $contacts: WritableAtom<string[]>;
  $connected: WritableAtom<boolean>;
  connect(identity: Keypair | null, opts: ClientOptions): Promise<void>;
  disconnect(): Promise<void>;
  createCircle(name: string, tier: "hosted" | "sealed", visibility?: "public" | "private"): Promise<Circle>;
  inviteLinkFor(circle: Circle, baseUrl: string): string;
  joinCircle(fragment: string): Promise<Circle>;
  discoverCircles(): Promise<void>;
  refreshPublicCircles(): Promise<void>;
  joinPublicCircle(coord: string): Promise<Circle>;
  postEvent(input: NewEventInput): Promise<CalendarEvent>;
  setRsvp(coord: string, eventId: string, status: RSVP["status"]): Promise<void>;
  suggestChange(input: SuggestChangeInput): Promise<void>;
  applySuggestion(event: CalendarEvent, suggestion: Suggestion): Promise<CalendarEvent>;
  grantAgentScope(input: AgentScopeInput): Promise<string>;
  listAgentScopes(): Promise<AgentScopeInfo[]>;
  toICS(events: CalendarEvent[], name: string): string;
  sealFor(coord: string, plaintext: string): string | null;
  openFor(coord: string, packed: string): string | null;
  fetchProfiles(pubkeys: string[]): Promise<void>;
  publishProfile(input: ProfileInput): Promise<void>;
  addContact(pubkey: string): Promise<void>;
  removeContact(pubkey: string): Promise<void>;
  displayName(pubkey: string): string;
}

export function createRealm(): Realm {
  // Domain state (nanostores — framework-free, shared by app + agent surface)
  const $identity = atom<Keypair | null>(null);
  // cache-first: hydrate synchronously from the device-local snapshot so
  // the UI renders instantly and stays readable when the relay is down.
  // Write-through is debounced — replaceable events pour in during sync.
  const $circles = map<Record<string, Circle>>(cacheRead("circles") ?? {});
  // public circles discovered on the relay that the user hasn't joined —
  // discovery surface, kept separate so they never masquerade as memberships
  const $publicCircles = map<Record<string, Circle>>({});
  const $publicEvents = map<Record<string, CalendarEvent[]>>({});
  const $events = map<Record<string, CalendarEvent[]>>(cacheRead("events") ?? {});
  const $rsvps = map<Record<string, RSVP[]>>(cacheRead("rsvps") ?? {});
  const $suggestions = map<Record<string, Suggestion[]>>(cacheRead("suggestions") ?? {});
  const $profiles = map<Record<string, Profile>>(cacheRead("profiles") ?? {});
  const $contacts = atom<string[]>(cacheRead("contacts") ?? []);

  const persist = (() => {
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    return (key: string, read: () => unknown) => {
      const prev = timers.get(key);
      if (prev !== undefined) clearTimeout(prev);
      timers.set(
        key,
        setTimeout(() => cacheWrite(key, read()), 400),
      );
    };
  })();
  $circles.listen((v) => persist("circles", () => v));
  $events.listen((v) => persist("events", () => v));
  $rsvps.listen((v) => persist("rsvps", () => v));
  $suggestions.listen((v) => persist("suggestions", () => v));
  $profiles.listen((v) => persist("profiles", () => v));
  $contacts.listen((v) => persist("contacts", () => v));
  const $connected = atom(false);

  let relay: KlkRelay | null = null;
  let activeRelayUrl: string | null = null;
  // multi-relay pool: secondary connections keyed by ws url, established
  // lazily when a circle living on another server is watched. The primary
  // connection (above) is always the configured relay; the pool never
  // replaces it, it only adds. Slice A — infrastructure only; routing
  // lands in slice B.
  const pool = new Map<string, KlkRelay>();
  const poolConnecting = new Map<string, Promise<KlkRelay | null>>();
  const unsubscribers: (() => void)[] = [];
  const watched = new Set<string>();
  // sealed-circle keys: in-memory map backed by sync KV storage so a
  // reload keeps decryption. Device-scoped, like the identity wrap key —
  // a new device needs a fresh invite link.
  const circleKeys = new Map<string, CircleKey>();

  function setCircleKey(coord: string, key: CircleKey): void {
    circleKeys.set(coord, key);
    try {
      storage.setItem(`klk.circlekey.${coord}`, circleKeyToHex(key));
    } catch {
      // storage unavailable (tests, agents): memory only
    }
  }

  function getCircleKey(coord: string): CircleKey | undefined {
    const hit = circleKeys.get(coord);
    if (hit !== undefined) return hit;
    try {
      const hex = storage.getItem(`klk.circlekey.${coord}`);
      if (hex === null) return undefined;
      const key = circleKeyFromHex(hex);
      circleKeys.set(coord, key);
      return key;
    } catch {
      return undefined;
    }
  }

  /**
   * Bring the realm online. `identity === null` is guest mode: an ephemeral
   * in-memory keypair answers the relay's NIP-42 auth so browsing works
   * without signup — $identity stays null and writes gate on it.
   */
  async function connect(identity: Keypair | null, opts: ClientOptions): Promise<void> {
    activeRelayUrl = opts.relayUrl;
    const guest = identity === null;
    const kp = identity ?? generateKeypair();
    $identity.set(guest ? null : kp);
    const attempt = async (): Promise<boolean> => {
      try {
        relay = await KlkRelay.connect(opts.relayUrl, kp.secretKey);
        return true;
      } catch {
        return false;
      }
    };
    if (!(await attempt())) {
      // offline boot — cached data is hydrated already; writes throw
      // through requireRelay until a reconnect succeeds. Retry a few
      // times in the background so a relay blip doesn't need a reload.
      $connected.set(false);
      for (const delay of [5000, 15000, 45000]) {
        setTimeout(() => {
          if (relay === null) {
            void attempt().then((ok) => {
              if (ok) connectOk(guest, kp);
            });
          }
        }, delay);
      }
      return;
    }
    connectOk(guest, kp);
  }

  function connectOk(guest: boolean, kp: Keypair): void {
    $connected.set(true);
    if (!guest) {
      void flushOutbox().catch(() => {});
      // my profile + contact graph ride the same boot
      void fetchProfiles([kp.pubkey]).catch(() => {});
      void restoreContacts().catch(() => {});
      void discoverCircles().catch(() => {});
      void refreshPublicCircles().catch(() => {});
    }
  }

  async function disconnect(): Promise<void> {
    for (const unsub of unsubscribers) unsub();
    unsubscribers.length = 0;
    relay?.close();
    relay = null;
    for (const r of pool.values()) r.close();
    pool.clear();
    circleKeys.clear();
    watched.clear();
    $identity.set(null);
    $circles.set({});
    $events.set({});
    $rsvps.set({});
    $suggestions.set({});
    $profiles.set({});
    $contacts.set([]);
    $connected.set(false);
  }

  // ---------- circles ----------

  async function createCircle(name: string, tier: "hosted" | "sealed", visibility?: "public" | "private"): Promise<Circle> {
    const kp = requireIdentity();
    const r = requireRelay();
    const slug = `c-${Math.random().toString(36).slice(2, 10)}`;
    const invite = newInviteSecret();
    const coord = circleCoord(kp.pubkey, slug);

    let key: CircleKey | undefined;
    let sealedContent: string | undefined;
    if (tier === "sealed") {
      key = generateCircleKey();
      setCircleKey(coord, key);
      sealedContent = cryptoSeal(key, JSON.stringify({ name, tier }));
    }

    const res = await r.publish(
      buildCircleDef({
        slug,
        name,
        tier,
        invite,
        ...(visibility !== undefined ? { visibility } : {}),
        ...(sealedContent !== undefined ? { sealed: sealedContent } : {}),
      }),
    );
    if (!res.ok) throw new Error(`publish circle: ${res.reason}`);

    // owner claims membership so the ACL learns them
    await r.publish(buildMemberClaim({ coord, invite }));

    const circle = circleFromDef(coord, kp.pubkey, JSON.stringify({ name, tier }), invite, visibility);
    $circles.setKey(coord, circle);
    watchCircle(circle);
    return circle;
  }

  function inviteLinkFor(circle: Circle, baseUrl: string): string {
    const key = getCircleKey(circle.coord);
    return `${baseUrl}/join${encodeInvite({
      coord: circle.coord,
      invite: circle.inviteSecret,
      ...(key !== undefined ? { key } : {}),
      ...(activeRelayUrl !== null ? { relay: activeRelayUrl } : {}),
    })}`;
  }

  async function joinCircle(fragment: string): Promise<Circle> {
    const kp = requireIdentity();
    const payload = decodeInvite(fragment);

    if (payload.key !== undefined) setCircleKey(payload.coord, payload.key);

    // the invite says where the circle lives — the member claim only
    // exists on that server, regardless of what our primary is
    const home = payload.relay ?? activeRelayUrl;
    let r = requireRelay();
    if (home !== null && home !== activeRelayUrl) {
      const pooled = await poolConnect(home);
      if (pooled === null) throw new Error(`join circle: can't reach ${home}`);
      r = pooled;
    }

    const res = await r.publish(buildMemberClaim({ coord: payload.coord, invite: payload.invite }));
    if (!res.ok) throw new Error(`join circle: ${res.reason}`);

    // bootstrap the circle into local state; def arrives via subscription
    const existing = $circles.get()[payload.coord];
    if (existing === undefined) {
      const circle: Circle = {
        coord: payload.coord,
        slug: payload.coord.split(":")[2] ?? "",
        owner: payload.coord.split(":")[1] ?? "",
        name: "",
        tier: "hosted",
        members: [kp.pubkey],
        ...(payload.relay !== undefined ? { homeRelay: payload.relay } : {}),
        inviteSecret: payload.invite,
      };
      $circles.setKey(payload.coord, circle);
    } else if (payload.relay !== undefined && existing.homeRelay === undefined) {
      $circles.setKey(payload.coord, { ...existing, homeRelay: payload.relay });
    }
    // (re)subscribe — idempotent: ingest dedupes, and a live sub for this
    // coord may already exist from a previous watch.
    watchCircle($circles.get()[payload.coord]!);
    return $circles.get()[payload.coord]!;
  }

  function watchCircle(circle: Circle): void {
    const coord = circle.coord;
    if (watched.has(coord)) return;
    watched.add(coord);
    // circles living on another server get a pooled connection; the
    // subscription attaches once it lands
    const home = circle.homeRelay ?? activeRelayUrl;
    if (home !== null && home !== activeRelayUrl) {
      void poolConnect(home).then((r) => {
        if (r !== null) watchCircleOn(circle, r);
      });
      return;
    }
    watchCircleOn(circle, requireRelay());
  }

  function watchCircleOn(circle: Circle, r: KlkRelay): void {
    const coord = circle.coord;

    // def + members + calendar events + rsvps — one live subscription
    const filters: Filter[] = [
      { kinds: [KIND_CIRCLE], "#d": [circle.slug], authors: [circle.owner] },
      { kinds: [KIND_CIRCLE_MEMBER, KIND_CALENDAR_EVENT, KIND_SUGGESTION], "#a": [coord] },
      { kinds: [KIND_RSVP], "#a": [coord] },
    ];
    const unsub = r.subscribe(filters, {
      onevent: (ev) => ingestEvent(circle.coord, ev),
      onclose: (reason) => {
        if (reason !== "" && !reason.startsWith("closed by caller")) {
          log.warn(`circle ${circle.slug} closed: {reason}`, { reason });
        }
      },
    });
    unsubscribers.push(unsub);
  }

  function ingestEvent(
    coord: string,
    ev: {
      kind: number;
      pubkey: string;
      content: string;
      tags: string[][];
      id: string;
      created_at: number;
    },
  ): void {
    switch (ev.kind) {
      case KIND_CIRCLE: {
        // circle def update — refresh name/tier
        const c = $circles.get()[coord];
        const inv = ev.tags.find((t) => t[0] === "invite")?.[1] ?? c?.inviteSecret ?? "";
        const vis = ev.tags.find((t) => t[0] === "visibility")?.[1];
        const def = circleFromDef(coord, ev.pubkey, ev.content, inv, vis === "public" ? "public" : undefined);
        if (c !== undefined) def.members = c.members;
        $circles.setKey(coord, def);
        void fetchProfiles([ev.pubkey]).catch(() => {});
        break;
      }
      case KIND_CIRCLE_MEMBER: {
        const c = $circles.get()[coord];
        if (c !== undefined && !c.members.includes(ev.pubkey)) {
          $circles.setKey(coord, { ...c, members: [...c.members, ev.pubkey] });
        }
        void fetchProfiles([ev.pubkey]).catch(() => {});
        break;
      }
      case KIND_CALENDAR_EVENT: {
        const list = ($events.get()[coord] ?? []).filter((e) => e.id !== dTag(ev));
        const cal = toCalendarEvent(ev, coord);
        $events.setKey(
          coord,
          [...list, cal].sort((a, b) => a.starts - b.starts),
        );
        break;
      }
      case KIND_RSVP: {
        const eTag = ev.tags.find((t) => t[0] === "e")?.[1] ?? "";
        const key = `${coord}:${eTag}`;
        const list = ($rsvps.get()[key] ?? []).filter((r) => r.pubkey !== ev.pubkey);
        const status = (ev.tags.find((t) => t[0] === "status")?.[1] ?? "maybe") as RSVP["status"];
        const rsvp: RSVP = { pubkey: ev.pubkey, eventId: eTag, coord, status };
        const delegator = delegatorOf(ev.tags);
        if (delegator !== undefined) rsvp.delegatedBy = delegator;
        $rsvps.setKey(key, [...list, rsvp]);
        break;
      }
      case KIND_SUGGESTION: {
        const eTag = ev.tags.find((t) => t[0] === "e")?.[1] ?? "";
        const key = `${coord}:${eTag}`;
        const list = ($suggestions.get()[key] ?? []).filter(
          (s) => !(s.pubkey === ev.pubkey && s.suggestedAt === ev.created_at),
        );
        $suggestions.setKey(key, [...list, toSuggestion(ev, coord)]);
        break;
      }
    }
  }

  function toSuggestion(
    ev: { pubkey: string; content: string; tags: string[][]; created_at: number },
    coord: string,
  ): Suggestion {
    const tag = (n: string) => ev.tags.find((t) => t[0] === n)?.[1];
    const g = tag("g");
    const out: Suggestion = {
      eventId: tag("e") ?? "",
      coord,
      pubkey: ev.pubkey,
      suggestedAt: ev.created_at,
    };
    const note = openFor(coord, ev.content) ?? ev.content;
    if (note !== "") out.note = note;
    const delegator = delegatorOf(ev.tags);
    if (delegator !== undefined) out.delegatedBy = delegator;
    const t = tag("title");
    if (t !== undefined) out.title = t;
    const st = tag("start");
    if (st !== undefined) out.starts = Number(st);
    const en = tag("end");
    if (en !== undefined) out.ends = Number(en);
    const loc = tag("location");
    if (loc !== undefined) out.location = loc;
    if (g !== undefined) out.geo = g.split(",").map(Number) as [number, number];
    return out;
  }

  function toCalendarEvent(
    ev: { id: string; pubkey: string; content: string; tags: string[][] },
    coord: string,
  ): CalendarEvent {
    const tag = (n: string) => ev.tags.find((t) => t[0] === n)?.[1];
    const g = tag("g");
    const geo = g !== undefined ? (g.split(",").map(Number) as [number, number]) : undefined;
    const out: CalendarEvent = {
      id: dTag(ev),
      coord,
      pubkey: ev.pubkey,
      title: tag("title") ?? "",
      starts: Number(tag("start") ?? 0),
      summary: openFor(coord, ev.content) ?? ev.content,
      eventId: ev.id,
    };
    const delegator = delegatorOf(ev.tags);
    if (delegator !== undefined) out.delegatedBy = delegator;
    const end = tag("end");
    if (end !== undefined) out.ends = Number(end);
    const loc = tag("location");
    if (loc !== undefined) out.location = loc;
    if (geo !== undefined) out.geo = geo;
    const img = tag("image");
    if (img !== undefined) out.image = img;
    const col = tag("color");
    if (col !== undefined) out.color = col;
    if (tag("suggestable") === "1") out.suggestable = true;
    if (tag("guests") === "open") out.guestsOpen = true;
    return out;
  }

  // ---------- discovery ----------

  /**
   * Re-discover circles I authored or joined, for a fresh realm (reload,
   * deep link): REQ my own 31950 defs + 31951 claims, then watchCircle
   * each. The relay admits this filter because it's scoped to my pubkey.
   */

  async function refreshPublicCircles(): Promise<void> {
    const r = requireRelay();
    // public circles are listed by the relay's directory endpoint —
    // unscoped nostr scans are (correctly) blocked by the moat rule, and
    // the directory only ever exposes data owners explicitly marked public
    const base = (activeRelayUrl ?? "").replace(/^ws/, "http");
    const res = await fetch(`${base}/api/discover`);
    if (!res.ok) throw new Error(`discover: ${res.status}`);
    const entries = (await res.json()) as {
      coord: string;
      owner: string;
      slug: string;
      name: string;
      tier: "hosted" | "sealed";
    }[];
    const mine = $circles.get();
    const found: Record<string, Circle> = {};
    const coords: string[] = [];
    for (const entry of entries) {
      const coord = entry.coord;
      if (mine[coord] !== undefined) continue; // already a member — no discovery entry
      found[coord] = {
        coord,
        slug: entry.slug,
        owner: entry.owner,
        name: entry.name,
        tier: entry.tier,
        members: [],
        visibility: "public",
        inviteSecret: "",
      };
      coords.push(coord);
    }
    $publicCircles.set(found);
    if (coords.length === 0) {
      $publicEvents.set({});
      return;
    }
    const evs = await r.query([{ kinds: [KIND_CALENDAR_EVENT], "#a": coords }]);
    const byCoord: Record<string, CalendarEvent[]> = {};
    for (const ev of evs) {
      const coord = ev.tags.find((t) => t[0] === "a")?.[1] ?? "";
      if (coord === "" || mine[coord] !== undefined) continue;
      const cal = toCalendarEvent(ev, coord);
      byCoord[coord] = [...(byCoord[coord] ?? []).filter((e) => e.id !== cal.id), cal];
    }
    for (const coord of Object.keys(byCoord)) {
      byCoord[coord]!.sort((a, b) => a.starts - b.starts);
    }
    $publicEvents.set(byCoord);
  }

  async function joinPublicCircle(coord: string): Promise<Circle> {
    requireIdentity();
    const r = requireRelay();
    const existing = $circles.get()[coord];
    if (existing !== undefined) return existing;
    let circle = $publicCircles.get()[coord];
    if (circle === undefined) {
      // not in the discovery cache (deep link or stale) — fetch the def
      const owner = coord.split(":")[1] ?? "";
      const slug = coord.split(":")[2] ?? "";
      const defs = await r.query([{ kinds: [KIND_CIRCLE], "#d": [slug], authors: [owner] }]);
      if (defs.length === 0) throw new Error("circle not found on this relay");
      const ev = defs.sort((a, b) => b.created_at - a.created_at)[0]!;
      const inv = ev.tags.find((t) => t[0] === "invite")?.[1] ?? "";
      const vis = ev.tags.find((t) => t[0] === "visibility")?.[1];
      if (vis !== "public") throw new Error("that circle is invite-only — use its invite link");
      circle = circleFromDef(coord, ev.pubkey, ev.content, inv, "public");
    }
    const res = await r.publish(buildMemberClaim({ coord, invite: "" }));
    if (!res.ok) throw new Error(`join circle: ${res.reason}`);
    $circles.setKey(coord, circle);
    // no longer a discovery candidate
    const rest = { ...$publicCircles.get() };
    delete rest[coord];
    $publicCircles.set(rest);
    const restEvs = { ...$publicEvents.get() };
    delete restEvs[coord];
    $publicEvents.set(restEvs);
    watchCircle($circles.get()[coord]!);
    return $circles.get()[coord]!;
  }

  async function discoverCircles(): Promise<void> {
    const kp = requireIdentity();
    const r = requireRelay();
    const events = await r.query([
      { authors: [kp.pubkey], kinds: [KIND_CIRCLE, KIND_CIRCLE_MEMBER] },
    ]);
    for (const ev of events) {
      const coord =
        ev.kind === KIND_CIRCLE
          ? circleCoord(kp.pubkey, dTag(ev))
          : (ev.tags.find((t) => t[0] === "a")?.[1] ?? "");
      if (coord === "") continue;
      const invite = ev.tags.find((t) => t[0] === "invite")?.[1] ?? "";
      if ($circles.get()[coord] === undefined) {
        const vis = ev.tags.find((t) => t[0] === "visibility")?.[1];
        const circle: Circle =
          ev.kind === KIND_CIRCLE
            ? circleFromDef(coord, kp.pubkey, ev.content, invite, vis === "public" ? "public" : undefined)
            : {
                coord,
                slug: coord.split(":")[2] ?? "",
                owner: coord.split(":")[1] ?? "",
                name: "",
                tier: "hosted",
                members: [kp.pubkey],
                inviteSecret: invite,
              };
        $circles.setKey(coord, circle);
      }
      watchCircle($circles.get()[coord]!);
    }
  }

  // ---------- events ----------

  async function postEvent(input: NewEventInput): Promise<CalendarEvent> {
    const id = input.id ?? `e-${Math.random().toString(36).slice(2, 10)}`;
    const key = getCircleKey(input.coord);
    const sealed =
      key !== undefined && input.summary !== undefined ? cryptoSeal(key, input.summary) : undefined;

    await publishOrQueue(
      buildCalendarEvent({
        id,
        coord: input.coord,
        title: input.title,
        starts: input.starts,
        ...(input.ends !== undefined ? { ends: input.ends } : {}),
        ...(input.location !== undefined ? { location: input.location } : {}),
        ...(input.geo !== undefined ? { geo: input.geo } : {}),
        ...(input.image !== undefined ? { image: input.image } : {}),
        ...(input.color !== undefined ? { color: input.color } : {}),
        ...(input.suggestable === true ? { suggestable: true } : {}),
        ...(input.guests === true ? { guests: true } : {}),
        ...(sealed !== undefined
          ? { sealed }
          : input.summary !== undefined
            ? { summary: input.summary }
            : {}),
      }),
      input.coord,
    );

    const cal = toCalendarEvent(
      {
        id,
        pubkey: requireIdentity().pubkey,
        content: input.summary ?? "",
        tags: [
          ["d", id],
          ["title", input.title],
          ["start", String(input.starts)],
          ...(input.ends !== undefined ? [["end", String(input.ends)]] : []),
          ...(input.location !== undefined ? [["location", input.location]] : []),
        ],
      },
      input.coord,
    );
    return cal;
  }

  async function setRsvp(coord: string, eventId: string, status: RSVP["status"]): Promise<void> {
    await publishOrQueue(buildRSVP({ eventId, coord, status }), coord);
  }

  // ---------- suggestions ----------

  /** A member proposes a change on a `suggestable` event (kind 31926). */
  async function suggestChange(input: SuggestChangeInput): Promise<void> {
    const key = getCircleKey(input.coord);
    const sealed =
      key !== undefined && input.note !== undefined ? cryptoSeal(key, input.note) : undefined;
    await publishOrQueue(
      buildSuggestion({
        eventId: input.eventId,
        coord: input.coord,
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.starts !== undefined ? { starts: input.starts } : {}),
        ...(input.ends !== undefined ? { ends: input.ends } : {}),
        ...(input.location !== undefined ? { location: input.location } : {}),
        ...(input.geo !== undefined ? { geo: input.geo } : {}),
        ...(sealed !== undefined
          ? { sealed }
          : input.note !== undefined
            ? { summary: input.note }
            : {}),
      }),
      input.coord,
    );
  }

  /** The event creator accepts a suggestion — republish the event with the
   * proposed fields applied (same `d`, replaceable). */
  async function applySuggestion(
    event: CalendarEvent,
    suggestion: Suggestion,
  ): Promise<CalendarEvent> {
    const starts = suggestion.starts ?? event.starts;
    let ends = suggestion.ends ?? event.ends;
    // a moved start can push past the retained end — carry the original
    // duration forward instead of saving an inverted interval
    if (ends !== undefined && ends <= starts) {
      const duration =
        event.ends !== undefined && event.ends > event.starts ? event.ends - event.starts : 3600;
      ends = starts + duration;
    }
    // a renamed venue invalidates the old pin — drop it unless the
    // suggestion carries replacement coordinates
    const venueChanged =
      suggestion.location !== undefined && suggestion.location !== event.location;
    const geo = suggestion.geo ?? (venueChanged ? undefined : event.geo);
    const updated = await postEvent({
      coord: event.coord,
      id: event.id,
      title: suggestion.title ?? event.title,
      starts,
      ...(ends !== undefined ? { ends } : {}),
      ...(suggestion.location !== undefined || event.location !== undefined
        ? { location: suggestion.location ?? event.location }
        : {}),
      ...(geo !== undefined ? { geo } : {}),
      ...(event.summary !== undefined ? { summary: event.summary } : {}),
      ...(event.image !== undefined ? { image: event.image } : {}),
      ...(event.suggestable === true ? { suggestable: true } : {}),
    });
    // resolved — drop it from the pending list
    const key = `${event.coord}:${suggestion.eventId}`;
    $suggestions.setKey(
      key,
      ($suggestions.get()[key] ?? []).filter(
        (s) => !(s.pubkey === suggestion.pubkey && s.suggestedAt === suggestion.suggestedAt),
      ),
    );
    return updated;
  }

  // ---------- agent delegation ----------

  /** Publish a kind-34134 scope granting an agent narrow powers. */
  async function grantAgentScope(input: AgentScopeInput): Promise<string> {
    const kp = requireIdentity();
    const r = requireRelay();
    const known = $circles.get();
    for (const coord of input.circles) {
      if (known[coord] === undefined) {
        throw new Error(`can't delegate a circle you're not in: ${coord}`);
      }
    }
    const res = await r.publish(buildAgentScope({ ...input, id: input.scopeId }));
    if (!res.ok) throw new Error(`publish scope: ${res.reason}`);
    return scopeCoord(kp.pubkey, input.scopeId);
  }

  /** My published agent scopes, newest revision per `d` — the grant
   * UI's source of truth (re-granting replaces; revoking is a re-grant
   * with a past expiration). */
  async function listAgentScopes(): Promise<AgentScopeInfo[]> {
    const kp = requireIdentity();
    const r = requireRelay();
    const events = await r.query([{ authors: [kp.pubkey], kinds: [KIND_AGENT_SCOPE] }]);
    const newest = new Map<string, (typeof events)[number]>();
    for (const ev of events) {
      const d = ev.tags.find((t) => t[0] === "d")?.[1] ?? "";
      if (d === "") continue;
      const cur = newest.get(d);
      if (cur === undefined || ev.created_at > cur.created_at) newest.set(d, ev);
    }
    const out: AgentScopeInfo[] = [];
    for (const [d, ev] of newest) {
      const info: AgentScopeInfo = {
        scopeId: d,
        agent: ev.tags.find((t) => t[0] === "p")?.[1] ?? "",
        circles: ev.tags.filter((t) => t[0] === "a").map((t) => t[1] ?? ""),
        caps: ev.tags.filter((t) => t[0] === "cap").map((t) => t[1] ?? ""),
        createdAt: ev.created_at,
      };
      const exp = ev.tags.find((t) => t[0] === "expiration")?.[1];
      if (exp !== undefined) {
        const n = Number(exp);
        if (!Number.isNaN(n)) info.expiration = n;
      }
      if (ev.content !== "") info.comment = ev.content;
      out.push(info);
    }
    return out.sort((a, b) => b.createdAt - a.createdAt);
  }

  // ---------- sealed content ----------

  function sealFor(coord: string, plaintext: string): string | null {
    const key = getCircleKey(coord);
    return key === undefined ? null : cryptoSeal(key, plaintext);
  }

  function openFor(coord: string, packed: string): string | null {
    const key = getCircleKey(coord);
    if (key === undefined) return null;
    try {
      return cryptoOpen(key, packed);
    } catch {
      return null;
    }
  }

  // ---------- profiles + contacts ----------

  /** Latest kind-0 per author → $profiles. Open read on the relay. */
  async function fetchProfiles(pubkeys: string[]): Promise<void> {
    if (pubkeys.length === 0) return;
    const r = requireRelay();
    const events = await r.query([{ kinds: [KIND_PROFILE], authors: [...new Set(pubkeys)] }]);
    const latest = new Map<string, (typeof events)[number]>();
    for (const ev of events) {
      const cur = latest.get(ev.pubkey);
      if (cur === undefined || ev.created_at > cur.created_at) latest.set(ev.pubkey, ev);
    }
    for (const ev of latest.values()) {
      let meta: Record<string, string> = {};
      try {
        meta = JSON.parse(ev.content) as Record<string, string>;
      } catch {
        continue;
      }
      const p: Profile = { pubkey: ev.pubkey, updatedAt: ev.created_at };
      if (meta.name !== undefined && meta.name !== "") p.name = meta.name;
      if (meta.username !== undefined && meta.username !== "") p.username = meta.username;
      if (meta.city !== undefined && meta.city !== "") p.city = meta.city;
      $profiles.setKey(ev.pubkey, p);
    }
  }

  /** Publish my profile card. Fields left out keep their published value. */
  async function publishProfile(input: ProfileInput): Promise<void> {
    const kp = requireIdentity();
    const existing = $profiles.get()[kp.pubkey];
    const merged = {
      name: input.name ?? existing?.name,
      username: input.username ?? existing?.username ?? usernameFor(kp.pubkey),
      city: input.city ?? existing?.city,
    };
    await publishOrQueue(buildProfile(merged));
    // optimistic: profile is kind-0 replaceable, so whatever the relay
    // echoes later converges to this same shape.
    $profiles.setKey(kp.pubkey, { ...existing, ...merged, pubkey: kp.pubkey } as Profile);
    if (relay !== null && $connected.get()) await fetchProfiles([kp.pubkey]);
  }

  async function restoreContacts(): Promise<void> {
    const kp = requireIdentity();
    const r = requireRelay();
    const events = await r.query([{ kinds: [KIND_CONTACTS], authors: [kp.pubkey], limit: 1 }]);
    const latest = events.slice().sort((a, b) => b.created_at - a.created_at)[0];
    if (latest === undefined) return;
    const list = latest.tags.filter((t) => t[0] === "p" && t[1] !== undefined).map((t) => t[1]!);
    $contacts.set(list);
    void fetchProfiles(list).catch(() => {});
  }

  async function saveContacts(pubkeys: string[]): Promise<void> {
    await publishOrQueue(buildContacts([...new Set(pubkeys)]));
    $contacts.set([...new Set(pubkeys)]);
  }

  async function addContact(pubkey: string): Promise<void> {
    const me = requireIdentity();
    if (pubkey === me.pubkey) throw new Error("that's you");
    await saveContacts([...$contacts.get(), pubkey]);
    void fetchProfiles([pubkey]).catch(() => {});
  }

  async function removeContact(pubkey: string): Promise<void> {
    await saveContacts($contacts.get().filter((p) => p !== pubkey));
  }

  /** Display name for any pubkey: their profile name, then their
   * username, then a deterministic friendly autogen. */
  function displayName(pubkey: string): string {
    const p = $profiles.get()[pubkey];
    return p?.name ?? p?.username ?? usernameFor(pubkey);
  }

  // ---------- guards ----------

  function requireIdentity(): Keypair {
    const kp = $identity.get();
    if (kp === null) throw new IdentityRequired();
    return kp;
  }

  function requireRelay(): KlkRelay {
    if (relay === null) throw new Error("not connected");
    return relay;
  }

  // connect to a secondary relay on demand — shared in-flight promise so
  // parallel watchers of circles on the same server connect once
  function poolConnect(url: string): Promise<KlkRelay | null> {
    if (url === activeRelayUrl && relay !== null) return Promise.resolve(relay);
    const existing = pool.get(url);
    if (existing !== undefined) return Promise.resolve(existing);
    const inflight = poolConnecting.get(url);
    if (inflight !== undefined) return inflight;
    const kp = requireIdentity();
    const attempt = KlkRelay.connect(url, kp.secretKey)
      .then((r) => {
        pool.set(url, r);
        poolConnecting.delete(url);
        return r;
      })
      .catch(() => {
        poolConnecting.delete(url);
        return null;
      });
    poolConnecting.set(url, attempt);
    return attempt;
  }

  // which relay a circle lives on — its recorded home, else primary
  function relayUrlForCircle(coord: string): string | null {
    return $circles.get()[coord]?.homeRelay ?? activeRelayUrl;
  }

  /**
   * Publish when online; when offline (or the publish socket is gone), sign
   * now, queue for the next connect, and apply optimistically through the
   * same ingest path live events use — the UI behaves as if it succeeded.
   * Only queued offline: a relay that answers with a rejection means the
   * write would never land, so that error still throws.
   */
  async function publishOrQueue(tpl: EventTemplate, coord?: string): Promise<void> {
    const kp = requireIdentity();
    // route to the circle's home relay when it lives on another server —
    // the event only exists where the circle's members are watching
    const home = coord !== undefined ? relayUrlForCircle(coord) : null;
    let r = relay;
    if (home !== null && home !== activeRelayUrl) {
      r = (await poolConnect(home)) ?? relay;
    }
    if (r !== null) {
      const res = await r.publish(tpl);
      if (!res.ok) throw new Error(`publish: ${res.reason}`);
      return;
    }
    const ev = sign(tpl, kp.secretKey);
    outboxAdd(ev);
    if (coord !== undefined) ingestEvent(coord, ev);
  }

  async function flushOutbox(): Promise<void> {
    const r = relay;
    if (r === null) return;
    const pending = outboxList();
    if (pending.length === 0) return;
    const done = new Set<string>();
    for (const ev of pending) {
      // re-signing is deterministic (created_at frozen) — same id, so the
      // relay dedupe of replaceable kinds stays correct.
      // multi-relay: the event belongs where its circle lives
      const atag = ev.tags.find((t) => t[0] === "a")?.[1];
      const home = atag !== undefined ? relayUrlForCircle(atag) : null;
      let target = r;
      if (home !== null && home !== activeRelayUrl) {
        target = (await poolConnect(home)) ?? r;
      }
      const res = await target.publish(ev);
      if (res.ok) done.add(ev.id);
    }
    if (done.size > 0) outboxRemove(done);
  }

  return {
    $identity,
    $circles,
    $events,
    $rsvps,
    $suggestions,
    $profiles,
    $contacts,
    $connected,
    connect,
    disconnect,
    createCircle,
    inviteLinkFor,
    joinCircle,
    discoverCircles,
    refreshPublicCircles,
    joinPublicCircle,
    $publicCircles,
    $publicEvents,
    postEvent,
    setRsvp,
    suggestChange,
    applySuggestion,
    toICS,
    grantAgentScope,
    listAgentScopes,
    sealFor,
    openFor,
    fetchProfiles,
    publishProfile,
    addContact,
    removeContact,
    displayName,
  };
}

// ---------- calendar export (realm-independent) ----------

const icsDate = (ts: number) =>
  new Date(ts * 1000)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
const icsEscape = (s: string) =>
  s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");

/** Render events as an iCalendar (.ics) feed — client-side, works for
 * sealed circles too since decryption happens in the realm. */
export function toICS(events: CalendarEvent[], name: string): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//klk//events//EN",
    `X-WR-CALNAME:${icsEscape(name)}`,
  ];
  for (const e of events) {
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${e.coord}/${e.id}@klk`);
    lines.push(`DTSTAMP:${icsDate(Math.floor(Date.now() / 1000))}`);
    lines.push(`DTSTART:${icsDate(e.starts)}`);
    if (e.ends !== undefined) lines.push(`DTEND:${icsDate(e.ends)}`);
    lines.push(`SUMMARY:${icsEscape(e.title)}`);
    if (e.location !== undefined) lines.push(`LOCATION:${icsEscape(e.location)}`);
    if (e.summary !== undefined && e.summary !== "")
      lines.push(`DESCRIPTION:${icsEscape(e.summary)}`);
    if (e.geo !== undefined) lines.push(`GEO:${e.geo[0]};${e.geo[1]}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

function dTag(ev: { tags: string[][] }): string {
  return ev.tags.find((t) => t[0] === "d")?.[1] ?? "";
}
