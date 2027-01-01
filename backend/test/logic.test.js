import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertCycleJoinable, assertWithdrawable, contributionQuote, contributionRounds, countMonthsInclusive, countTurns, currentCycleRound, DEFAULT_AMOUNTS, drawTurn, halvesPerTurn, lateDaysPastDue, normalizePhone, openTurns, paidContributionCount, paidContributionRounds, parseMonthRange, paymentOutcome, payoutAmount, projectedTurns, roundDueDate, validateContributionRounds, validateCycleStart,
} from '../src/logic.js';
import { payOut } from '../src/payments.js';
import { csvCell, paymentCsv, reportDateRange } from '../src/reports.js';

const amounts = DEFAULT_AMOUNTS;
const roster = (full, half) => [
  ...Array.from({ length: full }, (_, i) => ({ user: `f${i}`, plan: 'FULL' })),
  ...Array.from({ length: half }, (_, i) => ({ user: `h${i}`, plan: 'HALF' })),
];

test('turns and payouts balance: money in equals money out', () => {
  assert.deepEqual(amounts, { FULL: 2000, HALF: 100 });
  const k = halvesPerTurn(amounts);
  const members = roster(3, k * 2);
  const { turns, payoutIntervalMonths } = validateCycleStart(members, amounts, 10);
  const moneyIn = members.reduce((sum, m) => sum + amounts[m.plan] * 10, 0);
  const moneyOut = members.reduce((sum, m) => sum + payoutAmount(m.plan, amounts, 10), 0);
  assert.equal(turns, 5);
  assert.equal(payoutIntervalMonths, 2);
  assert.equal(moneyIn, moneyOut);
});

test('rejects amounts or rosters that cannot be shared fairly', () => {
  assert.throws(() => halvesPerTurn({ FULL: 2000, HALF: 300 }));
  assert.throws(() => halvesPerTurn({ FULL: 1000, HALF: 1000 }));
  assert.throws(() => countTurns(roster(2, 3), amounts));
});

test('month ranges are inclusive and projected turns account for partial half-name groups', () => {
  const range = parseMonthRange('2027-11', '2028-02');
  assert.equal(range.months, 4);
  assert.equal(range.startMonth, '2027-11');
  assert.equal(range.endMonth, '2028-02');
  assert.equal(range.startDate.toISOString(), '2027-11-01T00:00:00.000Z');
  assert.equal(range.endDate.toISOString(), '2028-02-29T23:59:59.999Z');
  assert.equal(countMonthsInclusive('2027-04', '2027-04'), 1);
  assert.equal(projectedTurns(roster(2, 21), amounts), 4);
  assert.throws(() => countMonthsInclusive('2027-03', '2027-02'), /on or after/);
  assert.throws(() => parseMonthRange('2027-13', '2028-01'), /valid month/);
});

test('payout turns are spaced evenly across the selected cycle months', () => {
  const range = parseMonthRange('2027-01', '2027-12');
  assert.equal(range.months, 12);
  const full = validateCycleStart(roster(3, 0), amounts, range.months);
  assert.deepEqual(full, { turns: 3, payoutIntervalMonths: 4 });
  assert.equal(payoutAmount('FULL', amounts, range.months), 24000);

  const half = validateCycleStart(roster(0, 60), amounts, range.months);
  assert.deepEqual(half, { turns: 3, payoutIntervalMonths: 4 });
  assert.equal(payoutAmount('HALF', amounts, range.months), 1200);
  assert.equal(20 * payoutAmount('HALF', amounts, range.months), 24000);
  assert.equal(60 * payoutAmount('HALF', amounts, range.months), 72000);

  assert.throws(() => validateCycleStart(roster(1, 0), amounts, 12), /at least two members/);
  assert.throws(() => validateCycleStart(roster(1, 2), amounts, 12), /Half names must be a multiple/);
  assert.throws(() => validateCycleStart(roster(5, 0), amounts, 12), /cannot be split evenly/);
});

test('selected contribution months are unique and batch payment tracking counts every month once', () => {
  assert.deepEqual(validateContributionRounds([4, 2], 12), [2, 4]);
  assert.throws(() => validateContributionRounds([2, 2], 12), /only be selected once/);
  assert.throws(() => validateContributionRounds([13], 12), /outside this cycle/);
  assert.throws(() => validateContributionRounds([], 12), /Select one or more/);
  const payments = [
    { user: 'alice', direction: 'in', status: 'success', round: 1, rounds: [1, 2] },
    { user: 'alice', direction: 'in', status: 'success', round: 1, rounds: [2] },
    { user: 'bob', direction: 'in', status: 'success', round: 1 },
    { user: 'bob', direction: 'in', status: 'pending', round: 2 },
  ];
  assert.deepEqual([...paidContributionRounds(payments, 'alice')].sort(), [1, 2]);
  assert.equal(paidContributionCount(payments, 2), 3);
  assert.deepEqual(contributionRounds({ round: 3 }), [3]);
});

test('current contribution month follows the Cameroon calendar and stays within the cycle', () => {
  assert.equal(currentCycleRound('2027-01', 12, new Date('2027-01-01T00:00:00.000Z')), 1);
  assert.equal(currentCycleRound('2027-01', 12, new Date('2027-01-31T23:30:00.000Z')), 2);
  assert.equal(currentCycleRound('2027-01', 12, new Date('2026-12-31T00:00:00.000Z')), null);
  assert.equal(currentCycleRound('2027-01', 12, new Date('2028-03-01T00:00:00.000Z')), null);
});

