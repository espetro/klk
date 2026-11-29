// Member-facing agent activity (v0 spec §5 deferred item): what agents
// actually DID in this circle — posted events, set RSVPs, proposed
// changes — attributed to their delegator. Trust in the agentic surface
// comes from this being visible, not from the permission model alone.
import { useStore } from "@nanostores/react";
import { Text, XStack, YStack } from "tamagui";
import { $events, $rsvps, $suggestions, displayName } from "@klk/core";
import { palette, useMountEffect } from "@klk/ui";
import { useState } from "react";
import { useUrlFlag } from "./url-state.ts";

interface ActivityRow {
  key: string;
  agent: string; // acting agent pubkey
  delegator: string; // whose agent
  text: string;
  at: number; // best-effort ordering hint (0 = unknown)
}

export const AgentActivity = ({ coord }: { coord: string }) => {
  const [expanded, setExpanded] = useUrlFlag("agentlog");
  const events = useStore($events)[coord] ?? [];
  const rsvps = useStore($rsvps);
  const suggestions = useStore($suggestions);
  const [, tick] = useState(0);
  // names resolve async as profiles land — re-render once after mount
  useMountEffect(() => {
    const t = setTimeout(() => tick((n) => n + 1), 1500);
    return () => clearTimeout(t);
  });

  const rows: ActivityRow[] = [];
  for (const e of events) {
    if (e.delegatedBy !== undefined) {
      rows.push({
        key: `ev-${e.id}`,
        agent: e.pubkey,
        delegator: e.delegatedBy,
        text: `posted “${e.title}”`,
        at: e.starts,
      });
    }
  }
  for (const [key, list] of Object.entries(rsvps)) {
    if (!key.startsWith(`${coord}:`)) continue;
    for (const r of list) {
      if (r.delegatedBy !== undefined) {
        const ev = events.find((e) => e.id === r.eventId);
        rows.push({
          key: `rsvp-${r.eventId}-${r.pubkey}`,
          agent: r.pubkey,
          delegator: r.delegatedBy,
          text: `RSVPed ${r.status === "yes" ? "going" : r.status} to “${ev?.title ?? r.eventId}”`,
          at: 0,
        });
      }
    }
  }
  for (const [key, list] of Object.entries(suggestions)) {
    if (!key.startsWith(`${coord}:`)) continue;
    for (const sg of list) {
      if (sg.delegatedBy !== undefined) {
        const ev = events.find((e) => e.id === sg.eventId);
        rows.push({
          key: `sg-${sg.eventId}-${sg.pubkey}-${sg.suggestedAt}`,
          agent: sg.pubkey,
          delegator: sg.delegatedBy,
          text: `suggested a change to “${ev?.title ?? sg.eventId}”`,
          at: sg.suggestedAt,
        });
      }
    }
  }

  if (rows.length === 0) return null;

  return (
    <YStack gap="$2">
      <XStack
        justifyContent="space-between"
        alignItems="center"
        onPress={() => setExpanded(!expanded)}
        {...({ cursor: "pointer" } as object)}
      >
        <Text fontSize={15} fontWeight="600" color={palette.ink}>
          Agent activity
        </Text>
        <Text fontSize={13} color={palette.muted}>
          {expanded ? "Hide" : `${rows.length}`}
        </Text>
      </XStack>
      {expanded
        ? rows.map((r) => (
            <YStack
              key={r.key}
              gap="$1"
              padding="$3"
              borderWidth={1}
              borderColor={palette.border}
              borderRadius={8}
              backgroundColor={palette.surface}
            >
              <Text fontSize={13} color={palette.ink}>
                <Text fontWeight="600">{displayName(r.delegator)}</Text>
                {"'s agent "}
                {r.text}
              </Text>
              <Text fontSize={11} color={palette.muted} fontFamily="$mono">
                {r.agent.slice(0, 12)}… acting under a granted scope
              </Text>
            </YStack>
          ))
        : null}
    </YStack>
  );
};
