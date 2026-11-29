import { useState } from "react";
import { useStore } from "@nanostores/react";
import { useParams, useRouter } from "one";
import { Share } from "react-native";
import { Button, Text, XStack, YStack } from "tamagui";
import {
  $circles,
  $connected,
  $events,
  $identity,
  $rsvps,
  $suggestions,
  circleColor,
  displayName,
  inviteLinkFor,
  storage,
} from "@klk/core";
import { recapCircle } from "@klk/ai";
import { Badge, EmptyState, EventCard, EventMap, RecapCard, ShareActions, palette } from "@klk/ui";
import { AgentPanel } from "../../src/agent-panel.tsx";
import { AgentActivity } from "../../src/agent-activity.tsx";
import { assistState } from "../../src/assist.ts";
import { $bootState } from "../../src/boot.ts";
import { API_ORIGIN, APP_ORIGIN } from "../../src/config.ts";
import { notify } from "../../src/notify";

export default function CircleDetail() {
  const params = useParams<{ coord: string }>();
  const coord = decodeURIComponent(String(params.coord ?? ""));
  const circle = useStore($circles)[coord];
  const events = useStore($events)[coord] ?? [];
  const rsvps = useStore($rsvps);
  const suggestions = useStore($suggestions);
  const me = useStore($identity);
  const connected = useStore($connected);
  const bootState = useStore($bootState);
  const router = useRouter();
  // agent-capability intro — shown once after the user's first successful
  // flow (join/create lands here), then dismissed for good
  const [showAgentHint, setShowAgentHint] = useState(() => {
    try {
      return storage.getItem("klk.seen.agenthint") !== "1";
    } catch {
      return false;
    }
  });
  const dismissAgentHint = () => {
    try {
      storage.setItem("klk.seen.agenthint", "1");
    } catch {
      /* private mode */
    }
    setShowAgentHint(false);
  };

  if (circle === undefined) {
    return (
      <YStack paddingTop="$6">
        <EmptyState
          title={bootState === "ready" ? "Circle not found" : "Syncing…"}
          hint={
            bootState === "ready"
              ? "It may still be syncing, or the invite didn't complete."
              : "Restoring your circles."
          }
        />
      </YStack>
    );
  }

  // hosted circles expose a calendar feed the relay can render — the
  // invite secret is the feed's read capability, same trust as the link.
  // webcal:// asks the OS to subscribe the default calendar app.
  const copyFeed = async () => {
    const url = `${API_ORIGIN}/ics/${circle.owner}/${circle.slug}?invite=${encodeURIComponent(circle.inviteSecret)}`;
    const webcal = url.replace(/^https?/, "webcal");
    if (typeof navigator !== "undefined" && "clipboard" in navigator) {
      await navigator.clipboard.writeText(webcal);
      notify("Calendar feed copied — paste it in your calendar app");
    } else {
      // native: no clipboard dep — hand the feed URL to the share sheet
      void Share.share({ message: webcal });
    }
  };

  // already sorted by start time (see core client ingest)
  const upcoming = events;
  const assist = assistState(me, coord, circle.tier);

  const generateRecap = async (): Promise<string> => {
    if (assist.transport === null) throw new Error("AI isn't available here");
    const now = Math.floor(Date.now() / 1000);
    const input = upcoming
      .filter((e) => e.starts >= now - 86400)
      .slice(0, 10)
      .map((e) => {
        const key = `${coord}:${e.id}`;
        return {
          title: e.title,
          starts: e.starts,
          ...(e.location !== undefined ? { location: e.location } : {}),
          going: (rsvps[key] ?? []).filter((r) => r.status === "yes").length,
          maybe: (rsvps[key] ?? []).filter((r) => r.status === "maybe").length,
          openSuggestions: (suggestions[key] ?? []).length,
        };
      });
    return recapCircle(assist.transport, circle.name !== "" ? circle.name : circle.slug, input);
  };

  return (
    <YStack gap="$4" paddingTop="$6">
      <XStack justifyContent="space-between" alignItems="center">
        <YStack gap="$1">
          <Text fontSize={26} fontWeight="700" color={palette.ink} letterSpacing={-0.4}>
            {circle.name !== "" ? circle.name : circle.slug}
          </Text>
          <Text fontSize={13} color={palette.muted}>
            {circle.members.length === 1
              ? "Just you — share the invite to connect"
              : `${circle.members.length} users`}
          </Text>
          <XStack gap="$2" flexWrap="wrap">
            {circle.members.map((m) => (
              <Text
                key={m}
                fontSize={12}
                color={palette.muted}
                backgroundColor={palette.canvas}
                borderWidth={1}
                borderColor={palette.border}
                paddingHorizontal={8}
                paddingVertical={2}
                borderRadius={10}
              >
                {m === me?.pubkey ? "you" : displayName(m)}
              </Text>
            ))}
          </XStack>
        </YStack>
        <Badge
          label={circle.tier === "sealed" ? "Sealed" : "Hosted"}
          tone={circle.tier === "sealed" ? "blue" : "green"}
        />
      </XStack>

      {showAgentHint ? (
        <YStack
          borderWidth={1}
          borderColor={palette.border}
          borderRadius={10}
          padding="$3"
          gap="$1"
          backgroundColor={palette.canvas}
        >
          <XStack justifyContent="space-between" alignItems="center">
            <Text fontSize={13} fontWeight="600" color={palette.ink}>
              Bring your agent
            </Text>
            <Text fontSize={12} color={palette.muted} cursor="pointer" onPress={dismissAgentHint}>
              Dismiss
            </Text>
          </XStack>
          <Text fontSize={12} color={palette.muted} lineHeight={17}>
            Pinya is built for agents too — yours can RSVP, post events and keep plans updated on
            your behalf. Scoped permissions only; you approve what it can do.
          </Text>
        </YStack>
      ) : null}

      <ShareActions
        url={inviteLinkFor(circle, APP_ORIGIN)}
        title={`Join ${circle.name !== "" ? circle.name : circle.slug} on Pinya`}
        text="You're invited to my circle — tap to join"
        onCopied={notify}
      />
      {circle.tier === "hosted" ? (
        <Button
          borderRadius={6}
          borderWidth={1}
          borderColor={palette.border}
          backgroundColor={palette.surface}
          color={palette.ink}
          onPress={() => void copyFeed()}
        >
          Add to your calendar
        </Button>
      ) : null}

      <RecapCard
        available={assist.transport !== null}
        sealedNotice={assist.sealedNotice}
        onGenerate={generateRecap}
      />

      {me !== null ? <AgentPanel coord={coord} tier={circle.tier} connected={connected} /> : null}
      <AgentActivity coord={coord} />

      <XStack justifyContent="space-between" alignItems="baseline">
        <Text fontSize={17} fontWeight="600" color={palette.ink}>
          Events
        </Text>
        <Button
          size="$3"
          chromeless
          color={palette.ink}
          onPress={() => router.push(`/event/new?coord=${encodeURIComponent(coord)}` as never)}
        >
          + New event
        </Button>
      </XStack>

      {events.some((e) => e.geo !== undefined) ? <EventMap events={events} /> : null}

      {upcoming.length === 0 ? (
        <EmptyState title="No events yet" hint="Post the first one for this circle." />
      ) : (
        <YStack gap="$3">
          {upcoming.map((e) => (
            <EventCard
              key={e.id}
              event={e}
              accent={e.color ?? circleColor(e.coord)}
              myStatus={
                me === null
                  ? undefined
                  : (rsvps[`${coord}:${e.id}`] ?? []).find((r) => r.pubkey === me.pubkey)?.status
              }
              going={(rsvps[`${coord}:${e.id}`] ?? []).filter((r) => r.status === "yes").length}
              onPress={() =>
                router.push(
                  `/event/${encodeURIComponent(e.id)}?coord=${encodeURIComponent(coord)}` as never,
                )
              }
            />
          ))}
        </YStack>
      )}
    </YStack>
  );
}
