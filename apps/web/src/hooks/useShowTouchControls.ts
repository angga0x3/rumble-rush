"use client";

import { useSyncExternalStore } from "react";
import { useGameStore } from "@/stores/useGameStore";

const TOUCH_MEDIA_QUERY = "(pointer: coarse), (max-width: 1023px)";

function subscribeTouchMedia(callback: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mq = window.matchMedia(TOUCH_MEDIA_QUERY);
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function getTouchMediaSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(TOUCH_MEDIA_QUERY).matches;
}

function getServerTouchSnapshot(): boolean {
  return false;
}

/**
 * Returns true when on-screen touch controls should be shown:
 * on narrow screens (< 1024px), coarse-pointer devices (phones & wide tablets),
 * or when manually forced via settings.
 */
export function useShowTouchControls(): boolean {
  const isTouchViewport = useSyncExternalStore(
    subscribeTouchMedia,
    getTouchMediaSnapshot,
    getServerTouchSnapshot,
  );
  const alwaysShow = useGameStore((s) => s.mobileControls.alwaysShowTouchControls);
  return isTouchViewport || alwaysShow;
}
