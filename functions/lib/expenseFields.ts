// Validates the editable fields of a recurring expense written by TMC
// Finance, for both create and update. Only the fields listed here reach the
// database, so a request can't set ids or timestamps, and each one is
// checked for shape.

import { eq } from "drizzle-orm";
import type { DB } from "../db";
import { expenseCategories, type NewRecurringExpenseRow } from "../db/schema";

type Fields = Partial<NewRecurringExpenseRow>;
export type ExpenseFieldsResult = { ok: true; fields: Fields } | { ok: false; error: string };

const ALLOWED = ["name", "monthlyAmount", "categoryId", "paymentDay", "isActive", "notes"];

export function parseExpenseFields(body: Record<string, unknown>): ExpenseFieldsResult {
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);
  const fail = (error: string): ExpenseFieldsResult => ({ ok: false, error });
  const f: Fields = {};

  if (has("name")) {
    if (typeof body.name !== "string" || !body.name.trim()) return fail("Name can't be empty");
    if (body.name.trim().length > 120) return fail("Keep the name under 120 characters");
    f.name = body.name.trim();
  }
  if (has("monthlyAmount")) {
    const a = body.monthlyAmount;
    if (typeof a !== "number" || !Number.isFinite(a) || a < 0 || a > 10_000_000) return fail("Invalid monthly amount");
    // To the cent, like retainers.
    f.monthlyAmount = Math.round(a * 100) / 100;
  }
  if (has("categoryId")) {
    const c = body.categoryId;
    if (c !== null && (typeof c !== "number" || !Number.isInteger(c) || c < 1)) return fail("Invalid category");
    f.categoryId = c as number | null;
  }
  if (has("paymentDay")) {
    const d = body.paymentDay;
    if (d !== null && (typeof d !== "number" || !Number.isInteger(d) || d < 1 || d > 31)) return fail("Payment day is 1 to 31");
    f.paymentDay = d as number | null;
  }
  if (has("isActive")) {
    if (typeof body.isActive !== "boolean") return fail("Invalid status");
    f.isActive = body.isActive;
  }
  if (has("notes")) {
    const n = body.notes;
    if (n !== null && typeof n !== "string") return fail("Invalid notes");
    f.notes = typeof n === "string" && n.trim() ? n.trim().slice(0, 1000) : null;
  }
  return { ok: true, fields: f };
}

/** Only the fields an expense edit may carry. */
export function pickExpenseFields(body: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(body).filter(([k]) => ALLOWED.includes(k)));
}

/** True when the category is unset or one the hub has. */
export async function categoryExists(db: DB, id: number | null | undefined): Promise<boolean> {
  if (id == null) return true;
  return (await db.select({ id: expenseCategories.id }).from(expenseCategories).where(eq(expenseCategories.id, id)).get()) != null;
}
