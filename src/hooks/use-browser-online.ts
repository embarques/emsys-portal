"use client";

import { useEffect, useState } from "react";

/**
 * Browser connectivity via `navigator.onLine` + online/offline events.
 * Defaults to online until mounted to avoid an SSR/hydration offline flash.
 * Note: `navigator.onLine` can be imperfect (captive portals, partial links).
 */
export function useBrowserOnline(): boolean {
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    const sync = () => setIsOnline(navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  return isOnline;
}
