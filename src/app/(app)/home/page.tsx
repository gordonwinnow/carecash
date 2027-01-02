import Link from "next/link";
import { SaveStatus } from "@/components/instant";
import { Banknote, Barcode as BarcodeIcon, Camera, Check, HandCoins, Hourglass, MessageCircle, Users, Wallet, HeartHandshake, Plus } from "lucide-react";
import { db } from "@/lib/db";
import { getLang, getT, householdBalance, requireCtx, signatureAck, type Member } from "@/lib/ctx";
import { cashModelOf, paidFirst } from "@/lib/cash-model";
import { day, money, TZ } from "@/lib/format";
import type { T } from "@/lib/i18n";
import { ackCash, ackRecord, confirmCash, deleteCash } from "../../actions";
import { ActionButton } from "@/components/ui";
import { SignAck } from "@/components/sign";
import { Barcode } from "@/components/barcode";
import { EntryRow, RowList, SectionHead, Empty } from "@/components/rows";
import { rowWho } from "@/lib/who";

type Cash = { id: string; amount: number; note: string | null; created_at: number; ack_at: number | null; giver: string; caretaker_id: string };
type Expense = { id: string; amount: number; category: string; note: string | null; photo: string | null; spent_at: number; member_id: string; who: string; edited_by: string | null };

