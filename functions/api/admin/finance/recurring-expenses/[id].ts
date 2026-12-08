// Monthly expenses are edited and removed in TMC Finance now, which writes
// them through /api/finance-feed/recurring-expenses/:id; the hub refuses.

import { isResponse, requireAdmin } from "../../../../lib/admin";
import type { Env } from "../../../../lib/auth";
import { editedInFinance } from "../../../../lib/financeApp";

export const onRequestPatch: PagesFunction<Env> = async ({ request, env }) => {
  const session = await requireAdmin(request, env);
  if (isResponse(session)) return session;
  return editedInFinance("Expenses are edited", "/expenses");
};

export const onRequestDelete: PagesFunction<Env> = async ({ request, env }) => {
  const session = await requireAdmin(request, env);
  if (isResponse(session)) return session;
  return editedInFinance("Expenses are removed", "/expenses");
};
