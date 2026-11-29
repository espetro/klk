// Discovery home — full-bleed map of upcoming events across circles, a
// bottom drawer with the calendar filter (week strip collapsed, month
// grid expanded), circle filter popover, and the event list.
import { useEffect, useState } from "react";
import { useStore } from "@nanostores/react";
import { useRouter } from "one";
import { Platform } from "react-native";
import { Button, ScrollView, Text, XStack, YStack } from "tamagui";
import { $circles, $events, $identity, $publicCircles, $publicEvents, $rsvps, circleColor, haversineKm, joinPublicCircle } from "@klk/core";
import { createAndConnect } from "./boot.ts";
import { notify } from "./notify";
import { useUrlNumber } from "./url-state.ts";
import { CompanionBar } from "./companion.tsx";
import type { CalendarEvent } from "@klk/core";
import { DiscoveryMap, EmptyState, EventCard, RangeCalendar, dayKey, palette } from "@klk/ui";
import type { DayRange, DiscoveryPin } from "@klk/ui";
import { MAX_RANGE_DAYS } from "./config.ts";

const TAB_BAR = 56;
const isWeb = Platform.OS === "web";

export const Discover = () => {
  const circles = useStore($circles);
  const publicCircles = useStore($publicCircles);
  const publicEvents = useStore($publicEvents);
  const eventsByCircle = useStore($events);
  const rsvps = useStore($rsvps);
  const identity = useStore($identity);
  const router = useRouter();

  const [expanded, setExpanded] = useState(false);
  const [anchor, setAnchor] = useState(() => dayKey(new Date()));
  const [range, setRange] = useState<DayRange | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [filterOpen, setFilterOpen] = useState(false);
  // radius-bound discovery: anonymous exploration is limited to events
  // near the device. URL-driven (?radius=km) so agents can steer it.
  const [radiusKm, setRadiusKm] = useUrlNumber("radius");
  const [deviceGeo, setDeviceGeo] = useState<readonly [number, number] | null>(null);
  useEffect(() => {
    if (!("geolocation" in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => setDeviceGeo([pos.coords.latitude, pos.coords.longitude] as const),
      () => {},
      { timeout: 8000 },
    );
  }, []);

  // flatten all watched circles' events → apply circle + range filters
  const all: CalendarEvent[] = Object.values(eventsByCircle)
    .flat()
    .filter((e) => !hidden.has(e.coord))
    .filter((e) => {
      if (range === null) return true;
      const k = dayKey(new Date(e.starts * 1000));
      return k >= range.from && k <= range.to;
    })
    .slice()
    .sort((a, b) => a.starts - b.starts);

  // day → circle accents for the calendar dots
  const dots = new Map<string, string[]>();
  for (const e of all) {
    const k = dayKey(new Date(e.starts * 1000));
    const list = dots.get(k) ?? [];
    const c = circleColor(e.coord);
    if (!list.includes(c)) list.push(c);
    dots.set(k, list);
  }

  const pins: DiscoveryPin[] = all
    .filter((e) => e.geo !== undefined)
    .map((e) => ({
      event: e,
      circleName: circles[e.coord]?.name || circles[e.coord]?.slug || "circle",
    }));

  const myRsvp = (e: CalendarEvent) =>
    identity === null
      ? undefined
      : rsvps[`${e.coord}:${e.id}`]?.find((r) => r.pubkey === identity.pubkey)?.status;

  const openEvent = (e: CalendarEvent) =>
    router.replace(
      `/event/${encodeURIComponent(e.id)}?coord=${encodeURIComponent(e.coord)}` as never,
    );

  // proactive surface (agent-companion research: the UX container comes
  // first, the LLM later) — what needs your attention: your circles'
  // events this week you haven't answered, plus nearby public events
  const nowSec = Math.floor(Date.now() / 1000);
  const weekOut = nowSec + 7 * 86400;
  const needsReply = all.filter(
    (e) =>
      e.starts > nowSec &&
      e.starts < weekOut &&
      myRsvp(e) === undefined &&
      identity !== null,
  );
  const nearbyPublic: { event: CalendarEvent; circleName: string; distKm: number | null }[] =
    Object.entries(publicEvents)
      .flatMap(([coord, evs]) =>
        evs.map((e) => ({
          event: e,
          circleName: publicCircles[coord]?.name ?? "",
          distKm:
            deviceGeo !== null && e.geo !== undefined ? haversineKm(deviceGeo, e.geo) : null,
        })),
      )
      .filter((x) => x.event.starts > nowSec && x.event.starts < weekOut)
      .filter((x) => x.distKm === null || x.distKm <= (radiusKm ?? 50))
      .sort((a, b) => (a.distKm ?? Infinity) - (b.distKm ?? Infinity))
      .slice(0, 5);

  // hosting nudge — events I created this week or next with thin RSVPs.
  // the anti-viral ranking rule applies to discovery, not to the host
  // remembering to actually invite their people
  const hostingNudge = all.filter(
    (e) =>
      identity !== null &&
      e.pubkey === identity.pubkey &&
      e.starts > nowSec &&
      e.starts < weekOut * 2 &&
      (rsvps[`${e.coord}:${e.id}`]?.filter((r) => r.status === "yes").length ?? 0) < 2,
  );

  const circleList = Object.values(circles);
  const toggleCircle = (coord: string) => {
    const next = new Set(hidden);
    if (next.has(coord)) next.delete(coord);
    else next.add(coord);
    setHidden(next);
  };

  return (
    <YStack
      position={isWeb ? "fixed" : "absolute"}
      top={0}
      left={0}
      right={0}
      bottom={isWeb ? TAB_BAR : 0}
    >
      {/* the map is web-only — native v0 keeps the list below */}
      {isWeb ? <DiscoveryMap pins={pins} onOpen={(e) => openEvent(e)} /> : null}

      {/* filter popover */}
      {filterOpen ? (
        <YStack
          position="absolute"
          top={56}
          right={12}
          zIndex={30}
          backgroundColor={palette.surface}
          borderWidth={1}
          borderColor={palette.border}
          borderRadius={10}
          padding="$3"
          gap="$2"
          minWidth={180}
          shadowColor="#000"
          shadowOpacity={0.1}
          shadowRadius={16}
        >
          <Text fontSize={12} color={palette.muted} textTransform="uppercase" letterSpacing={0.6}>
            Circles
          </Text>
          {circleList.map((c) => {
            const on = !hidden.has(c.coord);
            return (
              <XStack
                key={c.coord}
                gap="$2"
                alignItems="center"
                cursor="pointer"
                pressStyle={{ opacity: 0.7 }}
                onPress={() => toggleCircle(c.coord)}
              >
                <YStack
                  width={10}
                  height={10}
                  borderRadius={5}
                  backgroundColor={on ? circleColor(c.coord) : "transparent"}
                  borderWidth={1}
                  borderColor={circleColor(c.coord)}
                />
                <Text fontSize={14} color={on ? palette.ink : palette.muted}>
                  {c.name || c.slug}
                </Text>
              </XStack>
            );
          })}
          {circleList.length === 0 ? (
            <Text fontSize={13} color={palette.muted}>
              No circles yet
            </Text>
          ) : null}
        </YStack>
      ) : null}

      {/* drawer */}
      <YStack
        position="absolute"
        left={0}
        right={0}
        bottom={0}
        height={isWeb ? (expanded ? "88%" : "52%") : "100%"}
        backgroundColor={palette.surface}
        borderTopWidth={1}
        borderColor={palette.border}
        borderTopLeftRadius={16}
        borderTopRightRadius={16}
        shadowColor="#000"
        shadowOpacity={0.12}
        shadowRadius={20}
      >
        {/* handle + actions */}
        <YStack
          alignItems="center"
          paddingTop={8}
          cursor="grab"
          onPress={() => setExpanded(!expanded)}
        >
          <YStack width={36} height={4} borderRadius={2} backgroundColor={palette.border} />
        </YStack>
        <XStack
          justifyContent="space-between"
          alignItems="center"
          paddingHorizontal="$4"
          paddingTop="$2"
          paddingBottom="$2"
        >
          <Text fontSize={16} fontWeight="700" color={palette.ink} letterSpacing={-0.3}>
            Upcoming
          </Text>
          <XStack gap="$3">
            {range !== null ? (
              <Text
                fontSize={13}
                color={palette.muted}
                cursor="pointer"
                onPress={() => setRange(null)}
                userSelect="none"
              >
                Clear range
              </Text>
            ) : null}
            <Text
              fontSize={13}
              fontWeight="600"
              color={filterOpen ? "#FFF" : palette.ink}
              backgroundColor={filterOpen ? palette.ink : "transparent"}
              paddingHorizontal={10}
              paddingVertical={4}
              borderRadius={6}
              borderWidth={1}
              borderColor={filterOpen ? palette.ink : palette.border}
              cursor="pointer"
              onPress={() => setFilterOpen(!filterOpen)}
              userSelect="none"
            >
              Filter
            </Text>
          </XStack>
        </XStack>

        <ScrollView flex={1}>
          <YStack paddingHorizontal="$4" paddingBottom="$4" gap="$3">
            {identity === null ? (
              <YStack
                gap="$2"
                padding="$3"
                borderRadius={10}
                borderWidth={1}
                borderColor={palette.border}
                backgroundColor={palette.canvas}
              >
                <Text fontSize={14} fontWeight="600" color={palette.ink}>
                  Just looking around?
                </Text>
                <Text fontSize={13} color={palette.muted} lineHeight={18}>
                  Pinya works without an account — open an invite link or poke around. Create an
                  identity only when you want to make circles, RSVP, or save contacts.
                </Text>
                <Button
                  size="$3"
                  borderRadius={6}
                  backgroundColor={palette.ink}
                  color="#FFFFFF"
                  onPress={() => void createAndConnect()}
                >
                  Create identity
                </Button>
              </YStack>
            ) : null}
            <CompanionBar />
            {needsReply.length > 0 || nearbyPublic.length > 0 || hostingNudge.length > 0 ? (
              <YStack gap="$2">
                <Text
                  fontSize={12}
                  color={palette.muted}
                  textTransform="uppercase"
                  letterSpacing={0.6}
                >
                  For you
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <XStack gap="$2" paddingBottom="$1">
                    {needsReply.slice(0, 5).map((e) => (
                      <YStack
                        key={`reply-${e.coord}:${e.id}`}
                        width={180}
                        padding="$3"
                        gap="$1"
                        borderRadius={10}
                        borderWidth={1}
                        borderColor={palette.border}
                        backgroundColor={palette.canvas}
                        cursor="pointer"
                        pressStyle={{ opacity: 0.8 }}
                        onPress={() => openEvent(e)}
                      >
                        <Text fontSize={11} color={palette.muted} textTransform="uppercase">
                          Answer?
                        </Text>
                        <Text fontSize={14} fontWeight="600" color={palette.ink} numberOfLines={1}>
                          {e.title}
                        </Text>
                        <Text fontSize={12} color={palette.muted}>
                          {new Date(e.starts * 1000).toLocaleDateString(undefined, {
                            weekday: "short",
                            month: "short",
                            day: "numeric",
                          })}
                        </Text>
                      </YStack>
                    ))}
                    {hostingNudge.slice(0, 3).map((e) => (
                      <YStack
                        key={`host-${e.coord}:${e.id}`}
                        width={180}
                        padding="$3"
                        gap="$1"
                        borderRadius={10}
                        borderWidth={1}
                        borderColor={palette.border}
                        backgroundColor={palette.pastelBlue}
                        cursor="pointer"
                        pressStyle={{ opacity: 0.8 }}
                        onPress={() => openEvent(e)}
                      >
                        <Text fontSize={11} color={palette.pastelBlueInk} textTransform="uppercase">
                          Yours — invite?
                        </Text>
                        <Text fontSize={14} fontWeight="600" color={palette.ink} numberOfLines={1}>
                          {e.title}
                        </Text>
                        <Text fontSize={12} color={palette.pastelBlueInk}>
                          {new Date(e.starts * 1000).toLocaleDateString(undefined, {
                            weekday: "short",
                            month: "short",
                            day: "numeric",
                          })}
                          {" · thin RSVPs"}
                        </Text>
                      </YStack>
                    ))}
                    {nearbyPublic.map((x) => (
                      <YStack
                        key={`near-${x.event.coord}:${x.event.id}`}
                        width={180}
                        padding="$3"
                        gap="$1"
                        borderRadius={10}
                        borderWidth={1}
                        borderColor={palette.border}
                        backgroundColor={palette.canvas}
                        cursor="pointer"
                        pressStyle={{ opacity: 0.8 }}
                        onPress={() => openEvent(x.event)}
                      >
                        <Text fontSize={11} color={palette.muted} textTransform="uppercase">
                          {x.distKm !== null ? `${Math.round(x.distKm)} km away` : "Nearby"}
                        </Text>
                        <Text fontSize={14} fontWeight="600" color={palette.ink} numberOfLines={1}>
                          {x.event.title}
                        </Text>
                        <Text fontSize={12} color={palette.muted} numberOfLines={1}>
                          {x.circleName}
                        </Text>
                      </YStack>
                    ))}
                  </XStack>
                </ScrollView>
              </YStack>
            ) : null}
            <RangeCalendar
              mode={expanded ? "month" : "week"}
              anchor={anchor}
              selected={range}
              maxRangeDays={MAX_RANGE_DAYS}
              dots={dots}
              onSelect={setRange}
              onNavigate={setAnchor}
            />
            {all.length === 0 ? (
              <EmptyState
                title="Nothing on the map yet"
                hint={
                  identity === null
                    ? "Events appear here once you join a circle — open an invite link someone's sent you."
                    : "Create an event in a circle and it'll show up here — and on the map above."
                }
              />
            ) : (
              all.map((e) => (
                <EventCard
                  key={`${e.coord}:${e.id}`}
                  event={e}
                  accent={e.color ?? circleColor(e.coord)}
                  circleName={circles[e.coord]?.name || circles[e.coord]?.slug}
                  myStatus={myRsvp(e)}
                  going={rsvps[`${e.coord}:${e.id}`]?.filter((r) => r.status === "yes").length ?? 0}
                  onPress={() => openEvent(e)}
                />
              ))
            )}
            {Object.keys(publicCircles).length > 0 ? (
              <YStack gap="$2" paddingTop="$3">
                <Text
                  fontSize={12}
                  color={palette.muted}
                  textTransform="uppercase"
                  letterSpacing={0.6}
                >
                  Open circles on this server
                </Text>
                {deviceGeo !== null ? (
                  <XStack gap="$2" alignItems="center">
                    <Text fontSize={12} color={palette.muted} flex={1}>
                      within {radiusKm ?? 50} km of you
                    </Text>
                    {[25, 50, 200].map((r) => (
                      <Text
                        key={r}
                        fontSize={12}
                        fontWeight={(radiusKm ?? 50) === r ? "700" : "400"}
                        color={(radiusKm ?? 50) === r ? palette.ink : palette.muted}
                        cursor="pointer"
                        accessibilityLabel={`radius ${r}km`}
                        onPress={() => setRadiusKm(r)}
                      >
                        {r}km
                      </Text>
                    ))}
                  </XStack>
                ) : null}
                {Object.values(publicCircles)
                  .sort((a, b) => {
                    // anti-viral ranking (research/recommendation.md):
                    // soonest real activity first, nothing else — no
                    // engagement bait, no popularity feedback loops
                    const soonest = (coord: string) =>
                      Math.min(
                        ...(publicEvents[coord] ?? [])
                          .filter((e) => e.starts * 1000 > Date.now())
                          .map((e) => e.starts),
                        Infinity as number,
                      );
                    return soonest(a.coord) - soonest(b.coord);
                  })
                  .map((c) => {
                  const radius = radiusKm ?? 50;
                  const upcoming = (publicEvents[c.coord] ?? [])
                    .filter((e) => e.starts * 1000 > Date.now() - 86400000)
                    .filter((e) => {
                      // events without geo can't be bounded — show them;
                      // geo-tagged ones are limited to the radius when the
                      // device location is known
                      if (e.geo === undefined || deviceGeo === null) return true;
                      return haversineKm(deviceGeo, e.geo) <= radius;
                    })
                    .sort((a, b) => {
                      if (deviceGeo === null) return a.starts - b.starts;
                      const da = a.geo !== undefined ? haversineKm(deviceGeo, a.geo) : Infinity;
                      const db = b.geo !== undefined ? haversineKm(deviceGeo, b.geo) : Infinity;
                      return da - db || a.starts - b.starts;
                    });
                  return (
                    <YStack
                      key={c.coord}
                      gap="$2"
                      padding="$3"
                      borderRadius={10}
                      borderWidth={1}
                      borderColor={palette.border}
                      backgroundColor={palette.canvas}
                    >
                      <XStack justifyContent="space-between" alignItems="center">
                        <XStack gap="$2" alignItems="center" flex={1}>
                          <YStack
                            width={10}
                            height={10}
                            borderRadius={5}
                            backgroundColor={circleColor(c.coord)}
                          />
                          <Text fontSize={15} fontWeight="600" color={palette.ink} flex={1}>
                            {c.name || c.slug}
                          </Text>
                        </XStack>
                        <Button
                          size="$2"
                          borderRadius={6}
                          accessibilityLabel={`join ${c.name || c.slug}`}
                          backgroundColor={palette.ink}
                          color="#FFFFFF"
                          onPress={() => {
                            void joinPublicCircle(c.coord)
                              .then(() => notify(`Joined ${c.name || c.slug}`))
                              .catch(() => notify("Couldn't join right now"));
                          }}
                        >
                          Join
                        </Button>
                      </XStack>
                      {upcoming.slice(0, 3).map((e) => (
                        <XStack
                          key={`${e.coord}:${e.id}`}
                          gap="$2"
                          alignItems="center"
                          cursor="pointer"
                          pressStyle={{ opacity: 0.7 }}
                          onPress={() => openEvent(e)}
                        >
                          <Text fontSize={13} color={palette.ink} flex={1}>
                            {e.title}
                          </Text>
                          <Text fontSize={12} color={palette.muted}>
                            {new Date(e.starts * 1000).toLocaleDateString(undefined, {
                              month: "short",
                              day: "numeric",
                            })}
                          </Text>
                        </XStack>
                      ))}
                      {upcoming.length === 0 ? (
                        <Text fontSize={12} color={palette.muted}>
                          No upcoming events yet
                        </Text>
                      ) : null}
                    </YStack>
                  );
                })}
              </YStack>
            ) : null}
          </YStack>
        </ScrollView>
      </YStack>
    </YStack>
  );
};