export default async function Home({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const { me, memberships } = await requireCtx();
  const { saved } = await searchParams;
  const t = await getT();
  const lang = await getLang();
  const carrier = db.prepare("select carrier, carrier_photo from family where id = ?").get(me.family_id) as { carrier: string | null; carrier_photo: string | null };
  // Who recorded a row only shows when it says something: see rowWho
  const caretakerIds = (db.prepare("select id from member where family_id = ? and role = 'caretaker' and active = 1").all(me.family_id) as { id: string }[]).map((r) => r.id);
  // No family name, own name or role on screen: only someone in more than one family needs to see which one this is.
  // Screen readers still get a heading.
  const heading =
    memberships.length > 1 ? (
      <h1 className="mb-1 truncate text-[14px] text-muted">
        {me.family_name}
        <span className="sr-only"> · {me.name}</span>
      </h1>
    ) : (
      <h1 className="sr-only">
        {me.family_name} · {me.name}
      </h1>
    );
  const notice = (
    <>
      {/* Right after saving an expense: a clear "saved", so she doesn't have to spot the new row */}
      {saved && (
        <p role="status" className="flex items-center justify-center gap-2 rounded-2xl bg-accent-soft px-4 py-3 text-[17px] font-semibold text-accent-ink">
          <Check size={22} strokeWidth={2.6} /> {t("expenseSaved")}
        </p>
      )}
      <SaveStatus />
    </>
  );

  return (
    <div className="space-y-6">
      {me.role === "caretaker" ? (
        <CaretakerHome me={me} t={t} lang={lang} carrier={carrier} caretakerIds={caretakerIds} heading={heading} notice={notice} />
      ) : (
        <EmployerHome me={me} t={t} lang={lang} carrier={carrier} caretakerIds={caretakerIds} heading={heading} notice={notice} />
      )}
    </div>
  );
}

type HomeProps = {
  me: Member;
  t: T;
  lang: string;
  carrier: { carrier: string | null; carrier_photo: string | null };
  caretakerIds: string[];
  heading: React.ReactNode;
  notice: React.ReactNode;
};

/** A money card that needs a tap from this person: receive it, or confirm it was given. */
function PendingCard({ icon, title, amount, note, at, children }: { icon: React.ReactNode; title: string; amount: string; note: string | null; at: string; children: React.ReactNode }) {
  return (
    // One row: who gave it and when on the left, the amount on the right (lined up with the list amounts)
    <section className="space-y-4 rounded-[28px] bg-warn-soft px-[18px] pb-[18px] pt-4">
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-warn">{icon}</span>
        {/* Who, when and how much all in one type style; the amount sized like the list amounts */}
        <span className="min-w-0 text-[17px] font-semibold leading-snug">{title} · {at}</span>
        <span className="tabular ml-auto shrink-0 text-[17px] font-semibold">{amount}</span>
      </div>
      {children}
    </section>
  );
}

function CaretakerHome({ me, t, lang, carrier, caretakerIds, heading, notice }: HomeProps) {
  const pending = db
    .prepare(
      `select c.*, m.name as giver from cash c join member m on m.id = c.given_by
       where c.caretaker_id = ? and c.ack_at is null order by c.created_at`,
    )
    .all(me.id) as Cash[];
  // Salary an employer recorded for her, waiting for her to confirm
  const salaries = db
    .prepare(
      `select r.id, r.amount, r.date, r.method, m.name as payer from record r left join member m on m.id = r.created_by
       where r.caretaker_id = ? and r.kind = 'salary' and r.ack_at is null order by r.date`,
    )
    .all(me.id) as { id: string; amount: number; date: string; method: string | null; payer: string | null }[];
  // The family may ask her to sign instead of tapping when she receives money
  const sign = signatureAck(me.family_id);
  const b = householdBalance(me.family_id);
  // Her own low-balance line (default NT$1,000): the moment she may not dare to ask for more
  const low = (db.prepare("select low_threshold from member where id = ?").get(me.id) as { low_threshold: number }).low_threshold;
  const recent = db
    .prepare(
      `select e.*, m.name as who, (select em.name from audit a join member em on em.id = a.member_id where a.entity_id = e.id and a.action = 'update' order by a.at desc limit 1) as edited_by
       from expense e join member m on m.id = e.member_id where e.family_id = @fid order by spent_at desc limit 5`,
    )
    .all({ fid: me.family_id }) as Expense[];

  return (
    <>
      {/* Order: summary, anything waiting for her tap (rare, urgent), the barcode, then the actions */}
      <BalanceTop b={b} t={t} heading={heading} />
      {notice}

      {pending.map((c) => (
        <PendingCard key={c.id} icon={<HandCoins size={20} />} title={t("gaveYou", { name: c.giver })} amount={money(c.amount, me.currency)} note={c.note} at={day(c.created_at, lang)}>
          {sign ? (
            <SignAck action={ackCash.bind(null, c.id)} />
          ) : (
            <ActionButton action={ackCash.bind(null, c.id)} className="btn-good !font-semibold">
              <Check size={26} strokeWidth={2.6} /> {t("iReceived")}
            </ActionButton>
          )}
        </PendingCard>
      ))}
      {salaries.map((r) => (
        <PendingCard
          key={r.id}
          icon={<Wallet size={20} />}
          title={`${t("salaryPaid", { name: r.payer ?? "" })}${r.method ? ` · ${t(r.method === "transfer" ? "methodTransfer" : "methodCash")}` : ""}`}
          amount={money(r.amount, me.currency)}
          note={null}
          at={day(Date.parse(`${r.date}T12:00:00+08:00`), lang)}
        >
          {sign ? (
            <SignAck action={ackRecord.bind(null, r.id)} />
          ) : (
            <ActionButton action={ackRecord.bind(null, r.id)} className="btn-good !font-semibold">
              <Check size={26} strokeWidth={2.6} /> {t("iReceived")}
            </ActionButton>
          )}
        </PendingCard>
      ))}

      {/* The e-invoice barcode, right above "add expense": at the till she scans it, pays, then records the receipt. No tap needed; tapping opens it full size */}
      {(carrier.carrier || carrier.carrier_photo) && (
        <Link href="/carrier" aria-label={t("carrier")} className="block overflow-hidden rounded-3xl bg-white [box-shadow:var(--shadow)]">
          {carrier.carrier ? (
            // Full width so the bars stay wide enough to scan; the number small underneath
            <div className="px-5 pb-2.5 pt-4">
              <Barcode value={carrier.carrier} className="h-16" />
              <p className="tabular mt-1.5 text-center text-[14px] font-semibold tracking-[0.2em] text-[#1c1b19]">{carrier.carrier}</p>
            </div>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/photo/${carrier.carrier_photo}`} alt={t("carrier")} className="max-h-32 w-full object-contain" />
          )}
        </Link>
      )}

      {/* One row: the main action wide, "got money" as a short side button */}
      {/* While money is waiting for her "I received it", the side button is hidden: two "received" buttons made double counting easy */}
      <div className={`grid gap-3 ${pending.length ? "grid-cols-1" : "grid-cols-[1fr_auto]"}`}>
        <Link href="/expense/new" prefetch className="btn-primary min-h-20 px-4 text-xl !font-semibold leading-tight">
          <Camera size={26} className="shrink-0" /> {t("addExpense")}
        </Link>
        {pending.length === 0 && (
          <Link href="/cash/new" prefetch className="btn-tint min-h-20 w-auto flex-col !gap-1 px-4 text-[14px] !font-semibold leading-tight">
            <Banknote size={24} /> {t("gotMoneyShort")}
          </Link>
        )}
      </div>

      {recent.length === 0 ? (
        <FirstSteps t={t} />
      ) : (
        <>
          {/* Sunday: ask the employer to look at the week together (shown big in Chinese) */}
          {new Date().toLocaleDateString("en-US", { timeZone: TZ, weekday: "short" }) === "Sun" && (
            <Link href="/phrases?p=weekly-check" className="flex items-center gap-3 rounded-3xl bg-accent-soft px-[18px] py-4 text-[17px] font-semibold text-accent-ink">
              <MessageCircle size={22} className="shrink-0" />
              <span className="min-w-0 flex-1">{t("weeklyCaretaker")}</span>
            </Link>
          )}
          {/* Running low: one tap opens 「錢快用完了，可以再補一點嗎？」 big in Chinese for the employer */}
          {b.left < low && pending.length === 0 && (
            <Link href="/phrases?p=running-low" className="flex items-center gap-3 rounded-3xl bg-warn-soft px-[18px] py-4 text-[17px] font-semibold">
              <MessageCircle size={22} className="shrink-0 text-warn" />
              <span className="min-w-0 flex-1">{t("lowShowEmployer")}</span>
            </Link>
          )}
          <ExpenseList title={t("recent")} rows={recent} t={t} lang={lang} currency={me.currency} caretakerIds={caretakerIds} />
          {/* Sentences she may not dare to say (money running low, paid first), shown big in Chinese. In words, not an icon: she must find it without guessing */}
          <Link href="/phrases" className="flex items-center justify-center gap-2 py-1 text-[17px] font-semibold text-accent">
            <MessageCircle size={18} /> {t("showEmployer")}
          </Link>
        </>
      )}
    </>
  );
}

/** A caretaker with no expenses yet: three short steps in her language, instead of an empty list. */
function FirstSteps({ t }: { t: T }) {
  const steps = [t("firstStep1"), t("firstStep2"), t("firstStep3")];
  return (
    <section className="card space-y-4">
      <h2 className="text-xl font-semibold">{t("firstTitle")}</h2>
      <ol className="space-y-3">
        {steps.map((s, i) => (
          <li key={i} className="flex gap-3 text-[17px] leading-snug">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-[17px] font-semibold text-on-accent">{i + 1}</span>
            <span className="pt-0.5">{s}</span>
          </li>
        ))}
      </ol>
      <Link href="/expense/new" prefetch className="btn-tint !font-semibold">
        <Camera size={22} /> {t("firstCta")}
      </Link>
      <Link href="/phrases" className="btn-tint !font-semibold">
        <MessageCircle size={22} /> {t("showEmployer")}
      </Link>
    </section>
  );
}

function EmployerHome({ me, t, lang, carrier, caretakerIds, heading, notice }: HomeProps) {
  const caretakers = db
    .prepare("select * from member where family_id = ? and role = 'caretaker' and active = 1 order by created_at")
    .all(me.family_id) as Member[];
  const recent = db
    .prepare(
      `select e.*, m.name as who, (select em.name from audit a join member em on em.id = a.member_id where a.entity_id = e.id and a.action = 'update' order by a.at desc limit 1) as edited_by from expense e join member m on m.id = e.member_id
       where e.family_id = ? order by spent_at desc limit 6`,
    )
    .all(me.family_id) as Expense[];

  // Money a caretaker recorded herself, waiting for an employer to confirm
  const toConfirm = db
    .prepare(
      `select c.*, m.name as giver from cash c join member m on m.id = c.caretaker_id
       where c.family_id = ? and c.created_by = c.caretaker_id and c.confirmed_at is null and m.role = 'caretaker' order by c.created_at`,
    )
    .all(me.family_id) as Cash[];

  // One balance for the household, whoever holds the cash, before or after a caretaker joined
  const b = householdBalance(me.family_id);
  // How this family gives cash decides what the screen leads with; null and "unsure" keep the usual one
  const model = cashModelOf(me.family_id);
  // Cash handed to a caretaker that she hasn't confirmed yet, per caretaker
  const waiting = db
    .prepare(
      `select m.name, sum(c.amount) as total from cash c join member m on m.id = c.caretaker_id
       where c.family_id = ? and c.ack_at is null and m.role = 'caretaker' group by c.caretaker_id order by m.created_at`,
    )
    .all(me.family_id) as { name: string; total: number }[];
  const inviteCard = caretakers.length === 0 && (
    <section className="card space-y-4 py-6 text-center">
      <span className="badge mx-auto h-16 w-16 rounded-3xl">
        <HeartHandshake size={32} />
      </span>
      <h2 className="text-xl font-semibold">{t("noCaretaker")}</h2>
      <p className="text-[17px] text-muted">{t("noCaretakerHint")}</p>
      <Link href="/settings?invite=caretaker#invite" className="btn-primary !font-semibold">
        <Plus size={24} /> {t("inviteCaretaker")}
      </Link>
      <Link href="/settings?invite=admin#invite" className="btn-tint !font-semibold">
        <Users size={22} /> {t("inviteAdmin")}
      </Link>
    </section>
  );

  // Top right: the handover phrases (only with a caregiver) as a round icon, then the e-invoice barcode, one tap away at checkout
  const hasCarrier = !!(carrier.carrier || carrier.carrier_photo);
  const actions =
    caretakers.length > 0 || hasCarrier ? (
      <>
        {caretakers.length > 0 && (
          <Link
            href={`/phrases?for=${caretakers[0].id}`}
            aria-label={t("phrasesTitle")}
            title={t("phrasesTitle")}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-card text-ink [box-shadow:var(--shadow)]"
          >
            <MessageCircle size={22} />
          </Link>
        )}
        {hasCarrier && (
          <Link href="/carrier" className="flex h-11 items-center gap-1.5 rounded-full bg-card px-4 text-[14px] font-semibold [box-shadow:var(--shadow)]">
            <BarcodeIcon size={18} /> {t("carrierShort")}
          </Link>
        )}
      </>
    ) : null;

  // Kept short on purpose: the summary, the add buttons, and recent spending
  return (
    <>
      {model === "self" ? (
        <PaidFirstTop owed={paidFirst(me.family_id)} b={b} t={t} heading={heading} actions={actions} />
      ) : (
        <BalanceTop b={b} t={t} heading={heading} actions={actions} />
      )}
      {notice}
      {/* A new family: inviting the caretaker is the first thing to do */}
      {inviteCard}
      <section className="space-y-3">
        {/* Cash given but not yet confirmed by the caretaker: without this the home screen looks like nothing happened */}
        {waiting.map((w) => (
          <p key={w.name} className="flex items-center gap-1.5 text-[14px] font-semibold text-warn">
            <Hourglass size={16} /> {t("waitingFor", { name: w.name, amount: money(w.total, me.currency) })}
          </p>
        ))}
        {/* One row: add household cash wide; expense (and, with a caretaker, other costs) as short side buttons */}
        <div className={`grid gap-2 ${caretakers.length ? "grid-cols-[1fr_auto_auto]" : "grid-cols-[1fr_auto]"}`}>
          {/* An employer who does the buying records spending first; giving cash moves to the side */}
          {model === "self" ? (
            <>
              <Link href="/expense/new" prefetch className="btn-primary min-h-20 px-4 text-xl !font-semibold leading-tight">
                <Camera size={26} className="shrink-0" /> {t("addExpense")}
              </Link>
              <Link href="/cash/new" prefetch className="btn-tint min-h-20 w-auto flex-col !gap-1 px-3 text-[14px] !font-semibold leading-tight">
                <Banknote size={24} /> {t("giveCash")}
              </Link>
            </>
          ) : (
            <>
              <Link href="/cash/new" prefetch className="btn-primary min-h-20 px-4 text-xl !font-semibold leading-tight">
                <Plus size={26} className="shrink-0" /> {t(model === "errand" ? "giveErrand" : "giveCash")}
              </Link>
              <Link href="/expense/new" prefetch className="btn-tint min-h-20 w-auto flex-col !gap-1 px-3 text-[14px] !font-semibold leading-tight">
                <Camera size={24} /> {t("expenseShort")}
              </Link>
            </>
          )}
          {caretakers.length > 0 && (
            <Link href="/more/new" prefetch className="btn-tint min-h-20 w-auto flex-col !gap-1 px-3 text-[14px] !font-semibold leading-tight">
              <Wallet size={24} /> {t("otherShort")}
            </Link>
          )}
        </div>
        {model === "errand" && <p className="break-keep text-balance px-1 text-[14px] text-muted">{t("cashErrandLine")}</p>}
      </section>
      {toConfirm.map((c) => (
        <PendingCard key={c.id} icon={<HandCoins size={20} />} title={t("selfAdded", { name: c.giver })} amount={money(c.amount, me.currency)} note={c.note} at={day(c.created_at, lang)}>
          <ActionButton action={confirmCash.bind(null, c.id)} className="btn-good !font-semibold">
            <Check size={26} strokeWidth={2.6} /> {t("confirmGave")}
          </ActionButton>
          <ActionButton action={deleteCash.bind(null, c.id, undefined)} confirm={t("confirmDelete")} className="w-full py-1 text-[17px] font-semibold text-muted">
            {t("delete")}
          </ActionButton>
        </PendingCard>
      ))}
      <ExpenseList title={t("recent")} rows={recent} t={t} lang={lang} currency={me.currency} caretakerIds={caretakerIds} />
    </>
  );
}

const n = (v: number) => `$${v.toLocaleString("en-US")}`;

/**
 * The top of home: a small label, the big number and one line under it on the left; the round buttons on the right,
 * level with the label, so a long number still gets the full width.
 */
function Top({ heading, label, amount, negative, sub, actions }: { heading: React.ReactNode; label: string; amount: string; negative?: boolean; sub: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section className="pt-1">
      {heading}
      <div className={`flex items-end justify-between gap-3 ${actions ? "min-h-11" : ""}`}>
        <p className="min-w-0 text-[17px] text-muted">{label}</p>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      <p className={`tabular mt-1 break-all text-[44px] font-semibold leading-none tracking-tight ${negative ? "text-bad" : ""}`}>{amount}</p>
      <p className="tabular mt-2 text-[17px] text-muted">{sub}</p>
    </section>
  );
}

/** Money left now, and what was spent in the last 7 days. */
function BalanceTop({ b, t, heading, actions }: { b: ReturnType<typeof householdBalance>; t: T; heading: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <Top
      heading={heading}
      label={t("remaining")}
      amount={`${b.left < 0 ? "−" : ""}${n(Math.abs(b.left))}`}
      negative={b.left < 0}
      sub={t("spentLine", { amount: n(b.week) })}
      actions={actions}
    />
  );
}

/**
 * For an employer who does the buying: what the caregiver has paid from her own pocket leads. The balance is one quiet
 * word, only while there is cash left: below zero it mostly counts the employer's own purchases, which nobody owes.
 */
function PaidFirstTop({ owed, b, t, heading, actions }: { owed: number; b: ReturnType<typeof householdBalance>; t: T; heading: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <Top
      heading={heading}
      label={t("paidFirst")}
      amount={n(owed)}
      sub={
        <>
          {b.left > 0 && (
            <>
              {t("remaining")} {n(b.left)} ·{" "}
            </>
          )}
          {t("spentLine", { amount: n(b.week) })}
        </>
      }
      actions={actions}
    />
  );
}

function ExpenseList({ title, rows, t, lang, currency, caretakerIds }: { title: string; rows: Expense[]; t: T; lang: string; currency: string; caretakerIds: string[] }) {
  return (
    <section>
      <SectionHead
        title={title}
        right={
          <Link href="/history" className="text-[17px] font-semibold text-accent">
            {t("seeAll")}
          </Link>
        }
      />
      {rows.length === 0 ? (
        <Empty>{t("nothingYet")}</Empty>
      ) : (
        <RowList>
          {rows.map((e) => {
            const who = rowWho(e.member_id, e.who, caretakerIds);
            return (
              <EntryRow
                key={e.id}
                href={`/expense/${e.id}`}
                icon={e.category}
                photo={e.photo}
                title={e.note || t(`cat_${e.category}` as never)}
                sub={`${who ? `${who} · ` : ""}${day(e.spent_at, lang)}`}
                amount={money(e.amount, currency)}
                edited={e.edited_by}
              />
            );
          })}
        </RowList>
      )}
    </section>
  );
}
