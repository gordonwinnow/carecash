import Link from "next/link";
import { Check, Crown, UserPlus, UserRound } from "lucide-react";
import { db } from "@/lib/db";
import { getT, requireCtx } from "@/lib/ctx";
import { today } from "@/lib/format";
import { giveCash } from "../../../actions";
import { InstantForm } from "@/components/instant";
import { AmountInput, BackHeader, ChipGroup, Submit } from "@/components/ui";

/** Employers add money for a caretaker; a caretaker records money an employer handed her. */
export default async function NewCash({ searchParams }: { searchParams: Promise<{ to?: string }> }) {
  const { me } = await requireCtx();
  const { to } = await searchParams;
  const t = await getT();
  const isAdmin = me.role === "admin";
  const others = db
    .prepare("select id, name from member where family_id = ? and role = ? and active = 1 order by created_at")
    .all(me.family_id, isAdmin ? "caretaker" : "admin") as { id: string; name: string }[];
  // Employers can also put cash in their own pot
  if (isAdmin) others.push({ id: me.id, name: t("myself") });
  const title = isAdmin ? t("giveCash") : t("iGotMoney");
  const PersonIcon = isAdmin ? UserRound : Crown;
  return (
    <InstantForm action={giveCash} kind="cash" currency={me.currency} className="space-y-6">
      <BackHeader title={title} />
      <AmountInput autoFocus quick={[500, 1000, 2000, 3000, 5000, 10000]} />
      {others.length > 1 && (
        <div>
          <div className="label">{isAdmin ? t("giveTo") : t("fromWho")}</div>
          <ChipGroup
            name="who"
            cols={2}
            initial={others.some((c) => c.id === to) ? to : others[0]?.id}
            options={others.map((c) => ({ value: c.id, label: c.name, icon: c.id === me.id ? <Crown size={22} /> : <PersonIcon size={22} /> }))}
          />
        </div>
      )}
      {others.length === 1 && <input type="hidden" name="who" value={others[0].id} />}
      {/* No caregiver yet: the same "give to" row shows where the money goes, and the next step is one tap away */}
      {isAdmin && others.length === 1 && (
        <div>
          <div className="label">{t("giveTo")}</div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="chip min-h-16 flex-col !gap-1 py-2.5 text-base" aria-pressed="true">
              <Crown size={22} />
              <span className="leading-tight">{others[0].name}</span>
            </button>
            <Link href="/settings?invite=caretaker#invite" className="chip min-h-16 flex-col !gap-1 py-2.5 text-base">
              <UserPlus size={22} />
              <span className="leading-tight">{t("inviteCaretaker")}</span>
            </Link>
          </div>
        </div>
      )}
      <div>
        <label className="label" htmlFor="note">{t("note")}</label>
        <input id="note" name="note" className="field" maxLength={200} />
      </div>
      <div>
        <label className="label" htmlFor="date">{t("date")}</label>
        <input id="date" name="date" type="date" className="field" defaultValue={today()} max={today()} required />
      </div>
      <Submit className="btn-primary min-h-18 text-2xl" disabled={others.length === 0}>
        <Check size={26} strokeWidth={2.6} /> {title}
      </Submit>
    </InstantForm>
  );
}
