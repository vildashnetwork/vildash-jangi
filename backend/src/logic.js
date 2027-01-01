// Pure Jangi rules (no database, no network) so they can be tested on their own.
import { randomInt } from 'node:crypto';

export const DEFAULT_AMOUNTS = Object.freeze({ FULL: 2000, HALF: 100 });

export class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** How many half names make one full turn. */
export function halvesPerTurn({ FULL, HALF }) {
  if (![FULL, HALF].every((n) => Number.isInteger(n) && n > 0)) {
    throw new AppError(400, 'Amounts must be whole numbers above zero');
  }
  if (HALF >= FULL || FULL % HALF !== 0) {
    throw new AppError(400, 'The full amount must divide exactly by the half amount');
  }
  return FULL / HALF;
}

/** Number of payout turns (rounds) for a roster. Throws if half names cannot be grouped. */
export function countTurns(members, amounts) {
  const k = halvesPerTurn(amounts);
  const full = members.filter((m) => m.plan === 'FULL').length;
  const half = members.filter((m) => m.plan === 'HALF').length;
  if (half % k !== 0) {
    throw new AppError(409, `Half names must be a multiple of ${k}. There are ${half} now.`);
  }
  return full + half / k;
}

export function projectedTurns(members, amounts) {
  const k = halvesPerTurn(amounts);
  const full = members.filter((member) => member.plan === 'FULL').length;
  const half = members.filter((member) => member.plan === 'HALF').length;
  return full + Math.ceil(half / k);
}

function parseCalendarMonth(value) {
  if (typeof value !== 'string' || !/^(\d{4})-(\d{2})$/.test(value)) {
    throw new AppError(400, 'Choose a start and end month');
  }
  const [year, month] = value.split('-').map(Number);
  if (year < 100 || month < 1 || month > 12) throw new AppError(400, 'Choose a valid month');
  return { year, month };
}

export function countMonthsInclusive(startMonth, endMonth) {
  const start = parseCalendarMonth(startMonth);
  const end = parseCalendarMonth(endMonth);
  const months = (end.year - start.year) * 12 + end.month - start.month + 1;
  if (months < 1) throw new AppError(400, 'End month must be on or after start month');
  return months;
}

export function parseMonthRange(startMonth, endMonth) {
  const start = parseCalendarMonth(startMonth);
  const end = parseCalendarMonth(endMonth);
  return {
    startMonth,
    endMonth,
    startDate: new Date(Date.UTC(start.year, start.month - 1, 1)),
    endDate: new Date(Date.UTC(end.year, end.month, 0, 23, 59, 59, 999)),
    months: countMonthsInclusive(startMonth, endMonth),
  };
}

export function calculateMonthRange(startMonth, months) {
  if (!Number.isInteger(months) || months < 1) throw new AppError(400, 'The cycle must have at least one payout month');
  const start = parseCalendarMonth(startMonth);
  const endIndex = start.year * 12 + start.month - 1 + months - 1;
  const endYear = Math.floor(endIndex / 12);
  const endMonthNumber = endIndex % 12 + 1;
  if (endYear > 9999) throw new AppError(400, 'The calculated cycle end is outside the supported date range');
  const endMonth = `${String(endYear).padStart(4, '0')}-${String(endMonthNumber).padStart(2, '0')}`;
  return parseMonthRange(startMonth, endMonth);
}

export function validateCycleStart(members, amounts) {
  if (members.length < 2) throw new AppError(409, 'A Jangi cycle needs at least two members');
  return countTurns(members, amounts);
}

export function assertCycleJoinable(status, members, hasPayments) {
  if (!['open', 'active'].includes(status)) throw new AppError(409, 'This cycle is closed to new members');
  if (status === 'active' && (hasPayments || members.some((member) => member.position))) {
    throw new AppError(409, 'The first draw or payment has started, so the roster is locked. Ask the administrator about the next cycle.');
  }
}

/** What a member collects on their turn: exactly what they pay over the whole cycle. */
export const payoutAmount = (plan, amounts, turns) => amounts[plan] * turns;

/** Turn numbers this member can take without making it impossible for others to finish. */
export function openTurns(members, userId, amounts, turns) {
  const k = halvesPerTurn(amounts);
  const me = members.find((m) => String(m.user) === String(userId));
  const used = Array(turns + 1).fill(0);
  let fullsWaiting = 0;
  for (const m of members) {
    if (m === me) continue;
    if (m.position) used[m.position] += m.plan === 'FULL' ? k : 1;
    else if (m.plan === 'FULL') fullsWaiting += 1;
  }
  const need = me.plan === 'FULL' ? k : 1;
  const result = [];
  for (let t = 1; t <= turns; t += 1) {
    if (used[t] + need > k) continue;
    // Every full name still waiting needs a completely empty turn.
    let empty = 0;
    for (let i = 1; i <= turns; i += 1) if (i !== t && used[i] === 0) empty += 1;
    if (empty >= fullsWaiting) result.push(t);
  }
  return result;
}

/** Secure random draw. A member draws once and may reshuffle once. */
export function drawTurn(members, userId, amounts, turns, random = randomInt) {
  const me = members.find((m) => String(m.user) === String(userId));
  if (!me) throw new AppError(403, 'You are not in this cycle');
  if (me.draws >= 2 || me.locked) throw new AppError(409, 'Your position is already final');
  const choices = openTurns(members, userId, amounts, turns).filter((t) => t !== me.position);
  if (!choices.length) throw new AppError(409, 'No other position is free. Keep the one you have.');
  me.position = choices[random(choices.length)];
  me.draws = (me.draws || 0) + 1;
  me.locked = me.draws >= 2;
  return me.position;
}

export function roundDueDate(startDate, frequency, round) {
  const d = new Date(startDate);
  const step = round - 1;
  if (frequency === 'daily') d.setUTCDate(d.getUTCDate() + step);
  else if (frequency === 'weekly') d.setUTCDate(d.getUTCDate() + 7 * step);
  else {
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + step);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last));
  }
  return d;
}

/** Cameroon mobile number in the 9-digit local form MeSomb expects. */
export function normalizePhone(input) {
  const digits = String(input || '').replace(/\D/g, '').replace(/^237(?=6\d{8}$)/, '');
  if (!/^6\d{8}$/.test(digits)) throw new AppError(400, 'Enter a valid Cameroon mobile number (6XXXXXXXX)');
  return digits;
}

/**
 * Read a MeSomb reply. Only a clear answer changes a payment; anything else stays
 * pending, because guessing "failed" could make a member pay twice.
 */
export function paymentOutcome(status) {
  const s = String(status || '').toUpperCase();
  if (s === 'SUCCESS') return 'success';
  if (['FAILED', 'CANCELED', 'CANCELLED', 'ERRORED'].includes(s)) return 'failed';
  return 'pending';
}

export function assertWithdrawable(balance, reserved, amount) {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new AppError(400, 'Withdrawal amount must be a whole number above zero');
  }
  if (balance - reserved < amount) throw new AppError(409, 'Withdrawal exceeds your available savings');
}
