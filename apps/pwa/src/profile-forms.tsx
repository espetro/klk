// formisch+valibot forms for the profile screen — extracted so
// profile.tsx stays layout-only. Semantics preserved from the hand-rolled
// versions: publishing sends only fields that differ from their initial
// values (so clearing a field writes the empty value, untouched fields
// keep the relay-side one).
import { useState } from "react";
import { Field as FormField, getInput, handleSubmit, useForm } from "@formisch/react";
import { Button, Input, Text, XStack, YStack } from "tamagui";
import * as v from "valibot";
import { publishProfile } from "@klk/core";
import type { Profile } from "@klk/core";
import { probeModels, saveAiSettings } from "@klk/ai";
import { Field, lookupCity, palette } from "@klk/ui";
import { notify } from "./notify";

const profileSchema = v.object({
  name: v.pipe(
    v.string(),
    v.transform((s) => s.trim()),
  ),
  username: v.pipe(
    v.string(),
    v.transform((s) => s.trim()),
  ),
  city: v.pipe(
    v.string(),
    v.transform((s) => s.trim()),
  ),
});

export const ProfileIdentityForm = ({ mine }: { mine: Profile | undefined }) => {
  const form = useForm({
    schema: profileSchema,
    initialInput: {
      name: mine?.name ?? "",
      username: mine?.username ?? "",
      city: mine?.city ?? "",
    },
  });
  const [busy, setBusy] = useState(false);

  const save = handleSubmit(form, async (output) => {
    setBusy(true);
    try {
      const diff: { name?: string; username?: string; city?: string } = {};
      if (output.name !== (mine?.name ?? "")) diff.name = output.name;
      if (output.username !== (mine?.username ?? "")) diff.username = output.username;
      if (output.city !== (mine?.city ?? "")) diff.city = output.city;
      await publishProfile(diff);
      notify("Profile saved");
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  });

  const inputProps = {
    borderColor: palette.border,
    backgroundColor: palette.surface,
  } as const;

  return (
    <YStack gap="$3">
      <FormField of={form} path={["name"]}>
        {(field) => (
          <Field label="Name">
            <Input
              value={(field.input as string | undefined) ?? ""}
              onChangeText={field.onChange}
              placeholder="How friends know you"
              {...inputProps}
            />
          </Field>
        )}
      </FormField>
      <FormField of={form} path={["username"]}>
        {(field) => (
          <Field label="Username">
            <Input
              value={(field.input as string | undefined) ?? ""}
              onChangeText={field.onChange}
              autoCapitalize="none"
              {...inputProps}
            />
          </Field>
        )}
      </FormField>
      <FormField of={form} path={["city"]}>
        {(field) => (
          <Field label="City">
            <XStack gap="$2">
              <Input
                flex={1}
                value={(field.input as string | undefined) ?? ""}
                onChangeText={field.onChange}
                placeholder="Barcelona"
                {...inputProps}
              />
              <Button
                size="$3"
                borderRadius={6}
                borderWidth={1}
                borderColor={palette.border}
                backgroundColor={palette.surface}
                color={palette.ink}
                onPress={() => {
                  if (!("geolocation" in navigator)) return;
                  navigator.geolocation.getCurrentPosition(
                    (pos) => {
                      void lookupCity(pos.coords.latitude, pos.coords.longitude).then((c) => {
                        if (c !== null) field.onChange(c);
                        else notify("Couldn't resolve your city — type it instead");
                      });
                    },
                    () => notify("Location unavailable — type your city instead"),
                    { timeout: 8000 },
                  );
                }}
              >
                Locate
              </Button>
            </XStack>
          </Field>
        )}
      </FormField>
      {form.isDirty ? (
        <Button
          backgroundColor={palette.ink}
          color="#FFFFFF"
          borderRadius={6}
          disabled={busy}
          onPress={() => void save()}
        >
          Save profile
        </Button>
      ) : null}
    </YStack>
  );
};

const aiSchema = v.pipe(
  v.object({
    mode: v.picklist(["managed", "custom"]),
    baseUrl: v.string(),
    apiKey: v.string(),
    model: v.string(),
  }),
  v.forward(
    v.check(
      (input) => input.mode !== "custom" || /^https?:\/\/\S+/.test(input.baseUrl.trim()),
      "Needs a valid endpoint URL",
    ),
    ["baseUrl"],
  ),
  v.forward(
    v.check((input) => input.mode !== "custom" || input.model.trim() !== "", "Which model?"),
    ["model"],
  ),
);

export const AiSettingsForm = ({
  initial,
}: {
  initial: { mode: "managed" | "custom"; baseUrl: string; apiKey: string; model: string };
}) => {
  const form = useForm({ schema: aiSchema, initialInput: initial });
  const [aiStatus, setAiStatus] = useState<string>();

  const inputProps = {
    borderColor: palette.border,
    backgroundColor: palette.surface,
    autoCapitalize: "none",
  } as const;

  return (
    <YStack gap="$2">
      <Text fontSize={12} color={palette.muted} lineHeight={17}>
        Automatic just works on connected circles. Your own endpoint is required on sealed circles,
        where nothing goes through the relay.
      </Text>
      <FormField of={form} path={["mode"]}>
        {(modeField) => {
          const mode = (modeField.input as "managed" | "custom" | undefined) ?? initial.mode;
          return (
            <>
              <XStack gap="$2">
                {(["managed", "custom"] as const).map((m) => (
                  <Button
                    key={m}
                    size="$3"
                    borderRadius={6}
                    borderWidth={1}
                    borderColor={mode === m ? palette.ink : palette.border}
                    backgroundColor={mode === m ? palette.ink : palette.surface}
                    color={mode === m ? "#FFFFFF" : palette.ink}
                    onPress={() => modeField.onChange(m)}
                  >
                    {m === "managed" ? "Automatic" : "My own endpoint"}
                  </Button>
                ))}
              </XStack>
              {mode === "custom" ? (
                <YStack gap="$2">
                  <FormField of={form} path={["baseUrl"]}>
                    {(field) => (
                      <YStack gap="$1">
                        <Input
                          value={(field.input as string | undefined) ?? ""}
                          onChangeText={field.onChange}
                          placeholder="Endpoint URL — e.g. http://localhost:1234/v1"
                          borderColor={field.errors !== null ? "#9F2F2D" : palette.border}
                          backgroundColor={palette.surface}
                          autoCapitalize="none"
                        />
                        {field.errors !== null ? (
                          <Text fontSize={12} color="#9F2F2D">
                            {field.errors[0]}
                          </Text>
                        ) : null}
                      </YStack>
                    )}
                  </FormField>
                  <FormField of={form} path={["apiKey"]}>
                    {(field) => (
                      <Input
                        value={(field.input as string | undefined) ?? ""}
                        onChangeText={field.onChange}
                        placeholder="API key (if your endpoint needs one)"
                        secureTextEntry
                        {...inputProps}
                      />
                    )}
                  </FormField>
                  <FormField of={form} path={["model"]}>
                    {(field) => (
                      <YStack gap="$1">
                        <Input
                          value={(field.input as string | undefined) ?? ""}
                          onChangeText={field.onChange}
                          placeholder="Model — e.g. llama-3.3-70b"
                          borderColor={field.errors !== null ? "#9F2F2D" : palette.border}
                          backgroundColor={palette.surface}
                          autoCapitalize="none"
                        />
                        {field.errors !== null ? (
                          <Text fontSize={12} color="#9F2F2D">
                            {field.errors[0]}
                          </Text>
                        ) : null}
                      </YStack>
                    )}
                  </FormField>
                  {aiStatus !== undefined ? (
                    <Text fontSize={12} color={palette.muted}>
                      {aiStatus}
                    </Text>
                  ) : null}
                  <XStack gap="$2">
                    <Button
                      size="$3"
                      borderRadius={6}
                      borderWidth={1}
                      borderColor={palette.border}
                      backgroundColor={palette.surface}
                      color={palette.ink}
                      disabled={(getInput(form).baseUrl ?? "").trim() === ""}
                      onPress={() => {
                        const url = (getInput(form).baseUrl ?? "").trim();
                        const key = (getInput(form).apiKey ?? "").trim();
                        setAiStatus("Checking…");
                        probeModels(url, key)
                          .then((models) =>
                            setAiStatus(
                              models.length === 0
                                ? "Endpoint answers, but lists no models"
                                : `Connected — ${models.length} models (${models.slice(0, 3).join(", ")}${models.length > 3 ? ", …" : ""})`,
                            ),
                          )
                          .catch((e: unknown) =>
                            setAiStatus(
                              `Couldn't reach it — ${e instanceof Error ? e.message : String(e)}. Some providers block browser calls; a local endpoint or OpenRouter works.`,
                            ),
                          );
                      }}
                    >
                      Test connection
                    </Button>
                    <Button
                      size="$3"
                      borderRadius={6}
                      backgroundColor={palette.ink}
                      color="#FFFFFF"
                      onPress={() => {
                        void handleSubmit(form, (output) => {
                          saveAiSettings({
                            mode: output.mode,
                            baseUrl: output.baseUrl.trim(),
                            apiKey: output.apiKey.trim(),
                            model: output.model.trim(),
                          });
                          notify("AI settings saved");
                        })();
                      }}
                    >
                      Save
                    </Button>
                  </XStack>
                </YStack>
              ) : (
                <Button
                  size="$3"
                  borderRadius={6}
                  borderWidth={1}
                  borderColor={palette.border}
                  backgroundColor={palette.surface}
                  color={palette.ink}
                  onPress={() => {
                    saveAiSettings({ mode: "managed", baseUrl: "", apiKey: "", model: "" });
                    notify("AI helper set to automatic");
                  }}
                >
                  Use automatic
                </Button>
              )}
            </>
          );
        }}
      </FormField>
    </YStack>
  );
};
