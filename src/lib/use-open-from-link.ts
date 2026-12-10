"use client";

import { useEffect, useRef } from "react";

/**
 * Opens a form when the page is reached with ?new=1 (from the setup guide or the assistant),
 * then tidies the address bar so a refresh doesn't open it again.
 */
export function useOpenFromLink(open: () => void, ready = true) {
  const done = useRef(false);
  useEffect(() => {
    if (!ready || done.current) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("new") !== "1") return;
    done.current = true;
    params.delete("new");
    const rest = params.toString();
    window.history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : ""));
    open();
  }, [ready, open]);
}
