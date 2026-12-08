// GET /api/admin/finance/recurring-expenses: the monthly expenses, for the
// hub's Finance pages. They're added and edited in TMC Finance now, which
// writes them through /api/finance-feed/recurring-expenses; adding one here
// is refused.

import { isResponse, requireAdmin } from "../../../../lib/admin";
import type { Env } from "../../../../lib/auth";
import { getDb } from "../../../../db";
import { listRecurringExpenses } from "../../../../db/finance";
import { editedInFinance } from "../../../../lib/financeApp";

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const session = await requireAdmin(request, env);
  if (isResponse(session)) return session;
  return Response.json({ expenses: await listRecurringExpenses(getDb(env.DB)) });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const session = await requireAdmin(request, env);
  if (isResponse(session)) return session;
  return editedInFinance("Expenses are added", "/expenses");
};
