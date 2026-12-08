"use client";

import { useState } from "react";

/**
 * Background invalidation must never replace an open editor's original read.
 * Clearing when `identity` is empty lets the next open pin a fresh fetch instead
 * of reusing the previous session's snapshot for the same record id.
 */
export function usePinnedEditSnapshot<T>(
  identity: string,
  data: T | null | undefined,
): T | null {
  const [snapshot, setSnapshot] = useState<{ identity: string; value: T } | null>(null);
  const key = identity.trim();

  if (!key) {
    if (snapshot !== null) setSnapshot(null);
    return null;
  }

  if (data && (!snapshot || snapshot.identity !== key)) {
    setSnapshot({ identity: key, value: data });
    return data;
  }

  return snapshot?.identity === key ? snapshot.value : null;
}
