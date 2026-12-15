"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, PenLine } from "lucide-react";
import { setAckMode } from "@/app/actions";
import { useT } from "./i18n";

/**
 * "I received it" with a signature: opens a pad, she signs with her finger, the PNG goes with the confirmation.
 * `action` is a server action already bound to the cash or salary id.
 */
export function SignAck({ action }: { action: (sig: string) => Promise<void> }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [pending, start] = useTransition();
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const c = canvas.current;
    if (!open || !c) return;
    const r = c.getBoundingClientRect();
    c.width = r.width * 2;
    c.height = r.height * 2;
    const g = c.getContext("2d")!;
    g.scale(2, 2);
    g.lineWidth = 3;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.strokeStyle = "#1c1b19";
  }, [open]);

  const point = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const draw = (e: React.PointerEvent) => {
    if (!last.current) return;
    const g = canvas.current!.getContext("2d")!;
    const p = point(e);
    g.beginPath();
    g.moveTo(last.current.x, last.current.y);
    g.lineTo(p.x, p.y);
    g.stroke();
    last.current = p;
    setDrawn(true);
  };
  const clear = () => {
    const c = canvas.current!;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    setDrawn(false);
  };

  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="btn-good">
        <PenLine size={24} strokeWidth={2.4} /> {t("signToReceive")}
      </button>
    );
  return (
    <div className="space-y-3">
      <p className="text-base font-semibold">{t("signHere")}</p>
      <canvas
        ref={canvas}
        aria-label={t("signHere")}
        className="h-40 w-full touch-none rounded-2xl bg-white [box-shadow:inset_0_0_0_2px_var(--line)]"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          last.current = point(e);
        }}
        onPointerMove={draw}
        onPointerUp={() => (last.current = null)}
        onPointerCancel={() => (last.current = null)}
      />
      <div className="grid grid-cols-[auto_1fr] gap-2">
        <button type="button" onClick={clear} className="btn-tint w-auto px-5">
          {t("signClear")}
        </button>
        <button
          type="button"
          disabled={!drawn || pending}
          onClick={() =>
            start(async () => {
              await action(canvas.current!.toDataURL("image/png"));
              router.refresh();
            })
          }
          className="btn-good disabled:opacity-50"
        >
          <Check size={24} strokeWidth={2.6} /> {t("signConfirm")}
        </button>
      </div>
    </div>
  );
}

/** Settings: how caretakers confirm money they received (employers only). */
export function AckModeSwitch({ initial }: { initial: "tap" | "signature" }) {
  const t = useT();
  const router = useRouter();
  const [mode, setMode] = useState(initial);
  const [pending, start] = useTransition();
  const pick = (m: "tap" | "signature") =>
    start(async () => {
      setMode(m);
      await setAckMode(m);
      router.refresh();
    });
  return (
    <div className="space-y-3">
      <p className="text-base text-muted">{t("ackModeHint")}</p>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t("ackModeTitle")}>
        {(["tap", "signature"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            disabled={pending}
            onClick={() => pick(m)}
            className={`min-h-12 rounded-2xl px-3 text-base font-bold ${mode === m ? "bg-accent text-on-accent" : "bg-sunk"}`}
          >
            {m === "tap" ? t("ackModeTap") : t("ackModeSign")}
          </button>
        ))}
      </div>
    </div>
  );
}
