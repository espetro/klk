// Scoped act-surface for external agents (docs/research/mcp-api-surface.md):
// POST /api/act/publish accepts one signed nostr event — calendar events
// and RSVPs only — and runs it through the exact same policy pipeline as
// the websocket path (membership, delegation, quotas). The event
// signature IS the auth; there is no separate credential to leak.
// Read access never appears here: the moat rule. Agents that need reads
// speak nostr like everyone else.
package server

import (
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"fiatjaf.com/nostr"
	"fiatjaf.com/nostr/khatru"
	"fyi.klk/relay/internal/policy"
)

var actRateLimiter = policy.NewRateLimiter(60, time.Hour)

// actableKinds are the only writes the HTTP act surface accepts —
// attendance actions. Circle creation, claims, and scopes stay
// websocket-only so the narrow surface can't bootstrap authority.
var actableKinds = map[nostr.Kind]bool{
	policy.KindCalendarEvent: true,
	policy.KindRSVP:          true,
}

func actPublishHandler(rl *khatru.Relay) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var ev nostr.Event
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64*1024)).Decode(&ev); err != nil {
			actErr(w, http.StatusBadRequest, "bad event json")
			return
		}
		if !actableKinds[ev.Kind] {
			actErr(w, http.StatusForbidden, "kind not accepted on the act surface")
			return
		}
		if !ev.VerifySignature() {
			actErr(w, http.StatusUnauthorized, "bad signature")
			return
		}
		if !actRateLimiter.Allow(ev.PubKey) {
			actErr(w, http.StatusTooManyRequests, "rate-limited")
			return
		}
		// same pipeline as the websocket path — policy hooks + store —
		// but khatru only broadcasts in its ws handler, so we notify
		// live listeners ourselves
		if _, err := rl.AddEvent(r.Context(), ev); err != nil {
			actErr(w, http.StatusForbidden, fmt.Sprintf("rejected: %v", err))
			return
		}
		rl.BroadcastEvent(ev)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"status": "stored", "id": ev.ID.Hex()})
	}
}

// actDocHandler is the machine-readable description of the surface —
// agents discover what they can do here without guessing.
func actDocHandler() http.HandlerFunc {
	doc := map[string]any{
		"name":    "pinya act surface",
		"version": 1,
		"rules": []string{
			"write-only: reads are never exposed here (scoped capability tools only)",
			"events must be signed by the acting key; the signature is the auth",
			"circle membership or a live delegation scope is enforced server-side",
		},
		"endpoints": []map[string]any{
			{
				"method": "POST",
				"path":   "/api/act/publish",
				"body":   "a signed nostr event, kind 31923 (calendar event) or 31925 (RSVP)",
			},
		},
	}
	return func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(doc)
	}
}

func actErr(w http.ResponseWriter, code int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": msg})
}
