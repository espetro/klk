# E2E proofs

Playwright-driven browser proofs against a local relay + static build.
Not CI-wired yet — run by hand or by an agent session.

Setup:

```
cd apps/relay && ADDR=:3334 DATA_DIR=/tmp/klk-e2e go run ./cmd/klk-relay &
cd apps/pwa && VITE_RELAY_URL=ws://localhost:3334 VITE_API_ORIGIN=http://localhost:3334 pnpm build
```

Each script spawns its own SPA-fallback static server on :3335 (simulating
the CDN up / relay down topology) and uses fresh persistent browser
profiles. WebAuthn is emulated via a CDP virtual authenticator.

- `offline-reads.mjs` — cache-first reads: kill relay, cached circles render
- `offline-writes.mjs` — outbox: post offline, flush on reconnect
- `guest-join.mjs` — no-auth invite join: no passkey ceremony, RSVP works
- `golden.mjs` — full AI flow (needs AI_UPSTREAM_* env on the relay)
