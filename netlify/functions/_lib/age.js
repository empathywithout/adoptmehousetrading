// Birth month/year checks for the 13+ account rule (COPPA).
//
// We ask for month and year only and never store them: callers keep just the
// fact that the check happened (profiles.age_checked_at) or refuse the
// account. With no day, someone born in month M of year Y turns 13 somewhere
// inside month M of year Y+13, so they count as 13 only from the month after.
// That errs toward "under 13", which is the safe side.

export function parseBirth(month, year, now = new Date()) {
  const m = Number(month);
  const y = Number(year);
  const cy = now.getUTCFullYear();
  const cm = now.getUTCMonth() + 1;
  if (!Number.isInteger(m) || m < 1 || m > 12) return null;
  if (!Number.isInteger(y) || y < cy - 120 || y > cy) return null;
  if (y === cy && m > cm) return null; // in the future
  return { month: m, year: y };
}

export function isUnder13(birth, now = new Date()) {
  const cy = now.getUTCFullYear();
  const cm = now.getUTCMonth() + 1;
  const y13 = birth.year + 13;
  return cy < y13 || (cy === y13 && cm <= birth.month);
}

export const UNDER_13_MESSAGE =
  "Accounts on AdoptMeHouseTrading are for players 13 and up. You can still browse houses, values, listings, trades and guides without one.";
