import { useState } from "react";
import { useStore } from "@nanostores/react";
import { Field as FormField, handleSubmit, useForm } from "@formisch/react";
import * as v from "valibot";
import { useRouter } from "one";
import { Button, Input, Text, XStack, YStack } from "tamagui";
import { $connected, $identity, createCircle } from "@klk/core";
import { Field, palette } from "@klk/ui";
import type { CircleTier } from "@klk/proto";
import { createAndConnect } from "../../src/boot.ts";
import { notify } from "../../src/notify";

const circleSchema = v.object({
  name: v.pipe(v.string(), v.trim(), v.minLength(1, "Name your circle")),
  tier: v.picklist(["hosted", "sealed"]),
  visibility: v.picklist(["private", "public"]),
});

export default function NewCircle() {
  const form = useForm({ schema: circleSchema, initialInput: { name: "", tier: "hosted", visibility: "private" } });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const connected = useStore($connected);
  const me = useStore($identity);
  const router = useRouter();

  if (me === null) {
    return (
      <YStack gap="$4" paddingTop="$6">
        <Text fontSize={26} fontWeight="700" color={palette.ink} letterSpacing={-0.4}>
          New circle
        </Text>
        <Text fontSize={15} color={palette.muted} lineHeight={22}>
          Circles live on your identity — create one to organize plans. Your device will offer to
          save a passkey; that's the whole signup.
        </Text>
        <Button
          backgroundColor={palette.ink}
          color="#FFFFFF"
          borderRadius={6}
          onPress={() => void createAndConnect()}
        >
          Create identity
        </Button>
      </YStack>
    );
  }

  const submit = handleSubmit(form, async (output) => {
    setBusy(true);
    setErr(undefined);
    try {
      // sealed circles are invite-only by construction — public+sealed is a contradiction
      const vis = output.tier === "sealed" ? "private" : output.visibility;
      const c = await createCircle(output.name, output.tier as CircleTier, vis);
      notify("Circle created — share the invite link");
      router.replace(`/circle/${encodeURIComponent(c.coord)}` as never);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  });

  return (
    <YStack gap="$5" paddingTop="$6">
      <Text fontSize={26} fontWeight="700" color={palette.ink} letterSpacing={-0.4}>
        New circle
      </Text>
      <FormField of={form} path={["name"]}>
        {(field) => (
          <Field label="Name">
            <Input
              value={(field.input as string | undefined) ?? ""}
              onChangeText={field.onChange}
              placeholder="Weekend crew"
              borderColor={field.errors !== null ? "#9F2F2D" : palette.border}
              backgroundColor={palette.surface}
            />
            {field.errors !== null ? (
              <Text fontSize={12} color="#9F2F2D">
                {field.errors[0]}
              </Text>
            ) : null}
          </Field>
        )}
      </FormField>
      <FormField of={form} path={["tier"]}>
        {(tierField) => {
          const tier = (tierField.input as CircleTier | undefined) ?? "hosted";
          return (
            <>
              <Field label="Privacy">
                <XStack gap="$2">
                  {(["hosted", "sealed"] as const).map((t) => {
                    const active = tier === t;
                    return (
                      <Button
                        key={t}
                        flex={1}
                        borderRadius={6}
                        backgroundColor={active ? palette.ink : palette.surface}
                        borderWidth={1}
                        borderColor={active ? palette.ink : palette.border}
                        color={active ? "#FFFFFF" : palette.ink}
                        onPress={() => tierField.onChange(t)}
                      >
                        {t === "hosted" ? "Hosted" : "Sealed"}
                      </Button>
                    );
                  })}
                </XStack>
              </Field>
              <Text fontSize={13} color={palette.muted} lineHeight={19}>
                {tier === "sealed"
                  ? "Locked end-to-end — only users' devices can read what's inside. Agents and calendar sync can't help here."
                  : "The relay can read this circle — that's what lets agents and calendar sync work."}
              </Text>
            </>
          );
        }}
      </FormField>
      <FormField of={form} path={["visibility"]}>
        {(visField) => {
          const vis = (visField.input as "private" | "public" | undefined) ?? "private";
          return (
            <>
              <Field label="Who can join">
                <XStack gap="$2">
                  {(["private", "public"] as const).map((vv) => {
                    const active = vis === vv;
                    return (
                      <Button
                        key={vv}
                        flex={1}
                        borderRadius={6}
                        accessibilityLabel={`visibility ${vv}`}
                        backgroundColor={active ? palette.ink : palette.surface}
                        borderWidth={1}
                        borderColor={active ? palette.ink : palette.border}
                        color={active ? "#FFFFFF" : palette.ink}
                        onPress={() => visField.onChange(vv)}
                      >
                        {vv === "private" ? "Invite only" : "Public"}
                      </Button>
                    );
                  })}
                </XStack>
              </Field>
              <Text fontSize={13} color={palette.muted} lineHeight={19}>
                {vis === "public"
                  ? "Anyone who finds this circle can join, post events, and RSVP — no invite needed. Good for communities and meetups."
                  : "Only people with the invite link can join."}
              </Text>
            </>
          );
        }}
      </FormField>
      <Button
        backgroundColor={palette.ink}
        color="#FFFFFF"
        borderRadius={6}
        disabled={busy || !connected}
        opacity={busy || !connected ? 0.6 : 1}
        onPress={() => void submit()}
      >
        {connected ? "Create circle" : "Connecting…"}
      </Button>
      {err !== undefined ? (
        <Text fontSize={13} color="#9F2F2D">
          {err}
        </Text>
      ) : null}
    </YStack>
  );
}
