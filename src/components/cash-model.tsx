import { HandCoins, ShoppingBag, Wallet } from "lucide-react";
import { chooseCashModel } from "@/app/actions";
import type { T } from "@/lib/i18n";

const CHOICES = [
  { value: "lump", icon: Wallet, title: "cashLump", line: "cashLumpLine" },
  { value: "errand", icon: HandCoins, title: "cashErrand", line: "cashErrandLine" },
  { value: "self", icon: ShoppingBag, title: "cashSelf", line: "cashSelfLine" },
] as const;

/** 「家用金怎麼給？」: three cards, one tap picks. `first`: on the way to a new family's home screen; otherwise in Settings. */
export function CashModelCards({ t, current, first }: { t: T; current?: string | null; first?: boolean }) {
  return (
    <form action={chooseCashModel} className="space-y-3">
      {first && <input type="hidden" name="first" value="1" />}
      {CHOICES.map(({ value, icon: Icon, title, line }) => (
        <button
          key={value}
          type="submit"
          name="model"
          value={value}
          aria-pressed={first ? undefined : current === value}
          className={`flex w-full items-center gap-4 rounded-3xl p-4 text-left ${first ? "bg-card [box-shadow:var(--shadow)]" : current === value ? "bg-accent-soft outline-2 outline-accent" : "bg-sunk"}`}
        >
          <span className="badge h-12 w-12 shrink-0 rounded-2xl"><Icon size={24} /></span>
          <span className="min-w-0">
            <span className="block text-xl font-extrabold">{t(title)}</span>
            <span className="mt-0.5 block text-base text-muted">{t(line)}</span>
          </span>
        </button>
      ))}
    </form>
  );
}