test('members can join an active cycle only before its first draw or payment', () => {
  assert.doesNotThrow(() => assertCycleJoinable('open', roster(1, 0), false));
  assert.doesNotThrow(() => assertCycleJoinable('active', roster(1, 0), false));
  assert.throws(() => assertCycleJoinable('active', [{ user: 'f0', plan: 'FULL', position: 1 }], false), /roster is locked/);
  assert.throws(() => assertCycleJoinable('active', roster(2, 0), true), /roster is locked/);
  assert.throws(() => assertCycleJoinable('completed', roster(2, 0), false), /closed to new members/);
});

test('500 random draws with reshuffles always fill every turn exactly', () => {
  for (let run = 0; run < 500; run += 1) {
    const members = roster(run % 5, 20 * (1 + (run % 4)));
    const turns = countTurns(members, amounts);
    const order = [...members].sort(() => Math.random() - 0.5);
    for (const m of order) {
      drawTurn(members, m.user, amounts, turns);
      if (Math.random() < 0.5 && openTurns(members, m.user, amounts, turns).some((t) => t !== m.position)) {
        drawTurn(members, m.user, amounts, turns);
      }
    }
    for (let t = 1; t <= turns; t += 1) {
      const sum = members.filter((m) => m.position === t).reduce((s, m) => s + amounts[m.plan], 0);
      assert.equal(sum, amounts.FULL, `run ${run}, turn ${t}`);
    }
  }
});

test('only one reshuffle is allowed', () => {
  const members = roster(4, 0);
  drawTurn(members, 'f0', amounts, 4);
  drawTurn(members, 'f0', amounts, 4);
  assert.throws(() => drawTurn(members, 'f0', amounts, 4));
});

test('monthly due dates are the 27th and contribution quotes include charges and late fines', () => {
  const due = roundDueDate('2027-01-01', 'monthly', 1);
  assert.equal(due.toISOString().slice(0, 10), '2027-01-27');
  assert.equal(roundDueDate('2027-01-31', 'monthly', 2).toISOString().slice(0, 10), '2027-02-27');
  assert.equal(roundDueDate('2027-01-01', 'weekly', 3).toISOString().slice(0, 10), '2027-01-15');
  assert.equal(lateDaysPastDue(due, '2027-01-27T22:59:59.000Z'), 0);
  assert.equal(lateDaysPastDue(due, '2027-01-27T23:00:00.000Z'), 1);
  assert.equal(lateDaysPastDue(due, '2027-01-29T11:00:00.000Z'), 2);
  assert.deepEqual(contributionQuote(1000, due, '2027-01-27T23:00:00.000Z'), {
    amount: 1000,
    serviceFee: 100,
    lateDays: 1,
    lateFee: 100,
    total: 1200,
  });
  assert.equal(contributionQuote(2000, due, '2027-01-27T22:00:00.000Z').total, 2200);
  assert.equal(contributionQuote(100, due, '2027-01-27T22:00:00.000Z').serviceFee, 10);
});

test('phone numbers and payment replies', () => {
  assert.equal(normalizePhone('+237 6 70 00 00 00'), '670000000');
  assert.throws(() => normalizePhone('12345'));
  assert.equal(paymentOutcome('SUCCESS'), 'success');
  assert.equal(paymentOutcome('FAILED'), 'failed');
  assert.equal(paymentOutcome(undefined), 'pending');
});

test('Jangi payouts reject cash and require a MeSomb network', async () => {
  const cycle = { status: 'active' };
  await assert.rejects(() => payOut(null, { cycle, service: 'CASH' }), /cash is not supported/);
  await assert.rejects(() => payOut(null, { cycle, service: undefined }), /cash is not supported/);
});

test('report date filters include both complete UTC days and reject invalid ranges', () => {
  const range = reportDateRange('2027-01-01', '2027-01-31').createdAt;
  assert.equal(range.$gte.toISOString(), '2027-01-01T00:00:00.000Z');
  assert.equal(range.$lt.toISOString(), '2027-02-01T00:00:00.000Z');
  assert.throws(() => reportDateRange('2027-02-01', '2027-01-01'));
  assert.throws(() => reportDateRange('2027-02-30', '2027-03-01'));
});

test('CSV report escapes quotes and neutralizes spreadsheet formulas', () => {
  assert.equal(csvCell('=1+1'), '"\'=1+1"');
  assert.equal(csvCell('A "quoted" name'), '"A ""quoted"" name"');
  assert.match(paymentCsv({
    reference: 'ref',
    createdAt: new Date('2027-01-01T00:00:00.000Z'),
    user: { name: '=2+2', phone: '670000000' },
    cycle: { name: 'January Jangi' },
    direction: 'in',
    status: 'success',
    amount: 2000,
  }), /"'=2\+2"/);
});

test('automatic savings withdrawals include pending reserves in available balance', () => {
  assert.doesNotThrow(() => assertWithdrawable(5000, 1000, 4000));
  assert.throws(() => assertWithdrawable(5000, 1000, 4001), /available savings/);
  assert.throws(() => assertWithdrawable(5000, 0, 0), /whole number/);
  assert.throws(() => assertWithdrawable(5000, 0, 12.5), /whole number/);
});
