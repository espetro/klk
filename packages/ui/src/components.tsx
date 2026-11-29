// Shared domain components — the single implementation of each concept
// (AGENTS.md: exactly one EventForm in v0). Visual language: warm
// monochrome, hairline borders, muted pastel badges, charcoal CTAs.
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Field as FormField, handleSubmit, setInput, useForm } from "@formisch/react";
import * as v from "valibot";
import { Platform } from "react-native";
import { Button, Card, Image, Input, Text, TextArea, XStack, YStack } from "tamagui";
import type { CalendarEvent, Circle, RSVP } from "@klk/core";
import { DateTimeField } from "./datetime-field";
import { LocationInput } from "./location-input.tsx";
import { palette } from "./palette.ts";

export { palette };

export const Badge = ({ label, tone }: { label: string; tone: "blue" | "green" }) => (
  <XStack
    backgroundColor={tone === "blue" ? palette.pastelBlue : palette.pastelGreen}
    borderRadius={999}
    paddingHorizontal={8}
    paddingVertical={2}
  >
    <Text
      fontSize={11}
      letterSpacing={0.5}
      textTransform="uppercase"
      color={tone === "blue" ? palette.pastelBlueInk : palette.pastelGreenInk}
    >
      {label}
    </Text>
  </XStack>
);

export const CircleCard = ({ circle, onPress }: { circle: Circle; onPress?: () => void }) => (
  <Card
    borderWidth={1}
    borderColor={palette.border}
    backgroundColor={palette.surface}
    borderRadius={10}
    padding="$4"
    gap="$2"
    pressStyle={{ scale: 0.99 }}
    onPress={onPress}
  >
    <XStack justifyContent="space-between" alignItems="center">
      <Text fontSize={17} fontWeight="600" color={palette.ink}>
        {circle.name !== "" ? circle.name : circle.slug}
      </Text>
      <Badge
        label={circle.tier === "sealed" ? "Sealed" : "Connected"}
        tone={circle.tier === "sealed" ? "blue" : "green"}
      />
    </XStack>
    <Text fontSize={13} color={palette.muted}>
      {circle.members.length} user{circle.members.length === 1 ? "" : "s"}
    </Text>
  </Card>
);

const dayLabel = (ts: number) =>
  new Date(ts * 1000).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
const timeLabel = (ts: number) =>
  new Date(ts * 1000).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

export const EventCard = ({
  event,
  going,
  accent,
  circleName,
  myStatus,
  onPress,
}: {
  event: CalendarEvent;
  going?: number;
  /** circle accent — left strip + label color */
  accent?: string;
  circleName?: string;
  /** the viewer's own RSVP, if any */
  myStatus?: RSVP["status"];
  onPress?: () => void;
}) => (
  <Card
    borderWidth={1}
    borderColor={palette.border}
    backgroundColor={palette.surface}
    borderRadius={10}
    padding="$4"
    gap="$1.5"
    pressStyle={{ scale: 0.99 }}
    onPress={onPress}
    overflow="hidden"
  >
    {accent !== undefined ? (
      <YStack position="absolute" left={0} top={0} bottom={0} width={3} backgroundColor={accent} />
    ) : null}
    <XStack justifyContent="space-between" alignItems="center">
      <Text fontSize={12} color={palette.muted} textTransform="uppercase" letterSpacing={0.6}>
        {dayLabel(event.starts)} · {timeLabel(event.starts)}
      </Text>
      {myStatus !== undefined && myStatus !== "no" ? (
        <Text fontSize={11} fontWeight="600" color={accent ?? palette.pastelGreenInk}>
          {myStatus === "yes" ? "Going" : "Maybe"}
        </Text>
      ) : null}
    </XStack>
    <Text fontSize={17} fontWeight="600" color={palette.ink}>
      {event.title}
    </Text>
    <XStack gap="$2" alignItems="center">
      {circleName !== undefined ? (
        <Text fontSize={12} fontWeight="500" color={accent ?? palette.muted}>
          {circleName}
        </Text>
      ) : null}
      {event.location !== undefined ? (
        <Text fontSize={13} color={palette.muted} numberOfLines={1}>
          {event.location}
        </Text>
      ) : null}
    </XStack>
    {going !== undefined && going > 0 ? (
      <Text fontSize={12} color={palette.muted}>
        {going} going
      </Text>
    ) : null}
    {event.image !== undefined ? (
      <Image
        source={{ uri: event.image }}
        width="100%"
        height={96}
        borderRadius={8}
        marginTop={4}
        objectFit="cover"
      />
    ) : null}
  </Card>
);

