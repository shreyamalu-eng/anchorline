/** Timestamps are stored in UTC, trading dates are New York dates, and people are shown IST. */
export const nyDate = (d: Date | string) => new Date(d).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
export const ist = (d: Date | string) =>
  `${new Date(d).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })} IST`;
export const longDate = (isoDate: string) =>
  new Date(`${isoDate}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const hoursAgo = (hours: number, now = Date.now()) => new Date(now - hours * 3_600_000).toISOString();
