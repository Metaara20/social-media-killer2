import {
  creditPlanTaskInGuardResult,
  isNativeApp,
  planCreditStateInGuard,
  refreshGuard,
  type PlanCreditResult,
} from "./guard";
import { creditPlanTaskToday, readPlanCreditToday, type PlanCreditToday } from "./planCredit";
import { creditEarned } from "./store";

/**
 * Credits one confirmed Daily Plan task in the phone's guard or in the
 * browser preview and returns the minutes plus today's new credit state.
 * Only this credit runs here; the Notion tick is already done.
 */
export async function creditPlanTaskAnywhere(
  id: string,
  bonus: number,
  cap: number,
): Promise<{ result: PlanCreditResult; state: PlanCreditToday }> {
  if (isNativeApp()) {
    const result = await creditPlanTaskInGuardResult(id, bonus);
    if (result.ok) await refreshGuard();
    const next = await planCreditStateInGuard();
    const state: PlanCreditToday = next
      ? { day: next.day, paid: next.paid, ids: next.ids }
      : readPlanCreditToday();
    return { result, state };
  }
  const minutes = creditPlanTaskToday(id, bonus, cap);
  if (minutes > 0) creditEarned(minutes);
  return {
    result: { ok: true, minutes, debtMinutes: 0, accountMinutes: minutes, paidToday: 0, cap },
    state: readPlanCreditToday(),
  };
}
