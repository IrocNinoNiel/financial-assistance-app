export const awardPrefix = (batchNumber: number): string => `AWD-${String(batchNumber).padStart(3, "0")}-`;

/** AWD-<batch>-<sequence>: one above the highest sequence issued, so a number is never reused. */
export const nextAwardNumber = (batchNumber: number, issued: string[]): string => {
  const highest = issued.reduce((max, n) => Math.max(max, Number(/(\d+)$/.exec(n)?.[1] ?? 0)), 0);
  return `${awardPrefix(batchNumber)}${String(highest + 1).padStart(4, "0")}`;
};

/** Seats still free: the award limit or what the fund can pay in full, minus the seats used. */
export const seatsAvailable = (s: { limit: number; fund: number; allowance: number; used: number }): number => {
  // In centavos, so 0.1-style rounding errors cannot cost a seat.
  const affordable = Math.floor(Math.round(s.fund * 100) / Math.round(s.allowance * 100));
  return Math.max(Math.min(s.limit, affordable) - s.used, 0);
};
