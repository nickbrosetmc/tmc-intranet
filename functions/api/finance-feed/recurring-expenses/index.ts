// POST /api/finance-feed/recurring-expenses: a monthly expense added in TMC
// Finance, where expenses are edited now. { name, monthlyAmount,
// categoryId?, paymentDay?, isActive?, notes? }. Takes FINANCE_WRITE_TOKEN
// (see lib/financeApp.ts).

import type { Env } from "../../../lib/auth";
import { getDb } from "../../../db";
import { createRecurringExpense } from "../../../db/finance";
import { categoryExists, parseExpenseFields, pickExpenseFields } from "../../../lib/expenseFields";
import { financeAppDenied, onBehalfOf } from "../../../lib/financeApp";

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const denied = await financeAppDenied(request, env, "write");
  if (denied) return denied;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return Response.json({ error: "Invalid JSON" }, { status: 400 });
  const parsed = parseExpenseFields(pickExpenseFields(body));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const f = parsed.fields;
  if (!f.name || f.monthlyAmount === undefined) {
    return Response.json({ error: "Name and monthly amount are required" }, { status: 400 });
  }

  const db = getDb(env.DB);
  if (!(await categoryExists(db, f.categoryId))) return Response.json({ error: "That category isn't in the Tech Hub" }, { status: 400 });
  const created = await createRecurringExpense(db, {
    name: f.name,
    monthlyAmount: f.monthlyAmount,
    categoryId: f.categoryId ?? null,
    paymentDay: f.paymentDay ?? null,
    isActive: f.isActive ?? true,
    notes: f.notes ?? null,
  });
  console.log(JSON.stringify({ msg: "finance app created expense", id: created.id, by: onBehalfOf(request) }));
  return Response.json({ expense: created }, { status: 201 });
};
