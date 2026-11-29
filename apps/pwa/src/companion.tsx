// The agent companion's conversational input — second surface after the
// proactive For-you strip (research: hybrid router, proactive first).
// Type what you're planning in natural language; the assistant drafts a
// structured event; you confirm and land in the form with everything
// prefilled — the human stays the author, the agent does the typing.
import { useState } from "react";
import { useStore } from "@nanostores/react";
import { useRouter } from "one";
import { Button, Input, Spinner, Text, XStack, YStack } from "tamagui";
import { $circles, $events, $identity, $rsvps, inviteLinkFor, setRsvp } from "@klk/core";
import { companionTurn } from "@klk/ai";
import type { EventDraft } from "@klk/ai";
import { assistState } from "./assist.ts";
import { palette } from "@klk/ui";
import { notify } from "./notify";

export const CompanionBar = () => {
  const circles = useStore($circles);
  const identity = useStore($identity);
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [proposal, setProposal] = useState<{ draft: EventDraft; coord: string } | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [inviteProposal, setInviteProposal] = useState<{ coord: string; name: string; url: string } | null>(null);
  const [rsvpProposal, setRsvpProposal] = useState<{
    coord: string;
    eventId: string;
    title: string;
    status: "yes" | "no" | "maybe";
  } | null>(null);
  const eventsByCircle = useStore($events);
  const rsvps = useStore($rsvps);

  // hosted circles are the only ones the managed assistant can serve;
  // sealed circles are custom-endpoint only, handled inside assistState
  const hosted = Object.values(circles).filter((c) => c.tier === "hosted");
  const target = hosted[0];
  if (identity === null || target === undefined) return null;
  const assist = assistState(identity, target.coord, target.tier);
  if (assist.transport === null) return null;

  const ask = () => {
    if (text.trim() === "" || busy) return;
    setBusy(true);
    // context the realm already holds — the companion answers from what
    // the device legitimately has, never a server-side scan
    const nowSec = Math.floor(Date.now() / 1000);
    const refs: { coord: string; eventId: string; title: string }[] = [];
    const ctx = Object.entries(eventsByCircle).flatMap(([coord, evs]) =>
      evs
        .filter((e) => e.starts > nowSec - 86400)
        .map((e) => {
          refs.push({ coord, eventId: e.id, title: e.title });
          return {
            title: e.title,
            starts: e.starts,
            ...(e.location !== undefined ? { location: e.location } : {}),
            circleName: circles[coord]?.name ?? circles[coord]?.slug ?? "circle",
            going: rsvps[`${coord}:${e.id}`]?.filter((r) => r.status === "yes").length ?? 0,
          };
        }),
    );
    void companionTurn(assist.transport!, text.trim(), ctx, hosted.map((c) => c.name !== "" ? c.name : c.slug))
      .then((turn) => {
        if (turn === null) {
          notify("Couldn't make sense of that — try naming a what and a when");
          return;
        }
        if (turn.kind === "answer" && turn.answer !== undefined) {
          setAnswer(turn.answer);
          return;
        }
        if (turn.kind === "draft" && turn.draft !== undefined) {
          setProposal({ draft: turn.draft, coord: target.coord });
          return;
        }
        if (turn.kind === "invite" && turn.circleIndex !== undefined) {
          const c = hosted[turn.circleIndex];
          if (c !== undefined) {
            const url = inviteLinkFor(c, window.location.origin);
            setInviteProposal({ coord: c.coord, name: c.name !== "" ? c.name : c.slug, url });
          }
          return;
        }
        if (turn.kind === "rsvp" && turn.eventIndex !== undefined && turn.status !== undefined) {
          const targetRef = refs[turn.eventIndex];
          if (targetRef !== undefined) {
            setRsvpProposal({ ...targetRef, status: turn.status });
          } else {
            notify("Couldn't tell which event you meant — open it and RSVP directly");
          }
        }
      })
      .catch(() => notify("Assistant unavailable right now"))
      .finally(() => setBusy(false));
  };

  // voice input — the spec's text/voice surface. Web Speech API where
  // the platform ships it (chrome/safari); the mic button simply hides
  // where it doesn't exist rather than promising what isn't there.
  const speechSupported =
    typeof window !== "undefined" &&
    (("webkitSpeechRecognition" in window) as boolean || ("SpeechRecognition" in window) as boolean);
  const listen = () => {
    if (!speechSupported || listening) return;
    const Ctor =
      (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
    if (Ctor === undefined) return;
    const rec = new (Ctor as new () => {
      lang: string;
      interimResults: boolean;
      onresult: ((e: { results: { [i: number]: { [i: number]: { transcript: string } } } }) => void) | null;
      onend: (() => void) | null;
      onerror: (() => void) | null;
      start: () => void;
    })();
    rec.lang = navigator.language;
    rec.interimResults = false;
    rec.onresult = (e) => {
      const transcript = e.results[0]?.[0]?.transcript;
      if (typeof transcript === "string") setText(transcript);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => {
      setListening(false);
      notify("Voice input unavailable — type instead");
    };
    setListening(true);
    rec.start();
  };

  const confirm = () => {
    if (proposal === null) return;
    const q = new URLSearchParams({ coord: proposal.coord });
    if (proposal.draft.title !== undefined) q.set("title", proposal.draft.title);
    if (proposal.draft.starts !== undefined) q.set("starts", String(proposal.draft.starts));
    if (proposal.draft.location !== undefined) q.set("location", proposal.draft.location);
    if (proposal.draft.summary !== undefined) q.set("summary", proposal.draft.summary);
    router.push(`/event/new?${q.toString()}` as never);
    setProposal(null);
    setText("");
  };

  return (
    <YStack
      gap="$2"
      padding="$3"
      borderRadius={10}
      borderWidth={1}
      borderColor={palette.border}
      backgroundColor={palette.canvas}
    >
      <Text fontSize={12} color={palette.muted} textTransform="uppercase" letterSpacing={0.6}>
        Tell your companion
      </Text>
      {inviteProposal !== null ? (
        <YStack gap="$2">
          <Text fontSize={14} color={palette.ink} lineHeight={20}>
            Invite link for <Text fontWeight="700">{inviteProposal.name}</Text> — anyone with it
            joins instantly, no account needed.
          </Text>
          <XStack gap="$2">
            <Button
              flex={1}
              size="$3"
              borderRadius={6}
              backgroundColor={palette.ink}
              color="#FFFFFF"
              accessibilityLabel="copy invite link"
              onPress={() => {
                const url = inviteProposal.url;
                void navigator.clipboard
                  .writeText(url)
                  .then(() => notify("Invite link copied"))
                  .catch(() => notify("Couldn't copy — long-press the link instead"));
                setInviteProposal(null);
                setText("");
              }}
            >
              Copy link
            </Button>
            <Button
              size="$3"
              borderRadius={6}
              borderWidth={1}
              borderColor={palette.border}
              color={palette.ink}
              onPress={() => setInviteProposal(null)}
            >
              Dismiss
            </Button>
          </XStack>
        </YStack>
      ) : null}
      {rsvpProposal !== null ? (
        <YStack gap="$2">
          <Text fontSize={14} color={palette.ink} lineHeight={20}>
            Mark you as <Text fontWeight="700">{rsvpProposal.status}</Text> for{" "}
            <Text fontWeight="700">{rsvpProposal.title}</Text>?
          </Text>
          <XStack gap="$2">
            <Button
              flex={1}
              size="$3"
              borderRadius={6}
              backgroundColor={palette.ink}
              color="#FFFFFF"
              accessibilityLabel="confirm rsvp"
              onPress={() => {
                const p = rsvpProposal;
                setRsvpProposal(null);
                setText("");
                void setRsvp(p.coord, p.eventId, p.status)
                  .then(() => notify(p.status === "yes" ? "You're in" : "RSVP saved"))
                  .catch(() => notify("Couldn't save the RSVP right now"));
              }}
            >
              Confirm
            </Button>
            <Button
              size="$3"
              borderRadius={6}
              borderWidth={1}
              borderColor={palette.border}
              color={palette.ink}
              onPress={() => setRsvpProposal(null)}
            >
              Cancel
            </Button>
          </XStack>
        </YStack>
      ) : answer !== null ? (
        <YStack gap="$2">
          <Text fontSize={14} color={palette.ink} lineHeight={20}>
            {answer}
          </Text>
          <XStack gap="$2">
            <Button
              size="$2"
              chromeless
              color={palette.muted}
              onPress={() => {
                setAnswer(null);
                setText("");
              }}
            >
              Dismiss
            </Button>
          </XStack>
        </YStack>
      ) : proposal === null ? (
        <XStack gap="$2" alignItems="center">
          <Input
            flex={1}
            value={text}
            onChangeText={setText}
            placeholder="Plan something, or ask what’s on…"
            borderColor={palette.border}
            backgroundColor={palette.surface}
            accessibilityLabel="companion input"
            onSubmitEditing={ask}
          />
          {speechSupported ? (
            <Button
              size="$3"
              borderRadius={6}
              borderWidth={1}
              borderColor={listening ? palette.ink : palette.border}
              backgroundColor={listening ? palette.ink : "transparent"}
              color={listening ? "#FFFFFF" : palette.ink}
              accessibilityLabel="voice input"
              onPress={listen}
            >
              {listening ? "…" : "Speak"}
            </Button>
          ) : null}
          <Button
            size="$3"
            borderRadius={6}
            backgroundColor={palette.ink}
            color="#FFFFFF"
            disabled={busy}
            accessibilityLabel="ask companion"
            onPress={ask}
          >
            {busy ? <Spinner size="small" color="#FFFFFF" /> : "Draft"}
          </Button>
        </XStack>
      ) : (
        <YStack gap="$2">
          <Text fontSize={14} fontWeight="600" color={palette.ink}>
            {proposal.draft.title ?? "Untitled draft"}
          </Text>
          <Text fontSize={13} color={palette.muted}>
            {proposal.draft.starts !== undefined
              ? new Date(proposal.draft.starts * 1000).toLocaleString(undefined, {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })
              : "no time parsed"}
            {proposal.draft.location !== undefined ? ` · ${proposal.draft.location}` : ""} · in{" "}
            {circles[proposal.coord]?.name ?? "circle"}
          </Text>
          <XStack gap="$2">
            <Button
              flex={1}
              size="$3"
              borderRadius={6}
              backgroundColor={palette.ink}
              color="#FFFFFF"
              accessibilityLabel="confirm companion draft"
              onPress={confirm}
            >
              Review & post
            </Button>
            <Button
              size="$3"
              borderRadius={6}
              borderWidth={1}
              borderColor={palette.border}
              color={palette.ink}
              onPress={() => setProposal(null)}
            >
              Discard
            </Button>
          </XStack>
        </YStack>
      )}
    </YStack>
  );
};
