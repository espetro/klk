import { useState } from "react";
import { useStore } from "@nanostores/react";
import { useParams, useRouter } from "one";
import { Button, Text, YStack } from "tamagui";
import { inviteLinkFor } from "@klk/core";
import { draftEvent } from "@klk/ai";
import { $circles, $connected, $identity, postEvent } from "@klk/core";
import { AiAssistBox, EventForm, ShareActions, palette } from "@klk/ui";
import type { EventFormValues } from "@klk/ui";
import { assistState } from "../../src/assist.ts";
import { createAndConnect } from "../../src/boot.ts";
import { APP_ORIGIN } from "../../src/config.ts";
import { notify } from "../../src/notify";

export default function NewEvent() {
  const params = useParams<{
    coord: string;
    title?: string;
    starts?: string;
    location?: string;
    summary?: string;
  }>();
  const coord = decodeURIComponent(String(params.coord ?? ""));
  const router = useRouter();
  const connected = useStore($connected);
  const me = useStore($identity);
  const circle = useStore($circles)[coord];
  const [err, setErr] = useState<string>();
  // a landed draft re-keys the form so its fields pick up the new values
  // deep-link prefill: /event/new?coord=..&title=..&starts=<unix> carries a
  // draft in the URL itself — companion proposals and agents both use it
  const [initialPrefill] = useState<Partial<EventFormValues>>(() => {
    const prefill: Partial<EventFormValues> = {};
    if (typeof params.title === "string" && params.title !== "") prefill.title = params.title;
    if (typeof params.location === "string") prefill.location = params.location;
    if (typeof params.summary === "string") prefill.summary = params.summary;
    const st = Number(params.starts);
    if (Number.isFinite(st) && st > 0) prefill.starts = st;
    return prefill;
  });
  const [draft, setDraft] = useState<Partial<EventFormValues> | undefined>(undefined);
  const [draftNonce, setDraftNonce] = useState(0);
  // the confirmation moment — posting is the emotional peak of the host
  // flow, so it gets a screen with the invite CTA instead of a silent
  // navigation back (luma-design-references §what-makes-luma).
  const [posted, setPosted] = useState(false);

  const tier = circle?.tier ?? "hosted";
  const assist = assistState(me, coord, tier);

  if (posted) {
    return (
      <YStack flex={1} justifyContent="center" alignItems="center" gap="$4" paddingVertical="$8">
        <YStack
          width={56}
          height={56}
          borderRadius={28}
          backgroundColor="#346538"
          alignItems="center"
          justifyContent="center"
        >
          <Text fontSize={28} color="#FFFFFF">
            ✓
          </Text>
        </YStack>
        <Text fontSize={22} fontWeight="700" color={palette.ink}>
          Event posted
        </Text>
        <Text fontSize={14} color={palette.muted} textAlign="center" maxWidth={300}>
          It's live in the circle — now bring the people.
        </Text>
        {circle !== undefined ? (
          <ShareActions
            url={inviteLinkFor(circle, APP_ORIGIN)}
            title="Invite to the circle"
            text="Join the circle to see the event and RSVP"
            onCopied={notify}
          />
        ) : null}
        <Button
          borderWidth={1}
          borderColor={palette.border}
          color={palette.ink}
          borderRadius={6}
          marginTop="$2"
          onPress={() => router.back()}
        >
          Back to the circle
        </Button>
      </YStack>
    );
  }

  return (
    <YStack gap="$5" paddingTop="$6">
      <Text fontSize={26} fontWeight="700" color={palette.ink} letterSpacing={-0.4}>
        New event
      </Text>
      {me === null ? (
        <YStack gap="$3">
          <Text fontSize={15} color={palette.muted} lineHeight={22}>
            Posting needs an identity — create one and the event form is yours.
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
      ) : me !== null ? (
        <>
          <AiAssistBox
            available={assist.transport !== null}
            sealedNotice={assist.sealedNotice}
            placeholder="climbing saturday morning at the usual crag, bring ropes"
            submitLabel="Fill the form"
            onRun={async (text) => {
              if (assist.transport === null) return;
              const result = await draftEvent(assist.transport, text);
              if (result === null) {
                throw new Error("Couldn't make sense of that — try adding a day or a place");
              }
              setDraft(result);
              setDraftNonce((n) => n + 1);
              notify("Draft filled — check it before posting");
            }}
          />
          <EventForm
            initial={initialPrefill}
            draft={draft}
            draftNonce={draftNonce}
            submitLabel="Post event"
            onSubmit={(v) => {
              postEvent({ coord, ...v })
                .then(() => setPosted(true))
                .catch((e: unknown) => setErr(e instanceof Error ? e.message : String(e)));
            }}
          />
        </>
      ) : null}
      {connected ? null : (
        <Text fontSize={13} color={palette.muted}>
          Offline — the event posts when the relay is back.
        </Text>
      )}
      {err !== undefined ? (
        <Text fontSize={13} color="#9F2F2D">
          {err}
        </Text>
      ) : null}
    </YStack>
  );
}
