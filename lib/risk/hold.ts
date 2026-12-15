/**
 * Trading-day arithmetic over Alpaca's calendar. Dates are ISO strings in New York time, so plain string
 * comparison is correct and no timezone conversion can shift a day.
 */
function indexOfDay(date: string, calendar: readonly string[]): number {
  const i = calendar.indexOf(date);
  // Guessing here could hold a position past its limit, so fail loudly.
  if (i === -1) throw new Error(`${date} is not a trading day in the supplied calendar`);
  return i;
}

/** Entry day counts as day 1. */
export function tradingDaysHeld(entryDate: string, today: string, calendar: readonly string[]): number {
  const held = indexOfDay(today, calendar) - indexOfDay(entryDate, calendar) + 1;
  if (held < 1) throw new Error(`entry date ${entryDate} is after ${today}`);
  return held;
}

/** Last trading day by whose close the position must be sold; never later than the pilot end. */
export function holdUntil(entryDate: string, maxDays: number, calendar: readonly string[], pilotEnd: string): string {
  const day = calendar[indexOfDay(entryDate, calendar) + maxDays - 1];
  if (!day && calendar.at(-1)! < pilotEnd) throw new Error("calendar does not extend far enough");
  return !day || day > pilotEnd ? pilotEnd : day;
}

/** True when the pre-close job must sell today. Also true if a limit was already missed. */
export function mustExitToday(
  entryDate: string, today: string, maxDays: number, calendar: readonly string[], pilotEnd: string,
): boolean {
  return today >= pilotEnd || tradingDaysHeld(entryDate, today, calendar) >= maxDays;
}
