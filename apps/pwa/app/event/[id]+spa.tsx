import { useEffect, useState } from "react";
import { useStore } from "@nanostores/react";
import { useLocalSearchParams, useParams } from "one";
import { Button, Image, Text, XStack, YStack } from "tamagui";
import {
  $circles,
  $connected,
  $events,
  $identity,
  $rsvps,
  $suggestions,
  applySuggestion,
  displayName,
  inviteLinkFor,
  setRsvp,
  suggestChange,
} from "@klk/core";
import { draftSuggestion } from "@klk/ai";
import {
  AiAssistBox,
  EmptyState,
  EventForm,
  EventMap,
  Facepile,
  RsvpButtons,
  ShareActions,
  palette,
} from "@klk/ui";
import type { EventFormValues } from "@klk/ui";
import { assistState } from "../../src/assist.ts";
import { useUrlFlag } from "../../src/url-state.ts";
import { $bootState, createAndConnectDevice } from "../../src/boot.ts";
import { APP_ORIGIN, RELAY_URL } from "../../src/config.ts";
import { notify } from "../../src/notify";

const fmt = (ts: number) =>
  new Date(ts * 1000).toLocaleString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

export default function EventDetail() {
  const params = useParams<{ id: string }>();
  const search = useLocalSearchParams<{ coord: string }>();
  const eventId = decodeURIComponent(String(params.id ?? ""));
  const coord = decodeURIComponent(String(search.coord ?? ""));
  const event = (useStore($events)[coord] ?? []).find((e) => e.id === eventId);
  const circle = useStore($circles)[coord];
  const me = useStore($identity);
  const connected = useStore($connected);
  const rsvps = useStore($rsvps)[`${coord}:${eventId}`] ?? [];
  const suggestions = useStore($suggestions)[`${coord}:${eventId}`] ?? [];
  const bootState = useStore($bootState);
  const [suggesting, setSuggesting] = useUrlFlag("suggest");
  const [suggestDraft, setSuggestDraft] = useState<Partial<EventFormValues> | undefined>(undefined);
  const [suggestNonce, setSuggestNonce] = useState(0);
  // guest path: a non-member opening a guests-open event can't read it
  // over nostr (private-circle reads are member-only, correctly) — the
  // relay's permalink endpoint serves exactly the events hosts opened
  const [guestEvent, setGuestEvent] = useState<import("@klk/core").CalendarEvent | null>(null);
  const [guestRsvpDone, setGuestRsvpDone] = useState(false);
  useEffect(() => {
    if (event !== undefined || circle !== undefined) return;
    const parts = coord.split(":");
    if (parts.length !== 3) return;
    const base = RELAY_URL.replace(/^ws/, "http");
    void fetch(`${base}/api/event/${parts[1]}/${parts[2]}/${encodeURIComponent(eventId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((ev) => {
        if (ev === null || typeof ev !== "object") return;
        const tags = (ev as { tags?: string[][] }).tags ?? [];
        const tag = (n: string) => tags.find((t) => t[0] === n)?.[1];
        const content = (ev as { content?: string }).content ?? "";
        const ge: import("@klk/core").CalendarEvent = {
          id: eventId,
          coord,
          pubkey: (ev as { pubkey?: string }).pubkey ?? "",
          title: tag("title") ?? "",
          starts: Number(tag("start") ?? 0),
          summary: content,
          eventId: (ev as { id?: string }).id ?? "",
        };
        const end = tag("end");
        if (end !== undefined) ge.ends = Number(end);
        const loc = tag("location");
        if (loc !== undefined) ge.location = loc;
        const img = tag("image");
        if (img !== undefined) ge.image = img;
        const col = tag("color");
        if (col !== undefined) ge.color = col;
        if (tag("guests") === "open") ge.guestsOpen = true;
        setGuestEvent(ge);
      })
      .catch(() => {});
  }, [event, circle, coord, eventId]);

  const shown = event ?? guestEvent;
  if (shown === null || shown === undefined) {
    return (
      <YStack paddingTop="$6">
        <EmptyState
          title={bootState === "ready" ? "Event not found" : "Syncing…"}
          hint={bootState === "ready" ? "It may still be syncing." : "Restoring circle data."}
        />
      </YStack>
    );
  }
  const isGuestView = event === undefined;

  const mine = rsvps.find((r) => r.pubkey === me?.pubkey);
  const going = rsvps.filter((r) => r.status === "yes").length;
  // tier unknown (circle still loading) means no transport at all — never
  // fall back to hosted, or sealed plaintext could reach the relay proxy
  const suggestAssist =
    circle === undefined
      ? { transport: null, sealedNotice: false }
      : assistState(me, coord, circle.tier);

  return (
    <YStack gap="$4" paddingTop="$6">
      {shown.image !== undefined ? (
        <Image
          source={{ uri: shown.image }}
          width="100%"
          height={180}
          borderRadius={12}
          objectFit="cover"
        />
      ) : null}
      <YStack gap="$1">
        <Text fontSize={13} color={palette.muted} textTransform="uppercase" letterSpacing={0.6}>
          {circle?.name ?? coord.split(":")[2] ?? ""}
        </Text>
        <Text fontSize={26} fontWeight="700" color={palette.ink} letterSpacing={-0.4}>
          {shown.title}
        </Text>
        {shown.delegatedBy !== undefined ? (
          <Text fontSize={12} color={palette.muted}>
            agent · via {displayName(shown.delegatedBy)}
          </Text>
        ) : null}
      </YStack>
      <YStack gap="$1.5">
        <Text fontSize={15} color={(shown.color ?? palette.ink) as never} fontWeight={shown.color !== undefined ? "600" : undefined}>
          {fmt(shown.starts)}
          {shown.ends !== undefined ? ` — ${fmt(shown.ends)}` : ""}
        </Text>
        {shown.location !== undefined ? (
          <Text fontSize={15} color={palette.muted}>
            {shown.location}
          </Text>
        ) : null}
        <XStack gap="$2" alignItems="center">
          <Facepile
            pubkeys={rsvps.filter((r) => r.status === "yes").map((r) => r.pubkey)}
            names={displayName}
          />
          <Text fontSize={13} color={palette.muted}>
            {going} going
          </Text>
        </XStack>
      </YStack>
      <YStack gap="$2" padding="$3" borderWidth={1} borderColor={(shown.color ?? palette.border) as never} borderRadius={10} backgroundColor={palette.surface}>
        <Text fontSize={13} color={palette.muted}>
          Your RSVP
        </Text>
        {me === null ? (
          <Button
            borderRadius={6}
            backgroundColor={palette.ink}
            color="#FFFFFF"
            onPress={() => void createAndConnectDevice()}
          >
            Tap to RSVP — no account needed
          </Button>
        ) : me !== null ? (
          <RsvpButtons
            {...(mine !== undefined ? { current: mine.status } : {})}
            onSelect={(s) => {
              void setRsvp(coord, shown.id, s).then(() =>
                notify(
                  s === "yes"
                    ? "You're in — see you there"
                    : s === "maybe"
                      ? "Marked maybe"
                      : "Marked as can't go",
                ),
              );
            }}
          />
        ) : (
          <Text fontSize={14} color={palette.muted}>
            Connecting…
          </Text>
        )}
      </YStack>

      {shown.geo !== undefined ? <EventMap events={[shown]} /> : null}
      {shown.summary !== "" ? (
        <Text fontSize={15} color={palette.ink} lineHeight={22}>
          {shown.summary}
        </Text>
      ) : null}
      {circle !== undefined && shown.guestsOpen === true ? (
        // guests-open events: the event deep link IS the shareable —
        // recipients see the event and RSVP without joining anything
        <ShareActions
          url={`${APP_ORIGIN}/event/${shown.id}`}
          title={shown.title}
          text={`${shown.title} — open to guests, no account needed`}
          onCopied={notify}
        />
      ) : null}
      {circle !== undefined ? (
        <ShareActions
          url={inviteLinkFor(circle, APP_ORIGIN)}
          title={circle.name !== "" ? circle.name : shown.title}
          text={`Join ${circle.name !== "" ? circle.name : "the circle"} to see the plan and RSVP`}
          onCopied={notify}
        />
      ) : null}

      {shown.suggestable === true && connected && me !== null && me.pubkey !== shown.pubkey ? (
        suggesting ? (
          <YStack gap="$2">
            <Text fontSize={15} fontWeight="600" color={palette.ink}>
              Suggest a change
            </Text>
            <AiAssistBox
              available={suggestAssist.transport !== null}
              sealedNotice={suggestAssist.sealedNotice}
              placeholder="make it an hour later so everyone can make it after work"
              submitLabel="Draft the change"
              onRun={async (text) => {
                if (suggestAssist.transport === null) return;
                const result = await draftSuggestion(suggestAssist.transport, text, shown);
                if (result === null) {
                  throw new Error("Couldn't make sense of that — say what should change");
                }
                // the form's summary field is what ships as the note to
                // the organiser in this flow
                const merged: Partial<EventFormValues> = {
                  ...(result.title !== undefined ? { title: result.title } : {}),
                  ...(result.starts !== undefined ? { starts: result.starts } : {}),
                  ...(result.ends !== undefined ? { ends: result.ends } : {}),
                  ...(result.location !== undefined ? { location: result.location } : {}),
                  ...(result.note !== undefined ? { summary: result.note } : {}),
                };
                setSuggestDraft(merged);
                setSuggestNonce((n) => n + 1);
                notify("Draft filled — check it before sending");
              }}
            />
            <EventForm
              hideSuggestable
              submitLabel="Send suggestion"
              draft={suggestDraft}
              draftNonce={suggestNonce}
              initial={{
                title: shown.title,
                starts: shown.starts,
                ...(shown.ends !== undefined ? { ends: shown.ends } : {}),
                ...(shown.location !== undefined ? { location: shown.location } : {}),
                ...(shown.geo !== undefined ? { geo: shown.geo } : {}),
              }}
              onSubmit={(v) => {
                void suggestChange({
                  coord,
                  eventId: shown.id,
                  title: v.title,
                  starts: v.starts,
                  ...(v.ends !== undefined ? { ends: v.ends } : {}),
                  ...(v.location !== undefined ? { location: v.location } : {}),
                  ...(v.geo !== undefined ? { geo: v.geo } : {}),
                  ...(v.summary !== undefined ? { note: v.summary } : {}),
                }).then(() => {
                  setSuggesting(false);
                  setSuggestDraft(undefined);
                  notify("Suggestion sent to the organizer");
                });
              }}
            />
          </YStack>
        ) : (
          <Button
            borderRadius={6}
            borderWidth={1}
            borderColor={palette.border}
            backgroundColor={palette.surface}
            color={palette.ink}
            onPress={() => setSuggesting(true)}
          >
            Suggest a change
          </Button>
        )
      ) : null}

      {me?.pubkey === shown.pubkey && suggestions.length > 0 ? (
        <YStack gap="$2" paddingTop="$2">
          <Text fontSize={13} color={palette.muted}>
            Suggestions
          </Text>
          {suggestions.map((s) => (
            <XStack
              key={`${s.pubkey}:${s.suggestedAt}`}
              borderWidth={1}
              borderColor={palette.border}
              borderRadius={8}
              padding="$3"
              gap="$3"
              alignItems="center"
              backgroundColor={palette.surface}
            >
              <YStack flex={1} gap={2}>
                <Text fontSize={14} fontWeight="500" color={palette.ink}>
                  {s.title ?? shown.title}
                  {s.delegatedBy !== undefined ? " · agent" : ""}
                </Text>
                <Text fontSize={12} color={palette.muted}>
                  {fmt(s.starts ?? shown.starts)}
                  {s.location !== undefined ? ` · ${s.location}` : ""}
                </Text>
                {s.note !== undefined ? (
                  <Text fontSize={12} color={palette.muted}>
                    “{s.note}”
                  </Text>
                ) : null}
              </YStack>
              <Button
                size="$3"
                borderRadius={6}
                backgroundColor={palette.ink}
                color="#FFF"
                onPress={() => {
                  void applySuggestion(shown, s).then(() => notify("Event updated"));
                }}
              >
                Apply
              </Button>
            </XStack>
          ))}
        </YStack>
      ) : null}
    </YStack>
  );
}
