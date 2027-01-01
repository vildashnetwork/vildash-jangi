import { randomUUID } from 'node:crypto';
import { AppError, contributionQuote, normalizePhone, payoutAmount, roundDueDate, validateCycleStart } from './logic.js';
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

/** Member pays their oldest unpaid round. The amount always comes from the server. */
export async function payContribution(gateway, { cycle, user, phone, service }) {
  if (cycle.status !== 'active') throw new AppError(409, 'Payments open when the cycle starts');
  const me = cycle.members.find((m) => String(m.user) === String(user._id));
  if (!me) throw new AppError(403, 'You are not in this cycle');
  const { turns } = validateCycleStart(cycle.members, cycle.amounts, cycle.months);
  if (turns !== cycle.turns) throw new AppError(409, 'The payout roster changed; ask the administrator to confirm the cycle before paying.');
  const done = await Payment.find({ cycle: cycle._id, user: user._id, direction: 'in', status: 'success' });
  const paid = new Set(done.map((p) => p.round));
  let round = 1;
  while (paid.has(round)) round += 1;
  if (round > cycle.months) throw new AppError(409, 'You have paid every monthly contribution');
  const dueDate = roundDueDate(cycle.startDate, cycle.frequency, round);
  const quote = contributionQuote(cycle.amounts[me.plan], dueDate);
  const payment = await reserve({
    direction: 'in',
    cycle: cycle._id,
    user: user._id,
    round,
    amount: quote.total,
    contributionAmount: quote.amount,
    serviceFee: quote.serviceFee,
    lateDays: quote.lateDays,
    lateFee: quote.lateFee,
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
  const collected = await Payment.countDocuments({
    cycle: cycle._id, direction: 'in', status: 'success', round: { $lte: payoutMonth },
  });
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
