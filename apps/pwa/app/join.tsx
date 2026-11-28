// Invite intake: /join#<payload>. Secrets live in the fragment — never sent
// to the server. Joins the circle then redirects to it.
import { useState } from "react";
import { useStore } from "@nanostores/react";
import { useRouter } from "one";
import { Button, Spinner, Text, XStack, YStack } from "tamagui";
import { $connected, $identity, joinCircle } from "@klk/core";
import { palette, useMountEffect } from "@klk/ui";
import { createAndConnect, createAndConnectDevice } from "../src/boot.ts";
import { RELAY_URL, setRelayOverride } from "../src/config.ts";
import { notify } from "../src/notify";

export default function Join() {
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  const me = useStore($identity);
  const router = useRouter();

  useMountEffect(function consumeInvite() {
    // the payload is pure base64url — drop anything else (pasted
    // whitespace, router-injected fragments) instead of failing to parse
    const frag = location.hash.slice(1).replaceAll(/[^A-Za-z0-9_-]/g, "");
    if (frag === "") {
      setErr("This invite link is missing its payload.");
      return;
    }
    // multi-relay fabric: the invite says where the circle lives. Adopt it
    // before anything connects — one reload, guarded against loops.
    try {
      const payload = JSON.parse(
        new TextDecoder().decode(
          Uint8Array.from(atob(frag.replaceAll("-", "+").replaceAll("_", "/")), (c) =>
            c.charCodeAt(0),
          ),
        ),
      ) as { r?: string };
      if (
        typeof payload.r === "string" &&
        payload.r !== RELAY_URL &&
        sessionStorage.getItem("klk.relay.adopted") !== payload.r
      ) {
        sessionStorage.setItem("klk.relay.adopted", payload.r);
        setRelayOverride(payload.r);
        location.reload();
        return;
      }
    } catch {
      // malformed payload — the join itself reports the failure honestly
    }
    // guests hold at the CTA until identity exists — join fires the
    // moment one is created (or was already stored).
    let done = false;
    const attempt = () => {
      if (done) return;
      if ($identity.get() === null) return;
      // connect() publishes the identity before the relay socket is up —
      // joining into a dead socket throws, so wait for the live connection.
      if (!$connected.get()) return;
      done = true;
      joinCircle(`#${frag}`)
        .then((c) => {
          notify("You're in — welcome to the circle");
          router.replace(`/circle/${encodeURIComponent(c.coord)}` as never);
        })
        .catch(() => {
          done = false;
          setErr("Couldn't open this invite — the link may be incomplete.");
        });
    };
    const stopId = $identity.subscribe(attempt);
    const stopConn = $connected.subscribe(attempt);
    return () => {
      done = true;
      stopId();
      stopConn();
    };
  });

  const create = () => {
    setBusy(true);
    createAndConnect().catch((e) => {
      setBusy(false);
      setErr(e instanceof Error ? e.message : String(e));
    });
  };

  const joinInstantly = () => {
    setBusy(true);
    createAndConnectDevice().catch((e) => {
      setBusy(false);
      setErr(e instanceof Error ? e.message : String(e));
    });
  };

  return (
    <YStack flex={1} justifyContent="center" alignItems="center" gap="$4" paddingVertical="$8">
      {err !== undefined ? (
        <XStack gap="$3" alignItems="center">
          <Text fontSize={14} color="#9F2F2D" textAlign="center">
            {err}
          </Text>
          <Button
            size="$3"
            borderWidth={1}
            borderColor={palette.border}
            color={palette.ink}
            onPress={() => location.reload()}
          >
            Try again
          </Button>
        </XStack>
      ) : me === null ? (
        <>
          <Text fontSize={20} fontWeight="600" color={palette.ink}>
            You're invited
          </Text>
          <Text fontSize={14} color={palette.muted} textAlign="center" maxWidth={320}>
            No account needed — your identity stays on this device.
          </Text>
          <Button backgroundColor={palette.ink} color="white" disabled={busy} onPress={joinInstantly}>
            {busy ? "Joining…" : "Join instantly"}
          </Button>
          <Button
            size="$3"
            borderWidth={1}
            borderColor={palette.border}
            color={palette.ink}
            disabled={busy}
            onPress={create}
          >
            Use a passkey instead
          </Button>
        </>
      ) : (
        <>
          <Spinner size="large" color={palette.muted} />
          <Text fontSize={14} color={palette.muted}>
            Joining circle…
          </Text>
        </>
      )}
    </YStack>
  );
}
