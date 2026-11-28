// Relay settings row: shows the effective relay + connection state, and
// makes the multi-relay override user-visible — change it (another
// region's server, a self-host) or clear an override adopted from an
// invite. Changing reloads so every store reconnects cleanly.
import { useState } from "react";
import { useStore } from "@nanostores/react";
import { Button, Input, Text, XStack, YStack } from "tamagui";
import { $connected } from "@klk/core";
import { palette } from "@klk/ui";
import { RELAY_URL, relayOverride, setRelayOverride } from "./config.ts";

export function RelaySettings() {
  const connected = useStore($connected);
  const override = relayOverride();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  const apply = (url: string | null) => {
    setRelayOverride(url);
    if (typeof location !== "undefined") location.reload();
  };

  return (
    <YStack gap="$2">
      <XStack gap="$2" alignItems="center">
        <YStack
          width={8}
          height={8}
          borderRadius={4}
          backgroundColor={connected ? "#346538" : "#9F2F2D"}
        />
        <Text fontSize={13} color={palette.muted} flex={1}>
          {connected ? "Connected" : "Disconnected"} · {RELAY_URL}
          {override !== null ? " (override)" : ""}
        </Text>
        <Button
          size="$2"
          borderWidth={1}
          borderColor={palette.border}
          color={palette.ink}
          onPress={() => {
            setDraft(override ?? "");
            setEditing((e) => !e);
          }}
        >
          {editing ? "Close" : "Change"}
        </Button>
      </XStack>
      {editing ? (
        <YStack gap="$2">
          <Input
            value={draft}
            onChangeText={setDraft}
            placeholder="wss://relay.example.com"
            autoCapitalize="none"
            borderColor={palette.border}
            backgroundColor={palette.canvas}
          />
          <XStack gap="$2">
            <Button
              flex={1}
              size="$3"
              backgroundColor={palette.ink}
              color="#FFFFFF"
              disabled={!/^wss?:\/\/.+/.test(draft.trim())}
              onPress={() => apply(draft.trim())}
            >
              Use this relay
            </Button>
            {override !== null ? (
              <Button
                flex={1}
                size="$3"
                borderWidth={1}
                borderColor={palette.border}
                color={palette.ink}
                onPress={() => apply(null)}
              >
                Clear override
              </Button>
            ) : null}
          </XStack>
        </YStack>
      ) : null}
    </YStack>
  );
}
