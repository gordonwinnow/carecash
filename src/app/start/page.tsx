import { redirect } from "next/navigation";
import { ChevronLeft, House } from "lucide-react";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { getCtx, getT } from "@/lib/ctx";
import { createFamily } from "../actions";
import { Submit } from "@/components/ui";
import { LanguagePicker, SignOutButton } from "@/components/settings";

export default async function Start() {
  const { user, me } = await getCtx();
  if (!user) redirect("/sign-in");
  // Opened an invite earlier (see src/proxy.ts): join that family instead of creating one
  const join = (await cookies()).get("cc_join")?.value;
  if (join) {
    const inv = db.prepare("select family_id from invite where code = ? and expires_at > ?").get(join, Date.now()) as { family_id: string } | undefined;
    if (inv && !db.prepare("select 1 from member where family_id = ? and user_id = ? and active = 1").get(inv.family_id, user.id)) redirect(`/join/${join}`);
  }
  const t = await getT();
  return (
    <main className="mx-auto max-w-md space-y-6 px-5 pb-10 pt-[max(1.25rem,env(safe-area-inset-top))]">
      <div className="flex items-center justify-between">
        {me ? <a href="/home" className="flex h-12 w-12 items-center justify-center rounded-full bg-card [box-shadow:var(--shadow)]" aria-label="Back"><ChevronLeft size={26} /></a> : <span />}
        <LanguagePicker compact />
      </div>
      <div className="text-center">
        <span className="badge mx-auto h-20 w-20 rounded-3xl"><House size={40} /></span>
        <h1 className="mt-3 text-3xl font-extrabold">{t("startTitle")}</h1>
        <p className="mt-3 text-lg text-muted">{t("startHint")}</p>
      </div>
      <form action={createFamily} className="card space-y-4">
        <div>
          <label className="label" htmlFor="name">{t("familyName")}</label>
          <input id="name" name="name" className="field" placeholder={t("familyNamePh")} required maxLength={60} />
        </div>
        <Submit>{t("createFamily")}</Submit>
      </form>
      <SignOutButton />
    </main>
  );
}
