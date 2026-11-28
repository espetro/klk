// App chrome: mobile-first single column + bottom tab bar (spec §3.2).
import type { ReactNode } from "react";
import { useStore } from "@nanostores/react";
import { Link } from "one";
import { Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text, XStack, YStack } from "tamagui";
import { $connected, $outboxCount } from "@klk/core";
import { palette, useMountEffect } from "@klk/ui";
import { boot } from "./boot.ts";

const Tab = ({ href, label }: { href: string; label: string }) => (
  <YStack flex={1}>
    <Link href={href as never}>
      <YStack alignItems="center" paddingVertical="$2">
        <Text fontSize={13} color={palette.ink}>
          {label}
        </Text>
      </YStack>
    </Link>
  </YStack>
);

/** Offline / pending-sync strip — sits above the content so the
 * local-first behavior is visible instead of silent. */
const SyncBadge = () => {
  const connected = useStore($connected);
  const pending = useStore($outboxCount);
  if (connected && pending === 0) return null;
  return (
    <XStack
      backgroundColor={palette.surface}
      borderBottomWidth={1}
      borderBottomColor={palette.border}
      paddingVertical="$1.5"
      paddingHorizontal="$4"
      justifyContent="center"
      gap="$2"
    >
      <Text fontSize={12} color={palette.muted}>
        {connected
          ? `Syncing ${pending} offline ${pending === 1 ? "write" : "writes"}…`
          : pending > 0
            ? `Offline — ${pending} ${pending === 1 ? "write" : "writes"} will sync when the relay is back`
            : "Offline — reading from this device's cache"}
      </Text>
    </XStack>
  );
};

export const AppShell = ({ children }: { children: ReactNode }) => {
  const insets = useSafeAreaInsets();
  // boot() is idempotent and must run on every document realm — fresh
  // loads of any route (F5, deep links, invite links) mount this shell.
  useMountEffect(function bootShell() {
    void boot();
  });
  return (
    <YStack
      flex={1}
      backgroundColor={palette.canvas}
      paddingTop={insets.top}
      {...(Platform.OS === "web" ? { height: "100vh", overflow: "hidden" } : {})}
    >
      <SyncBadge />
      <YStack
        flex={1}
        width="100%"
        maxWidth={520}
        alignSelf="center"
        paddingHorizontal="$4"
        paddingBottom={72 + insets.bottom}
        // web: the document itself doesn't scroll (root containers pin
        // height to the viewport), so the content column is the scroll
        // region — long forms stay reachable above the fixed tab bar
        {...(Platform.OS === "web" ? { overflowY: "auto" as never } : {})}
      >
        {children}
      </YStack>
      <XStack
        position={Platform.OS === "web" ? "fixed" : "absolute"}
        bottom={0}
        left={0}
        right={0}
        height={56 + insets.bottom}
        paddingBottom={insets.bottom}
        backgroundColor={palette.surface}
        borderTopWidth={1}
        borderTopColor={palette.border}
        justifyContent="space-around"
        alignItems="center"
      >
        <Tab href="/" label="Discover" />
        <Tab href="/circles" label="Circles" />
        <Tab href="/circle/new" label="New" />
        <Tab href="/profile" label="Profile" />
      </XStack>
    </YStack>
  );
};
