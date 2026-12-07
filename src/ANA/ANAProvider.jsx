import { createContext, useMemo } from "react";
import { ANA_SESSION_KEY, getCurrentSourceParam, getJourneyReferrer } from "@helpers/sourceParam";
import { ensureViewerId } from "../lib/viewer";

export const ANAContext = createContext({
  rex: null,
  viewer_id: null,
  src: null,
  session_id: null,
  referrer: null,
});


export function resolveSessionId() {
  if (typeof window === "undefined") return null;

  try {
    const existing = sessionStorage.getItem(ANA_SESSION_KEY);
    if (existing) return existing;

    const next =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `ana_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

    sessionStorage.setItem(ANA_SESSION_KEY, next);

    return next;
  } catch {
    return null;
  }
}

function resolveViewerId(viewerId = null) {
  const supplied = String(viewerId || "").trim();

  if (supplied) {
    return supplied;
  }

  if (typeof window === "undefined") {
    return null;
  }

  try {
    return ensureViewerId();
  } catch {
    return null;
  }
}

function resolveSource() {
  return getCurrentSourceParam() || null;
}

export default function ANAProvider({
  rex = null,
  viewerId = null,
  children,
}) {
  const resolvedViewerId = resolveViewerId(viewerId);
  const src = resolveSource();
  const sessionId = resolveSessionId();
  const referrer = getJourneyReferrer() || null;

  const value = useMemo(
    () => ({
      rex,
      viewer_id: resolvedViewerId,
      src,
      session_id: sessionId,
      referrer,
    }),
    [rex, resolvedViewerId, src, sessionId, referrer]
  );

  return (
    <ANAContext.Provider value={value}>
      {children}
    </ANAContext.Provider>
  );
}
