// PATCH /api/finance-feed/recurring-expenses/:id: a monthly expense edited in
// TMC Finance (any of name, monthlyAmount, categoryId, paymentDay, isActive,
// notes). DELETE removes it. Takes FINANCE_WRITE_TOKEN (see
// lib/financeApp.ts).

import { eq } from "drizzle-orm";
import type { Env } from "../../../lib/auth";
import { getDb } from "../../../db";
import { deleteRecurringExpense, updateRecurringExpense } from "../../../db/finance";
import { recurringExpenses } from "../../../db/schema";
import { categoryExists, parseExpenseFields, pickExpenseFields } from "../../../lib/expenseFields";
import { financeAppDenied, onBehalfOf } from "../../../lib/financeApp";

function expenseId(params: Record<string, string | string[]>): number | null {
  const id = Number(params.id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

const notFound = () => Response.json({ error: "That expense isn't in the Tech Hub" }, { status: 404 });

export const onRequestPatch: PagesFunction<Env> = async ({ request, env, params }) => {
  const denied = await financeAppDenied(request, env, "write");
  if (denied) return denied;
  const id = expenseId(params);
  if (id == null) return Response.json({ error: "Invalid id" }, { status: 400 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return Response.json({ error: "Invalid JSON" }, { status: 400 });
  const parsed = parseExpenseFields(pickExpenseFields(body));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });

  const db = getDb(env.DB);
  const get = () => db.select().from(recurringExpenses).where(eq(recurringExpenses.id, id)).get();
  if (!(await get())) return notFound();
  if (!(await categoryExists(db, parsed.fields.categoryId))) {
    return Response.json({ error: "That category isn't in the Tech Hub" }, { status: 400 });
  }
  await updateRecurringExpense(db, id, parsed.fields);
  console.log(JSON.stringify({ msg: "finance app updated expense", id, fields: Object.keys(parsed.fields), by: onBehalfOf(request) }));
  return Response.json({ expense: await get() });
};

export const onRequestDelete: PagesFunction<Env> = async ({ request, env, params }) => {
  const denied = await financeAppDenied(request, env, "write");
  if (denied) return denied;
  const id = expenseId(params);
  if (id == null) return Response.json({ error: "Invalid id" }, { status: 400 });
  const db = getDb(env.DB);
  const found = await db.select({ id: recurringExpenses.id }).from(recurringExpenses).where(eq(recurringExpenses.id, id)).get();
  if (!found) return notFound();
  await deleteRecurringExpense(db, id);
  console.log(JSON.stringify({ msg: "finance app deleted expense", id, by: onBehalfOf(request) }));
  return Response.json({ ok: true });
};
