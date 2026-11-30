"use client";
import { useRouter } from "next/navigation";
import { useSyncExternalStore } from "react";
import { Check, Loader2, RotateCcw, X } from "lucide-react";
import { useT } from "./i18n";
import { money } from "@/lib/format";
import { record } from "./speed";

/**
 * Instant saves: tapping Save moves straight to Home, and the entry is sent in the background.
 * Home shows "Saving…" until the server has it, then "Saved ✓". If it fails (no signal), the entry stays here
 * with Try again. Each entry carries an id made on the phone (cid), so a retry never adds it twice.
 */
type Save = { cid: string; label: string; status: "saving" | "saved" | "failed"; fd: FormData };

/** Sends one entry to /api/save. Throws when it did not get there (no signal, server error, signed out). */
async function send(fd: FormData) {
  const r = await fetch("/api/save", { method: "POST", body: fd, redirect: "manual" });
  if (!r.ok) throw new Error(`Save failed: ${r.status}`);
}

let saves: Save[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
const set = (cid: string, patch: Partial<Save>) => {
  saves = saves.map((s) => (s.cid === cid ? { ...s, ...patch } : s));
  emit();
};
const drop = (cid: string) => {
  saves = saves.filter((s) => s.cid !== cid);
  emit();
};

function run(s: Save, refresh: () => void) {
  set(s.cid, { status: "saving" });
  const at = performance.now();
  send(s.fd).then(
    () => {
      record({ kind: "save", route: `/${s.fd.get("kind")}`, ms: performance.now() - at });
      set(s.cid, { status: "saved" });
      refresh();
      setTimeout(() => drop(s.cid), 4000);
    },
    () => set(s.cid, { status: "failed" }),
  );
}

// Unsent entries would be lost if the page closed: ask first
if (typeof window !== "undefined")
  window.addEventListener("beforeunload", (e) => {
    if (saves.some((s) => s.status !== "saved")) e.preventDefault();
  });

/**
 * A form that saves instantly. `action` still works without JavaScript (it saves and redirects);
 * with JavaScript, the entry goes to /api/save in the background while the app is already on `to`.
 */
export function InstantForm({
  action,
  kind,
  to = "/home",
  currency,
  className,
  children,
}: {
  action: (fd: FormData) => Promise<void>;
  /** Which entry this form adds; /api/save picks the save by it */
  kind: "expense" | "cash";
  to?: string;
  /** The family's currency, for the amount shown on the banner */
  currency: string;
  className?: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  return (
    <form
      action={action}
      className={className}
      onSubmit={(e) => {
        const form = e.currentTarget;
        if (!form.checkValidity()) return;
        const fd = new FormData(form);
        const amount = Number(String(fd.get("amount") ?? "").replace(/[^\d.]/g, ""));
        // Odd input: let the normal save run so the server's answer shows
        if (!(amount > 0)) return;
        e.preventDefault();
        const cid = crypto.randomUUID();
        fd.set("cid", cid);
        fd.set("kind", kind);
        const s: Save = { cid, label: money(Math.round(amount), currency), status: "saving", fd };
        saves = [...saves, s];
        emit();
        router.push(to);
        run(s, router.refresh);
      }}
    >
      {children}
    </form>
  );
}

/** On Home: what is being saved, what just got saved, and what could not be saved yet. */
export function SaveStatus() {
  const t = useT();
  const router = useRouter();
  const list = useSyncExternalStore(subscribe, () => saves, () => saves);
  if (!list.length) return null;
  return (
    <div className="space-y-2" role="status">
      {list.map((s) =>
        s.status === "failed" ? (
          <div key={s.cid} className="flex items-center gap-2 rounded-2xl bg-warn-soft px-4 py-3 text-base font-bold">
            <span className="min-w-0 flex-1">
              {s.label} · {t("saveFailed")}
            </span>
            <button type="button" className="flex shrink-0 items-center gap-1 rounded-full bg-card px-3 py-2 text-accent [box-shadow:var(--shadow)]" onClick={() => run(s, router.refresh)}>
              <RotateCcw size={16} /> {t("retry")}
            </button>
            <button type="button" aria-label="✕" className="shrink-0 p-1 text-muted" onClick={() => drop(s.cid)}>
              <X size={20} />
            </button>
          </div>
        ) : (
          <p key={s.cid} className="flex items-center justify-center gap-2 rounded-2xl bg-accent-soft px-4 py-3 text-lg font-bold text-accent-ink">
            {s.status === "saving" ? <Loader2 size={20} className="animate-spin" /> : <Check size={22} strokeWidth={2.6} />}
            {s.label} · {s.status === "saving" ? t("saving") : t("expenseSaved")}
          </p>
        ),
      )}
    </div>
  );
}
