import { randomUUID } from 'node:crypto';
import {
  AppError, contributionQuote, normalizePhone, paidContributionCount, payoutAmount,
  roundDueDate, validateContributionRounds, validateCycleStart,
} from './logic.js';
import { Cycle, Payment, User } from './models.js';

async function reserve(fields) {
  try {
    return await Payment.create({ ...fields, reference: randomUUID() });
  } catch (error) {
    if (error.code === 11000) throw new AppError(409, 'This payment is already paid or being processed');
    throw error;
  }
}

/** Send a saved pending payment to MeSomb. A lost reply leaves it pending, never failed. */
async function send(gateway, payment) {
  const call = payment.direction === 'in' ? gateway.collect : gateway.deposit;
  try {
    const result = await call({
      amount: payment.amount,
      service: payment.service,
      phone: payment.phone,
      ref: payment.reference,
    });
    await settle(payment, result);
  } catch (error) {
    console.error(`MeSomb call failed for ${payment.reference}:`, error.message);
    payment.note = 'No clear reply from MeSomb. Do not pay again; it is being checked.';
    await payment.save();
  }
  return Payment.findById(payment._id);
}

async function settle(payment, { status, gatewayId }) {
  // Only a pending payment can change, so a late reply cannot undo a final one.
  await Payment.updateOne(
    { _id: payment._id, status: 'pending' },
    { status, ...(gatewayId && { gatewayId }) },
  );
  if (status === 'success' && payment.direction === 'out') await closeIfDone(payment.cycle);
}

async function closeIfDone(cycleId) {
  const cycle = await Cycle.findById(cycleId);
  const paid = await Payment.countDocuments({ cycle: cycleId, direction: 'out', status: 'success' });
  if (cycle && paid === cycle.members.length) {
    cycle.status = 'completed';
    await cycle.save();
  }
}

export async function refresh(gateway, payment) {
  if (payment.status === 'pending') await settle(payment, await gateway.check(payment.reference));
  return Payment.findById(payment._id);
}

/** A member may pay one or more distinct monthly contributions in one checkout. */
export async function payContribution(gateway, { cycle, user, phone, service, rounds }) {
  if (cycle.status !== 'active') throw new AppError(409, 'Payments open when the cycle starts');
  const me = cycle.members.find((m) => String(m.user) === String(user._id));
  if (!me) throw new AppError(403, 'You are not in this cycle');
  const { turns } = validateCycleStart(cycle.members, cycle.amounts, cycle.months);
  if (turns !== cycle.turns) throw new AppError(409, 'The payout roster changed; ask the administrator to confirm the cycle before paying.');
  const selectedRounds = validateContributionRounds(rounds, cycle.months);
  const existing = await Payment.find({
    cycle: cycle._id,
    user: user._id,
    direction: 'in',
    status: { $in: ['pending', 'success'] },
    $or: [{ round: { $in: selectedRounds } }, { rounds: { $in: selectedRounds } }],
  }, 'round rounds');
  if (existing.length) {
    const unavailable = new Set(existing.flatMap((payment) =>
      (Array.isArray(payment.rounds) && payment.rounds.length ? payment.rounds : [payment.round])));
    const overlap = selectedRounds.filter((round) => unavailable.has(round));
    throw new AppError(409, `Month${overlap.length === 1 ? '' : 's'} ${overlap.join(', ')} already paid or being processed.`);
  }
  const asOf = new Date();
  const monthlyBreakdown = selectedRounds.map((round) => {
    const dueDate = roundDueDate(cycle.startDate, cycle.frequency, round);
    const quote = contributionQuote(cycle.amounts[me.plan], dueDate, asOf);
    return {
      round,
      month: `${dueDate.getUTCFullYear()}-${String(dueDate.getUTCMonth() + 1).padStart(2, '0')}`,
      dueDate,
      contributionAmount: quote.amount,
      serviceFee: quote.serviceFee,
      lateDays: quote.lateDays,
      lateFee: quote.lateFee,
      total: quote.total,
    };
  });
  const contributionAmount = monthlyBreakdown.reduce((sum, item) => sum + item.contributionAmount, 0);
  const serviceFee = monthlyBreakdown.reduce((sum, item) => sum + item.serviceFee, 0);
  const lateDays = monthlyBreakdown.reduce((sum, item) => sum + item.lateDays, 0);
  const lateFee = monthlyBreakdown.reduce((sum, item) => sum + item.lateFee, 0);
  const payment = await reserve({
    direction: 'in',
    cycle: cycle._id,
    user: user._id,
    round: selectedRounds[0],
    rounds: selectedRounds,
    monthlyBreakdown,
    amount: contributionAmount + serviceFee + lateFee,
    contributionAmount,
    serviceFee,
    lateDays,
    lateFee,
    phone: normalizePhone(phone),
    service,
  });
  return send(gateway, payment);
}

/** Admin pays a member their pot, only after everyone has paid that round. */
export async function payOut(gateway, { cycle, userId, method, service, note }) {
  if (cycle.status !== 'active') throw new AppError(409, 'This cycle is not active');
  if (cycle.members.some((m) => !m.position)) throw new AppError(409, 'Every member needs a position first');
  const { turns, payoutIntervalMonths } = validateCycleStart(cycle.members, cycle.amounts, cycle.months);
  if (turns !== cycle.turns) throw new AppError(409, 'The payout roster changed; confirm the cycle before issuing payouts.');
  const member = cycle.members.find((m) => String(m.user) === String(userId));
  if (!member) throw new AppError(404, 'Member not in this cycle');
  const round = member.position;

  // Turns are paid in order, and every round up to this one must be fully collected.
  const earlier = cycle.members.filter((m) => m.position < round);
  const earlierPaid = await Payment.countDocuments({
    cycle: cycle._id, direction: 'out', status: 'success', round: { $lt: round },
  });
  if (earlierPaid < earlier.length) throw new AppError(409, 'Pay the earlier turns first');
  const payoutMonth = round * payoutIntervalMonths;
  const contributions = await Payment.find({
    cycle: cycle._id, direction: 'in', status: 'success', round: { $lte: payoutMonth },
  }, 'user round rounds direction status');
  const collected = paidContributionCount(contributions, payoutMonth);
  const expected = cycle.members.length * payoutMonth;
  if (collected < expected) {
    throw new AppError(409, `Payout turn ${round} opens after month ${payoutMonth}; still missing ${expected - collected} monthly contribution(s).`);
  }

  // No more reshuffling once money starts going out.
  if (cycle.members.some((m) => !m.locked)) {
    cycle.members.forEach((m) => { m.locked = true; });
    await cycle.save();
  }

  const user = await User.findById(userId);
  const payment = await reserve({
    direction: 'out',
    cycle: cycle._id,
    user: userId,
    round,
    amount: payoutAmount(member.plan, cycle.amounts, cycle.months),
    phone: user.phone,
    service: method === 'cash' ? 'CASH' : service,
    note,
  });
  if (method === 'cash') {
    await settle(payment, { status: 'success' });
    return Payment.findById(payment._id);
  }
  return send(gateway, payment);
}

/** Re-check anything still pending once a minute. */
export function watchPending(gateway) {
  setInterval(async () => {
    try {
      const pending = await Payment.find({ status: 'pending', service: { $ne: 'CASH' } }).limit(50);
      for (const payment of pending) {
        await refresh(gateway, payment).catch((e) => console.error(e.message));
      }
    } catch (error) {
      console.error('Pending check failed:', error.message);
    }
  }, 60_000).unref();
}

export { settle };
