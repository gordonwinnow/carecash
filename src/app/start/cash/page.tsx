import Link from "next/link";
import { redirect } from "next/navigation";
import { HandCoins } from "lucide-react";
import { getT, requireAdmin } from "@/lib/ctx";
import { cashModelOf } from "@/lib/cash-model";
import { CashModelCards } from "@/components/cash-model";

/** Right after creating a family, once: how will you give household cash? Later changes are made in Settings. */
export default async function StartCash() {
  const { me } = await requireAdmin();
  if (cashModelOf(me.family_id) !== "unsure") redirect("/home");
  const t = await getT();
  return (
    <main className="mx-auto max-w-md space-y-6 px-5 pb-10 pt-[max(2.5rem,env(safe-area-inset-top))]">
      <div className="text-center">
        <span className="badge mx-auto h-20 w-20 rounded-3xl"><HandCoins size={40} /></span>
        <h1 className="mt-3 text-3xl font-extrabold">{t("cashQuestion")}</h1>
        <p className="mt-3 text-lg text-muted">{t("cashQuestionHint")}</p>
      </div>
      <CashModelCards t={t} first />
      <Link href="/home" className="block py-2 text-center text-base font-semibold text-accent">{t("cashSkip")}</Link>
    </main>
  );
}
