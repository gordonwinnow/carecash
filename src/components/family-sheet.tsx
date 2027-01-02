"use client";

import Link from "next/link";
import { useRef } from "react";
import { Check, Plus } from "lucide-react";
import { ActionButton } from "./ui";

export type FamilyChoice = {
  id: string;
  name: string;
  role: string;
  current: boolean;
  /** switchFamily bound to this family; the server checks the person belongs to it */
  choose: () => Promise<unknown>;
};

/** The first letter of a family's name, for its round icon. */
export function familyLetter(name: string) {
  return Array.from(name.trim())[0]?.toUpperCase() ?? "·";
}

function Letter({ name, size = 44 }: { name: string; size?: number }) {
  return (
    <span aria-hidden className="flex shrink-0 items-center justify-center rounded-full bg-accent-soft text-[17px] font-semibold text-accent-ink" style={{ width: size, height: size }}>
      {familyLetter(name)}
    </span>
  );
}

/**
 * Top right of home: the current family as a round letter. A tap opens a sheet from the bottom with each family the
 * person belongs to, their role there and a tick on this one; employers also get "create another family".
 */
export function FamilySheet({ families, label, newFamily }: { families: FamilyChoice[]; label: string; newFamily: string | null }) {
  const ref = useRef<HTMLDialogElement>(null);
  const current = families.find((f) => f.current) ?? families[0];
  if (!current) return null;
  return (
    <>
      <button type="button" aria-label={`${label}: ${current.name}`} aria-haspopup="dialog" onClick={() => ref.current?.showModal()} className="rounded-full">
        <Letter name={current.name} />
      </button>
      <dialog
        ref={ref}
        aria-label={label}
        // A tap on the dimmed backdrop (the dialog element itself, outside the panel) closes it
        onClick={(e) => e.target === ref.current && ref.current?.close()}
        className="fixed inset-x-0 bottom-0 top-auto m-0 mx-auto w-full max-w-xl rounded-t-[28px] bg-card p-0 text-ink backdrop:bg-black/40"
      >
        <div className="space-y-1 px-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">
          {families.map((f) =>
            f.current ? (
              <button key={f.id} type="button" onClick={() => ref.current?.close()} aria-current="true" className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left">
                <Row f={f} />
              </button>
            ) : (
              <ActionButton
                key={f.id}
                // Close first: home stays mounted after the switch, so an open sheet would stay up over the new family
                action={async () => {
                  ref.current?.close();
                  await f.choose();
                }}
                className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition active:bg-sunk">
                <Row f={f} />
              </ActionButton>
            ),
          )}
          {newFamily && (
            <Link href="/start" className="flex items-center gap-3 rounded-2xl px-3 py-2.5 text-[17px] font-semibold transition active:bg-sunk">
              <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sunk text-accent-ink">
                <Plus size={22} />
              </span>
              {newFamily}
            </Link>
          )}
        </div>
      </dialog>
    </>
  );
}

function Row({ f }: { f: FamilyChoice }) {
  return (
    <>
      <Letter name={f.name} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[17px] font-semibold">{f.name}</span>
        <span className="block text-[14px] text-muted">{f.role}</span>
      </span>
      {f.current && <Check size={22} strokeWidth={2.6} className="shrink-0 text-accent-ink" />}
    </>
  );
}
