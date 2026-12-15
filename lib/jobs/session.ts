import { getConfig } from "../config";
import { learn } from "../learning/learn";
import { findTrades, loadContext, pilotCalendar, snapshot } from "./entries";
import { cancelStrayBuys, exitDue, isFlat, trimOversized } from "./exits";
import { handleInbox } from "./inbox";
import { reconcile } from "./reconcile";
import { noteMissedRun } from "./schedule";
import type { RunState } from "./state";
import { sendWrapUp } from "./wrapup";

const exitContext = (calendar: string[]) => ({ calendar, pilotEnd: getConfig().PILOT_END });

/** Mid-session: fix anything overdue or oversized first, then look for confirmed fresh news. */
export async function intraday(s: RunState): Promise<void> {
  await reconcile(s);
  await learn(s);
  await handleInbox(s);
  const calendar = await pilotCalendar();
  await noteMissedRun(s, calendar);
  await exitDue(s, s.conditions, exitContext(calendar), { overdueOnly: true });
  await trimOversized(s, s.conditions, exitContext(calendar));
  // Loaded after the sales, so sizing uses the cash and positions that resulted.
  await findTrades(s, await loadContext(s, s.slot === 1 ? "intraday1" : "intraday2"), { windowHours: 3, minMovePct: 0 });
  // Only feeds the dashboard's chart, so a failure here must not fail a run that has already traded.
  await snapshot(s).catch(() => s.notes.push("The mid-session portfolio figure could not be saved."));
}

/** Last hour: sell what has reached its limit. On the final day, sell everything and prove the account is empty. */
export async function preclose(s: RunState): Promise<void> {
  await reconcile(s);
  await handleInbox(s);
  const calendar = await pilotCalendar();
  await noteMissedRun(s, calendar);
  await cancelStrayBuys(s);
  await exitDue(s, s.conditions, exitContext(calendar));
  await trimOversized(s, s.conditions, exitContext(calendar));
  if (s.today >= getConfig().PILOT_END && !s.dryRun && !(await isFlat())) {
    s.urgent.push("The account still holds positions after the final sale. Please close them by hand in the Alpaca paper account before the market closes.");
  }
  await reconcile(s);
}

/** After the close: final fills, learning and the day's snapshot. On the last day, the wrap-up email. */
export async function postclose(s: RunState): Promise<void> {
  await reconcile(s);
  await noteMissedRun(s, await pilotCalendar());
  await learn(s);
  await snapshot(s);
  if (s.today >= getConfig().PILOT_END) await sendWrapUp(s);
}
