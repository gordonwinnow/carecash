"use client";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

/**
 * Measures how fast the app feels on real phones: from a tap on a link to the new screen showing its content
 * (the loading skeleton gone). Saves are timed in components/instant.tsx. Sent in batches to /api/rum, anonymously.
 */
type Sample = { kind: "tap" | "save"; route: string; ms: number };
const queue: Sample[] = [];

/** "/expense/3f2a…" → "/expense/:id", so screens group together and no ids leave the phone */
export const routeOf = (path: string) => path.replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}/g, "/:id").replace(/\/[a-z0-9]{12}$/, "/:code");

function flush() {
  if (!queue.length) return;
  const body = JSON.stringify(queue.splice(0, 50));
  if (!navigator.sendBeacon?.("/api/rum", new Blob([body], { type: "application/json" })))
    fetch("/api/rum", { method: "POST", body, headers: { "content-type": "application/json" }, keepalive: true }).catch(() => {});
}

export function record(s: Sample) {
  queue.push(s);
  if (queue.length >= 20) flush();
}

let tap: { at: number; to: string } | null = null;

export function SpeedTimer() {
  const path = usePathname();

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href^='/']");
      if (!a) return;
      const to = new URL((a as HTMLAnchorElement).href).pathname;
      if (to !== location.pathname) tap = { at: performance.now(), to };
    };
    const onHide = () => document.visibilityState === "hidden" && flush();
    document.addEventListener("click", onClick, true);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, []);

  useEffect(() => {
    const t = tap;
    if (!t || t.to !== path) return;
    tap = null;
    // Wait until the screen has its content: no loading skeleton, painted
    let frame = 0;
    const check = () => {
      if (document.querySelector("[aria-busy=true]") && performance.now() - t.at < 30_000) frame = requestAnimationFrame(check);
      else record({ kind: "tap", route: routeOf(path), ms: performance.now() - t.at });
    };
    frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  }, [path]);

  return null;
}
