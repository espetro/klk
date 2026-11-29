// HTTP act-surface e2e — run with KLK_E2E=1 against a live relay.
import { describe, expect, it } from "vitest";
import { buildCalendarEvent, generateKeypair, sign } from "@klk/proto";
import { $events, connect, createCircle, disconnect } from "./client.ts";

const RUN = process.env.KLK_E2E === "1";
const RELAY_URL = process.env.KLK_RELAY_URL ?? "ws://localhost:3334";
const HTTP = RELAY_URL.replace(/^ws/, "http");
const wait = async (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (fn: () => boolean, ms = 5000): Promise<void> => {
  const deadline = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > deadline) throw new Error("timed out");
    await wait(50);
  }
};

describe.skipIf(!RUN)("act surface over HTTP", () => {
  it("signed event POSTed to /api/act/publish is stored and broadcast", async () => {
    const kp = generateKeypair();
    await connect(kp, { relayUrl: RELAY_URL });
    const circle = await createCircle("act e2e", "hosted");
    await wait(150);

    const tpl = buildCalendarEvent({
      id: "http-e1",
      coord: circle.coord,
      title: "posted over plain HTTP",
      starts: Math.floor(Date.now() / 1000) + 3600,
    });
    const signed = sign(tpl, kp.secretKey);
    const res = await fetch(`${HTTP}/api/act/publish`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(signed),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string };
    expect(body.status).toBe("stored");

    // the live websocket subscription sees it broadcast
    await until(() => ($events.get()[circle.coord] ?? []).some((e) => e.id === "http-e1"));

    // non-actable kinds are refused even when validly signed
    const bad = sign(
      { kind: 31950, created_at: Math.floor(Date.now() / 1000), content: "x", tags: [["d", "z"]] },
      kp.secretKey,
    );
    const res2 = await fetch(`${HTTP}/api/act/publish`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(bad),
    });
    expect(res2.status).toBe(403);

    // tampered content breaks the signature — refused
    const tampered = { ...signed, content: "tampered" };
    const res3 = await fetch(`${HTTP}/api/act/publish`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(tampered),
    });
    expect(res3.status).toBe(401);
    await disconnect();
  }, 15000);
});
