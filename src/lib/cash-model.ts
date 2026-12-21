import "server-only";
import { db } from "./db";

/**
 * The first-run question 「家用金怎麼給？」: how a family gives household cash. It changes only what the employer's
 * home screen leads with, never how anything is recorded or added up.
 * - lump:   one sum, topped up when it runs out (how the app has always worked)
 * - errand: money per errand, change returned
 * - self:   the employer buys; the caregiver only records small amounts she pays first
 *
 * Kept in family.cash_model. "unsure": asked, not answered (works as lump). null: never asked, which is every
 * family made before the question or while it is off; they see no change anywhere.
 */
export const CASH_MODELS = ["lump", "errand", "self"] as const;
export type CashModel = (typeof CASH_MODELS)[number];
export const isCashModel = (v: unknown): v is CashModel => CASH_MODELS.includes(v as CashModel);

/** The switch: off unless the server setting CASH_QUESTION is "1". Turning it off again puts every family back on today's screens. */
export const cashQuestionOn = () => process.env.CASH_QUESTION === "1";

/** This family's answer; null when the question is off or was never put to them. */
export function cashModelOf(familyId: string): CashModel | "unsure" | null {
  if (!cashQuestionOn()) return null;
  const v = (db.prepare("select cash_model from family where id = ?").get(familyId) as { cash_model: string | null } | undefined)?.cash_model;
  return isCashModel(v) || v === "unsure" ? v : null;
}

/** What the caregivers have paid from their own pocket: their spending, minus the household cash they confirmed receiving. Never below 0. */
export function paidFirst(familyId: string) {
  const r = db
    .prepare(
      `select
        (select coalesce(sum(e.amount), 0) from expense e join member m on m.id = e.member_id where m.family_id = @fid and m.role = 'caretaker') -
        (select coalesce(sum(c.amount), 0) from cash c join member m on m.id = c.caretaker_id where m.family_id = @fid and m.role = 'caretaker' and c.ack_at is not null) as owed`,
    )
    .get({ fid: familyId }) as { owed: number };
  return Math.max(0, r.owed);
}
