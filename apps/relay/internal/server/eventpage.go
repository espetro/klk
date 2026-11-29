// Guest event permalink: GET /api/event/<owner>/<slug>/<d> returns a
// single calendar event when attendance is explicitly open — the circle
// is public, or the host marked the event guests=open. Private-circle
// members-only events never appear here: this is the read path for
// guests the host deliberately invited, nothing more.
package server

import (
	"encoding/json"
	"net/http"

	"fiatjaf.com/nostr"
	"fyi.klk/relay/internal/lookup"
	"fyi.klk/relay/internal/policy"
)

func eventPageHandler(st *lookup.Store) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		owner, err := nostr.PubKeyFromHex(r.PathValue("owner"))
		if err != nil {
			http.Error(w, "bad owner", http.StatusBadRequest)
			return
		}
		coord := nostr.EntityPointer{
			Kind:       policy.KindCircle,
			PublicKey:  owner,
			Identifier: r.PathValue("slug"),
		}
		def, ok := st.CircleDef(r.Context(), coord)
		if !ok {
			http.Error(w, "unknown circle", http.StatusNotFound)
			return
		}
		ev, ok := st.CircleEvent(r.Context(), coord, r.PathValue("d"))
		if !ok {
			http.Error(w, "unknown event", http.StatusNotFound)
			return
		}
		open := policy.IsPublicCircle(def)
		if !open {
			for _, tag := range ev.Tags {
				if len(tag) >= 2 && tag[0] == "guests" && tag[1] == "open" {
					open = true
					break
				}
			}
		}
		if !open {
			http.Error(w, "this event is members-only", http.StatusForbidden)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "max-age=15")
		_ = json.NewEncoder(w).Encode(ev)
	}
}
