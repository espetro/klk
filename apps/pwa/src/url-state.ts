// URL-driven UI state (v1 spec): agents and share links must be able to
// drive toggles/expanded sections by URL alone. Web reads/writes the query
// string via replaceState (no navigation, no reload); native has no URL
// bar, so the same components just behave as local state there.
import { useState } from "react";

const readFlag = (key: string): boolean => {
  if (typeof location === "undefined") return false;
  return new URLSearchParams(location.search).get(key) === "1";
};

/** Boolean UI state mirrored into `?<key>=1`. The initial read happens on
 * mount — links carry state in; writes keep the URL honest without a
 * navigation so back-button behavior stays clean. */
export function useUrlFlag(key: string): [boolean, (v: boolean) => void] {
  const [val, setVal] = useState(() => readFlag(key));
  const set = (v: boolean) => {
    setVal(v);
    if (typeof location !== "undefined" && typeof history !== "undefined") {
      const u = new URL(location.href);
      if (v) u.searchParams.set(key, "1");
      else u.searchParams.delete(key);
      history.replaceState(null, "", u);
    }
  };
  return [val, set];
}