export interface EventFormValues {
  title: string;
  starts: number;
  ends?: number;
  location?: string;
  geo?: readonly [number, number];
  summary?: string;
  image?: string;
  color?: string;
  suggestable?: boolean;
  /** open guest attendance — anyone with the link may RSVP */
  guests?: boolean;
}

const pad = (n: number) => String(n).padStart(2, "0");
const toLocalInput = (ts: number) => {
  const d = new Date(ts * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocalInput = (v: string) => Math.floor(new Date(v).getTime() / 1000);
const defaultStart = () => Math.floor(Date.now() / 1000) + 86400;

// THE EventForm — one implementation, used by create + edit surfaces.
// formisch + valibot: the schema is the single source of validation truth
// (v1 spec — replaces hand-rolled guards). Inputs are controlled strings;
// the schema transforms them into domain values on submit.
const isUrlish = (str: string) => /^https?:\/\/\S+\.\S+/.test(str);
const emptyToUndef = (str: string) => {
  const t = str.trim();
  return t === "" ? undefined : t;
};

/** Curated event accents — the per-event visual identity hook. Muted,
 * editorial hues that stay legible as small accents (not backgrounds). */
export const EVENT_ACCENTS = [
  "#8C4A2F", // terracotta
  "#346538", // forest
  "#2F5D8C", // steel blue
  "#7A4A8C", // plum
  "#8C7A2F", // ochre
  "#4A8C7A", // teal
] as const;

export const eventFormSchema = v.pipe(
  v.object({
    title: v.pipe(v.string(), v.trim(), v.minLength(1, "Give the event a title")),
    starts: v.pipe(
      v.string(),
      v.minLength(1, "Pick a start time"),
      v.transform((str) => fromLocalInput(str)),
    ),
    ends: v.pipe(
      v.string(),
      v.transform((str) => (str === "" ? undefined : fromLocalInput(str))),
    ),
    location: v.pipe(v.string(), v.transform(emptyToUndef)),
    geo: v.optional(v.tuple([v.number(), v.number()])),
    summary: v.pipe(v.string(), v.transform(emptyToUndef)),
    image: v.pipe(
      v.string(),
      v.check((str) => str === "" || isUrlish(str), "That doesn't look like a URL"),
      v.transform((str) => (str === "" ? undefined : str)),
    ),
    color: v.pipe(v.string(), v.transform(emptyToUndef)),
    suggestable: v.boolean(),
    guests: v.boolean(),
  }),
  v.forward(
    v.check(
      (input) => input.ends === undefined || input.ends > input.starts,
      "Ends must be after it starts",
    ),
    ["ends"],
  ),
);

const FieldError = ({ errors }: { errors: [string, ...string[]] | null }) =>
  errors !== null ? (
    <Text fontSize={12} color="#9F2F2D">
      {errors[0]}
    </Text>
  ) : null;

export const EventForm = ({
  initial,
  draft,
  draftNonce,
  submitLabel,
  hideSuggestable,
  onSubmit,
}: {
  initial?: Partial<EventFormValues>;
  /** AI drafts apply into the live form WITHOUT remounting — user edits
   * in fields the draft doesn't touch survive (review finding from
   * PR #25: remount-based drafts wiped unrelated input) */
  draft?: Partial<EventFormValues>;
  draftNonce?: number;
  submitLabel: string;
  /** suggestion flow proposes edits — the toggle belongs to the creator */
  hideSuggestable?: boolean;
  onSubmit: (values: EventFormValues) => void;
}) => {
  const form = useForm({
    schema: eventFormSchema,
    initialInput: {
      title: initial?.title ?? "",
      starts: toLocalInput(initial?.starts ?? defaultStart()),
      ends: initial?.ends !== undefined ? toLocalInput(initial.ends) : "",
      location: initial?.location ?? "",
      summary: initial?.summary ?? "",
      image: initial?.image ?? "",
      color: initial?.color ?? "",
      suggestable: initial?.suggestable ?? false,
      guests: initial?.guests ?? false,
      ...(initial?.geo !== undefined
        ? { geo: [initial.geo[0], initial.geo[1]] as [number, number] }
        : {}),
    },
  });
  const [busy, setBusy] = useState(false);

  // apply AI drafts field-by-field into the live store — no remount,
  // so anything the user typed into other fields survives
  useEffect(() => {
    if (draftNonce === undefined || draftNonce === 0 || draft === undefined) return;
    if (draft.title !== undefined) setInput(form, { path: ["title"], input: draft.title });
    if (draft.starts !== undefined) {
      setInput(form, { path: ["starts"], input: toLocalInput(draft.starts) });
    }
    if (draft.ends !== undefined) {
      setInput(form, { path: ["ends"], input: toLocalInput(draft.ends) });
    }
    if (draft.location !== undefined) setInput(form, { path: ["location"], input: draft.location });
    if (draft.summary !== undefined) setInput(form, { path: ["summary"], input: draft.summary });
    if (draft.image !== undefined) setInput(form, { path: ["image"], input: draft.image });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nonce is the trigger, not the draft object identity
  }, [draftNonce]);

  const onSubmitPress = handleSubmit(form, (output) => {
    setBusy(true);
    try {
      // strip undefined-valued keys — exactOptionalPropertyTypes callers
      // treat absence and undefined differently
      const clean = Object.fromEntries(
        Object.entries(output).filter(([, x]) => x !== undefined),
      ) as unknown as EventFormValues;
      onSubmit(clean);
    } finally {
      setBusy(false);
    }
  });

  return (
    <YStack gap="$4">
      <FormField of={form} path={["title"]}>
        {(field) => (
          <YStack gap="$1.5">
            <Text fontSize={13} color={palette.muted}>
              Title
            </Text>
            <Input
              value={(field.input as string | undefined) ?? ""}
              onChangeText={field.onChange}
              placeholder="Saturday run"
              borderColor={field.errors !== null ? "#9F2F2D" : palette.border}
              backgroundColor={palette.surface}
            />
            <FieldError errors={field.errors} />
          </YStack>
        )}
      </FormField>
      <XStack gap="$3">
        <FormField of={form} path={["starts"]}>
          {(field) => (
            <YStack gap="$1.5" flex={1}>
              <Text fontSize={13} color={palette.muted}>
                Starts
              </Text>
              <DateTimeField
                value={(field.input as string | undefined) ?? ""}
                onChange={field.onChange}
              />
              <FieldError errors={field.errors} />
            </YStack>
          )}
        </FormField>
        <FormField of={form} path={["ends"]}>
          {(field) => (
            <YStack gap="$1.5" flex={1}>
              <Text fontSize={13} color={palette.muted}>
                Ends
              </Text>
              <DateTimeField
                value={(field.input as string | undefined) ?? ""}
                onChange={field.onChange}
              />
              <FieldError errors={field.errors} />
            </YStack>
          )}
        </FormField>
      </XStack>
      <FormField of={form} path={["location"]}>
        {(field) => (
          <YStack gap="$1.5">
            <Text fontSize={13} color={palette.muted}>
              Location
            </Text>
            <FormField of={form} path={["geo"]}>
              {(geoField) => (
                <LocationInput
                  value={(field.input as string | undefined) ?? ""}
                  geo={(geoField.input as readonly [number, number] | undefined) ?? undefined}
                  onChange={field.onChange}
                  onPick={(label, g) => {
                    field.onChange(label);
                    geoField.onChange([g[0], g[1]]);
                  }}
                />
              )}
            </FormField>
          </YStack>
        )}
      </FormField>
      <FormField of={form} path={["summary"]}>
        {(field) => (
          <YStack gap="$1.5">
            <Text fontSize={13} color={palette.muted}>
              Details
            </Text>
            <TextArea
              value={(field.input as string | undefined) ?? ""}
              onChangeText={field.onChange}
              placeholder="What should everyone know?"
              borderColor={palette.border}
              backgroundColor={palette.surface}
              rows={4}
            />
          </YStack>
        )}
      </FormField>
      <FormField of={form} path={["image"]}>
        {(field) => (
          <YStack gap="$1.5">
            <Text fontSize={13} color={palette.muted}>
              Cover photo URL <Text color={palette.border}>(optional)</Text>
            </Text>
            <Input
              value={(field.input as string | undefined) ?? ""}
              onChangeText={field.onChange}
              placeholder="https://…"
              borderColor={field.errors !== null ? "#9F2F2D" : palette.border}
              backgroundColor={palette.surface}
            />
            <FieldError errors={field.errors} />
          </YStack>
        )}
      </FormField>
      {hideSuggestable !== true ? (
        <FormField of={form} path={["suggestable"]}>
          {(field) => (
            <XStack
              justifyContent="space-between"
              alignItems="center"
              borderWidth={1}
              borderColor={palette.border}
              borderRadius={8}
              padding="$3"
              cursor="pointer"
              pressStyle={{ opacity: 0.8 }}
              onPress={() => field.onChange(field.input !== true)}
            >
              <YStack gap={2} flex={1}>
                <Text fontSize={14} fontWeight="500" color={palette.ink}>
                  Let others suggest changes
                </Text>
                <Text fontSize={12} color={palette.muted}>
                  They can propose a new time, place or name — you approve.
                </Text>
              </YStack>
              <YStack
                width={20}
                height={20}
                borderRadius={4}
                borderWidth={1}
                borderColor={field.input === true ? palette.ink : palette.border}
                backgroundColor={field.input === true ? palette.ink : "transparent"}
                alignItems="center"
                justifyContent="center"
              >
                {field.input === true ? (
                  <Text fontSize={12} color="#FFF">
                    ✓
                  </Text>
                ) : null}
              </YStack>
            </XStack>
          )}
        </FormField>
      ) : null}
      <FormField of={form} path={["color"]}>
        {(field) => {
          const current = (field.input as string | undefined) ?? "";
          return (
            <YStack gap="$1.5">
              <Text fontSize={13} color={palette.muted}>
                Accent — the event's color across the app
              </Text>
              <XStack gap="$2" flexWrap="wrap">
                {EVENT_ACCENTS.map((c) => (
                  <YStack
                    key={c}
                    accessibilityLabel={`accent ${c}`}
                    role="button"
                    width={30}
                    height={30}
                    borderRadius={15}
                    backgroundColor={c as never}
                    borderWidth={current === c ? 3 : 0}
                    borderColor={palette.ink}
                    onPress={() => field.onChange(current === c ? "" : c)}
                    {...((Platform.OS === "web" ? { cursor: "pointer" } : {}) as object)}
                  />
                ))}
              </XStack>
            </YStack>
          );
        }}
      </FormField>
      <FormField of={form} path={["guests"]}>
        {(field) => (
          <XStack
            justifyContent="space-between"
            alignItems="center"
            borderWidth={1}
            borderColor={palette.border}
            borderRadius={8}
            padding="$3"
            cursor="pointer"
            pressStyle={{ opacity: 0.8 }}
            onPress={() => field.onChange(field.input !== true)}
          >
            <YStack gap={2} flex={1}>
              <Text fontSize={14} fontWeight="500" color={palette.ink}>
                Open to guests
              </Text>
              <Text fontSize={12} color={palette.muted}>
                Anyone with the link can RSVP — no circle membership needed.
              </Text>
            </YStack>
            <YStack
              width={20}
              height={20}
              borderRadius={4}
              borderWidth={1}
              borderColor={field.input === true ? palette.ink : palette.border}
              backgroundColor={field.input === true ? palette.ink : "transparent"}
              alignItems="center"
              justifyContent="center"
            >
              {field.input === true ? (
                <Text fontSize={12} color="#FFF">
                  ✓
                </Text>
              ) : null}
            </YStack>
          </XStack>
        )}
      </FormField>
      <Button
        backgroundColor={palette.ink}
        color="#FFFFFF"
        borderRadius={6}
        disabled={busy}
        opacity={busy ? 0.6 : 1}
        onPress={() => void onSubmitPress()}
      >
        {submitLabel}
      </Button>
    </YStack>
  );
};

/** Row of initial bubbles for attendees — the social proof strip that
 * makes an event page feel alive. Color is stable per pubkey. */
export const Facepile = ({
  pubkeys,
  names,
  max = 8,
}: {
  pubkeys: string[];
  names: (pk: string) => string;
  max?: number;
}) => {
  if (pubkeys.length === 0) return null;
  const shown = pubkeys.slice(0, max);
  const extra = pubkeys.length - shown.length;
  return (
    <XStack alignItems="center">
      {shown.map((pk, i) => {
        const name = names(pk);
        const initial = (name[0] ?? "?").toUpperCase();
        let h = 0;
        for (const c of pk) h = (h * 31 + c.charCodeAt(0)) % 360;
        return (
          <YStack
            key={pk}
            width={28}
            height={28}
            borderRadius={14}
            backgroundColor={`hsl(${h}, 45%, 42%)` as never}
            alignItems="center"
            justifyContent="center"
            marginLeft={i === 0 ? 0 : -8}
            borderWidth={2}
            borderColor="#FFFFFF"
          >
            <Text fontSize={12} fontWeight="700" color="#FFFFFF">
              {initial}
            </Text>
          </YStack>
        );
      })}
      {extra > 0 ? (
        <Text fontSize={12} color={palette.muted} marginLeft="$2">
          +{extra}
        </Text>
      ) : null}
    </XStack>
  );
};

export const RsvpButtons = ({
  current,
  onSelect,
}: {
  current?: RSVP["status"];
  onSelect: (status: RSVP["status"]) => void;
}) => {
  const options: { status: RSVP["status"]; label: string }[] = [
    { status: "yes", label: "Going" },
    { status: "maybe", label: "Maybe" },
    { status: "no", label: "Can't go" },
  ];
  return (
    <XStack gap="$2">
      {options.map((o) => {
        const active = current === o.status;
        return (
      <Button
            key={o.status}
            flex={1}
            borderRadius={6}
            backgroundColor={active ? palette.ink : palette.surface}
            borderWidth={1}
            borderColor={active ? palette.ink : palette.border}
            color={active ? "#FFFFFF" : palette.ink}
            onPress={() => onSelect(o.status)}
          >
            {o.label}
          </Button>
        );
      })}
    </XStack>
  );
};

export const EmptyState = ({ title, hint }: { title: string; hint: string }) => (
  <YStack gap="$2" paddingVertical="$8" alignItems="center">
    <Text fontSize={16} fontWeight="600" color={palette.ink}>
      {title}
    </Text>
    <Text fontSize={13} color={palette.muted} textAlign="center">
      {hint}
    </Text>
  </YStack>
);

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <YStack gap="$1.5">
    <Text fontSize={13} color={palette.muted}>
      {label}
    </Text>
    {children}
  </YStack>
);
