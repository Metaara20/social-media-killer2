import { useCallback, useEffect, useState } from "react";
import { isNativeApp, planCreditStateInGuard } from "./guard";
import { PLAN_CREDIT_EVENT, readPlanCreditToday, type PlanCreditToday } from "./planCredit";
import { dayKey } from "./store";

/**
 * Today's plan credit for the badges: from the guard on the phone, from the
 * local preview record in the browser. Reloads on mount and whenever a tick
 * broadcasts PLAN_CREDIT_EVENT (or the window gets focus again).
 */
export function usePlanCreditState() {
  const [state, setState] = useState<PlanCreditToday>(() => readPlanCreditToday());

  const refresh = useCallback(() => {
    if (!isNativeApp()) {
      setState(readPlanCreditToday());
      return;
    }
    void planCreditStateInGuard().then((next) => {
      if (next) setState({ day: next.day || dayKey(), paid: next.paid, ids: next.ids });
      else setState(readPlanCreditToday());
    });
  }, []);

  useEffect(() => {
    refresh();
    const onChange = () => refresh();
    window.addEventListener(PLAN_CREDIT_EVENT, onChange);
    return () => window.removeEventListener(PLAN_CREDIT_EVENT, onChange);
  }, [refresh]);

  return { state, refresh, setState };
}
