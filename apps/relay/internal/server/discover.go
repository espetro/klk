// Public-circle directory: GET /api/discover lists circles whose owner
// marked them visibility=public. This is NOT a breach of the no-bulk-read
// moat — the data is explicitly public by the owner's declaration, the
// same way a Mastodon server's public directory is. Private and sealed
// circles never appear here, and invite secrets are never exposed.
package server

import (
	"encoding/json"
	"fmt"
	"net/http"

	"fiatjaf.com/nostr"
	"fyi.klk/relay/internal/lookup"
	"fyi.klk/relay/internal/policy"
)

type discoverEntry struct {
	Coord string `json:"coord"`
	Owner string `json:"owner"`
	Slug  string `json:"slug"`
	Name  string `json:"name"`
	Tier  string `json:"tier"`
}

func discoverHandler(st *lookup.Store) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		// scan circle defs server-side (no policy involved — this is the
		// directory, not the nostr read surface), keep the newest per coord
		filter := nostr.Filter{Kinds: []nostr.Kind{policy.KindCircle}, Limit: 500}
		latest := map[string]nostr.Event{}
		for ev := range st.ES.QueryEvents(filter, 500) {
			d := ev.Tags.GetD()
			if d == "" {
				continue
			}
			coord := fmt.Sprintf("%d:%s:%s", policy.KindCircle, ev.PubKey.Hex(), d)
			if cur, ok := latest[coord]; !ok || ev.CreatedAt > cur.CreatedAt {
				latest[coord] = ev
			}
		}
		out := []discoverEntry{}
		for coord, def := range latest {
			if !policy.IsPublicCircle(def) {
				continue
			}
			out = append(out, discoverEntry{
				Coord: coord,
				Owner: def.PubKey.Hex(),
				Slug:  def.Tags.GetD(),
				Name:  circleName(def),
				Tier:  tagValue(def, "tier"),
			})
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "max-age=20")
		_ = json.NewEncoder(w).Encode(out)
	}
}
