import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  admin, approved, checkPassword, hashPassword, signToken, signRecoveryToken,
  signedIn, userFromRecoveryToken,
} from './auth.js';
import {
  AppError, assertCycleJoinable, contributionQuote, contributionRounds, currentCycleRound,
  DEFAULT_AMOUNTS, drawTurn, halvesPerTurn, normalizePhone, paidContributionCount,
  paidContributionRounds, parseMonthRange, payoutAmount, projectedTurns, roundDueDate, validateCycleStart,
} from './logic.js';
import {
  Announcement, ChatAppearance, Cycle, FundAccount, FundTransaction, Message, Payment,
  PasskeyChallenge, PushToken, Setting, UploadPermit, User, WebPushSubscription,
} from './models.js';
import { broadcastChatAppearance, chatMessageView, getChatAppearance } from './chatRealtime.js';
import { payContribution, payOut, refresh, settle } from './payments.js';
import { paymentCsv, paymentCsvHeader, reportDateRange } from './reports.js';
import { contributeToFund, fundSnapshot, fundTotals, refreshFund, resolveFund, withdrawSavings } from './funds.js';
import {
  getWebPushPublicKey, isExpoPushToken, notifyUsers, sendPush, sendWebPush,
  validateWebPushSubscription,
} from './notifications.js';
import { createUploadSignature } from './cloudinaryUploads.js';
import { getLinkPreview, LinkPreviewError } from './chatLinkPreview.js';
import { createLiveKitParticipantToken } from './livekitToken.js';
import {
  authenticationOptions, consumeChallenge, registrationOptions, verifyAuthentication,
  verifyRegistration, validatePasskeyPlatform,
} from './passkeys.js';

const publicUser = (u) => ({
  id: String(u._id), name: u.name, phone: u.phone, role: u.role, status: u.status, plan: u.plan || null,
  passkeyRequired: Boolean(u.passkeyRequired),
  passkeys: (u.passkeys || []).map((passkey) => ({
    id: String(passkey._id),
    createdAt: passkey.createdAt,
    lastUsedAt: passkey.lastUsedAt || null,
  })),
});

async function recoveryUser(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  req.user = await userFromRecoveryToken(token);
  return req.user;
}

const text = (value, min, max, label) => {
  const s = typeof value === 'string' ? value.trim() : '';
  if (s.length < min || s.length > max) throw new AppError(400, `${label} must be ${min} to ${max} characters`);
  return s;
};
const oneOf = (value, list, label) => {
  if (!list.includes(value)) throw new AppError(400, `Choose a valid ${label}`);
  return value;
};

export async function getAmounts() {
  const saved = await Setting.findById('amounts');
  return saved?.value || { ...DEFAULT_AMOUNTS };
}

async function findCycle(id) {
  const cycle = await Cycle.findById(id);
  if (!cycle) throw new AppError(404, 'Cycle not found');
  return cycle;
}

async function getCurrentCycle() {
  const setting = await Setting.findById('currentCycle');
  if (setting?.value) {
    const selected = await Cycle.findById(setting.value);
    if (selected && selected.status !== 'archived') return selected;
  }

  const current = await Cycle.findOne({ status: { $in: ['open', 'active'] } }).sort({ createdAt: -1 })
    || await Cycle.findOne({ status: 'completed' }).sort({ createdAt: -1 });
  if (current) {
    await Setting.findOneAndUpdate(
      { _id: 'currentCycle' },
      { value: current._id },
      { upsert: true, new: true },
    );
  }
  return current;
}

async function assertCurrentCycle(cycle) {
  const current = await getCurrentCycle();
  if (!current || String(current._id) !== String(cycle._id)) {
    throw new AppError(409, 'This Jangi is no longer the current cycle');
  }
  return current;
}

/** A cycle plus everything the screens need. Phone numbers stay private. */
async function cycleView(cycle, viewer, currentCycleId) {
  const [users, payments] = await Promise.all([
    User.find({ _id: { $in: cycle.members.map((m) => m.user) } }),
    Payment.find({ cycle: cycle._id, status: { $ne: 'failed' } }),
  ]);
  const names = new Map(users.map((u) => [String(u._id), u.name]));
  const members = cycle.members.map((m) => {
    const id = String(m.user);
    const mine = payments.filter((p) => String(p.user) === id);
    return {
      id,
      name: names.get(id) || 'Member',
      plan: m.plan,
      position: m.position || null,
      draws: m.draws,
      locked: m.locked,
      paidRounds: paidContributionRounds(mine, id).size,
      payoutStatus: mine.find((p) => p.direction === 'out')?.status || null,
      payout: cycle.months ? payoutAmount(m.plan, cycle.amounts, cycle.months) : null,
    };
  });
  const fullMembers = cycle.members.filter((member) => member.plan === 'FULL').length;
  const halfMembers = cycle.members.filter((member) => member.plan === 'HALF').length;
  const halfGroupSize = halvesPerTurn(cycle.amounts);
  const actualTurns = fullMembers + halfMembers / halfGroupSize;
  const halfRosterComplete = halfMembers % halfGroupSize === 0;
  const hasDuration = Number.isInteger(cycle.months) && cycle.months > 0;
  const rosterReady = cycle.members.length >= 2
    && hasDuration
    && halfRosterComplete
    && actualTurns > 0
    && cycle.months % actualTurns === 0;
  const projected = projectedTurns(cycle.members, cycle.amounts);
  const estimatedPayoutIntervalMonths = hasDuration && projected > 0 && cycle.months % projected === 0
    ? cycle.months / projected
    : null;
  const payoutIntervalMonths = cycle.payoutIntervalMonths
    || (rosterReady ? cycle.months / actualTurns : estimatedPayoutIntervalMonths);
  const me = members.find((m) => m.id === String(viewer._id)) || null;
  const myPayments = me ? payments.filter((payment) =>
    String(payment.user) === me.id && payment.direction === 'in') : [];
  const paidRounds = paidContributionRounds(myPayments, me?.id);
  const pendingRounds = new Set(myPayments
    .filter((payment) => payment.status === 'pending')
    .flatMap(contributionRounds));
  const currentRound = cycle.months
    ? currentCycleRound(cycle.startMonth || cycle.startDate.toISOString().slice(0, 7), cycle.months)
    : null;
  const monthlyContributions = me && cycle.months
    ? Array.from({ length: cycle.months }, (_, index) => {
      const round = index + 1;
      const dueDate = roundDueDate(cycle.startDate, cycle.frequency, round);
      return {
        round,
        month: `${dueDate.getUTCFullYear()}-${String(dueDate.getUTCMonth() + 1).padStart(2, '0')}`,
        date: dueDate,
        ...(paidRounds.has(round)
          ? { status: 'paid' }
          : pendingRounds.has(round)
            ? { status: 'pending' }
            : { ...contributionQuote(cycle.amounts[me.plan], dueDate), status: 'unpaid' }),
      };
    })
    : [];
  const nextRound = monthlyContributions.find((contribution) => contribution.status === 'unpaid')?.round || null;
  const dueDate = nextRound ? roundDueDate(cycle.startDate, cycle.frequency, nextRound) : null;
  const quote = nextRound ? contributionQuote(cycle.amounts[me.plan], dueDate) : null;
  for (const member of members) {
    member.payoutAfterMonth = member.position && payoutIntervalMonths
      ? member.position * payoutIntervalMonths
      : null;
    member.payoutDate = member.payoutAfterMonth
      ? roundDueDate(cycle.startDate, cycle.frequency, member.payoutAfterMonth)
      : null;
    if (member.payoutAfterMonth) {
      const collected = paidContributionCount(payments, member.payoutAfterMonth);
      const expected = members.length * member.payoutAfterMonth;
      const earlierMembers = cycle.members.filter((candidate) =>
        candidate.position && candidate.position < member.position).length;
      const earlierPayouts = payments.filter((payment) =>
        payment.direction === 'out'
        && payment.status === 'success'
        && payment.round < member.position).length;
      member.payoutReady = collected >= expected && earlierPayouts >= earlierMembers;
    } else {
      member.payoutReady = false;
    }
  }
  return {
    id: String(cycle._id),
    name: cycle.name,
    frequency: cycle.frequency,
    startMonth: cycle.startMonth || null,
    endMonth: cycle.endMonth || null,
    startDate: cycle.startDate,
    endDate: cycle.endDate || null,
    months: cycle.months || null,
    projectedTurns: projected,
    estimatedPayoutIntervalMonths,
    payoutIntervalMonths: cycle.payoutIntervalMonths || null,
    rosterReady,
    fullMembers,
    halfMembers,
    isCurrent: currentCycleId ? String(cycle._id) === String(currentCycleId) : false,
    status: cycle.status,
    amounts: cycle.amounts,
    turns: cycle.turns || null,
    members,
    me,
    currentRound,
    monthlyContributions,
    nextDue: nextRound && {
      round: nextRound,
      date: dueDate,
      ...quote,
    },
  };
}

export function createRouter(gateway, { chatCallSessions } = {}) {
  const r = Router();
  const limit = rateLimit({ windowMs: 15 * 60_000, limit: 20 });

  r.get('/health', (_req, res) => res.json({ ok: true, payments: gateway.mock ? 'simulated' : 'live' }));

  r.post('/auth/register', limit, async (req, res) => {
    const name = text(req.body.name, 2, 80, 'Name');
    const phone = normalizePhone(req.body.phone);
    const password = text(req.body.password, 8, 100, 'Password');
    if (await User.exists({ phone })) throw new AppError(409, 'This number already has an account');
    const user = await User.create({ name, phone, passwordHash: await hashPassword(password) });

    try {
      await Setting.create({ _id: 'admin', value: user._id });
      user.role = 'admin';
      user.status = 'approved';
      await user.save();
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
    res.status(201).json({ token: signToken(user), user: publicUser(user) });
  });

  r.post('/auth/login', limit, async (req, res) => {
    const phone = normalizePhone(req.body.phone);
    const user = await User.findOne({ phone }).select('+passwordHash');
    if (!user || !(await checkPassword(String(req.body.password || ''), user.passwordHash))) {
      throw new AppError(401, 'Wrong number or password');
    }
    if (user.passkeyRequired) throw new AppError(403, 'Use your passkey to sign in, or choose passkey recovery');
    res.json({ token: signToken(user), user: publicUser(user) });
  });

  r.post('/auth/passkeys/login/options', limit, async (req, res) => {
    const platform = validatePasskeyPlatform(req.body.platform);
    const phone = normalizePhone(req.body.phone);
    const user = await User.findOne({ phone });
    if (!user || !user.passkeyRequired || !user.passkeys.length) {
      throw new AppError(401, 'Could not sign in with that number and passkey');
    }
    if (user.status === 'suspended') throw new AppError(403, 'This account is suspended');
    res.json(await authenticationOptions(user, platform));
  });

  r.post('/auth/passkeys/login/verify', limit, async (req, res) => {
    const challenge = await consumeChallenge(req.body.challengeId, 'login');
    const user = await User.findById(challenge.user);
    if (!user || user.status === 'suspended') throw new AppError(401, 'Passkey authentication failed');
    await verifyAuthentication(user, challenge, req.body.response);
    res.json({ token: signToken(user), user: publicUser(user) });
  });

  r.post('/auth/passkeys/recovery', limit, async (req, res) => {
    const phone = normalizePhone(req.body.phone);
    const user = await User.findOne({ phone }).select('+passwordHash');
    if (!user || !(await checkPassword(String(req.body.password || ''), user.passwordHash))) {
      throw new AppError(401, 'Wrong number or password');
    }
    if (!user.passkeyRequired) throw new AppError(409, 'This account does not need passkey recovery');
    if (user.status === 'suspended') throw new AppError(403, 'This account is suspended');
    res.json({ recoveryToken: signRecoveryToken(user) });
  });

  r.post('/auth/passkeys/recovery/options', limit, async (req, res) => {
    const user = await recoveryUser(req);
    if (!user.passkeyRequired) throw new AppError(409, 'Passkey recovery is not enabled for this account');
    const platform = validatePasskeyPlatform(req.body.platform);
    res.json(await registrationOptions(user, 'recovery', platform));
  });

  r.post('/auth/passkeys/recovery/verify', limit, async (req, res) => {
    const user = await recoveryUser(req);
    const challenge = await consumeChallenge(req.body.challengeId, 'recovery');
    if (String(challenge.user) !== String(user._id)) throw new AppError(401, 'Passkey recovery session expired');
    await verifyRegistration(user, challenge, req.body.response);
    res.json({ token: signToken(user), user: publicUser(user) });
  });

  r.use(signedIn);
  r.get('/me', (req, res) => res.json(publicUser(req.user)));

  r.post('/auth/passkeys/register/options', limit, async (req, res) => {
    const platform = validatePasskeyPlatform(req.body.platform);
    const user = await User.findById(req.user._id).select('+passwordHash');
    if (!user || !(await checkPassword(String(req.body.password || ''), user.passwordHash))) {
      throw new AppError(401, 'Confirm your password to add a passkey');
    }
    res.json(await registrationOptions(user, 'register', platform));
  });

  r.post('/auth/passkeys/register/verify', limit, async (req, res) => {
    const challenge = await consumeChallenge(req.body.challengeId, 'register');
    if (String(challenge.user) !== String(req.user._id)) throw new AppError(401, 'Passkey setup session expired');
    await verifyRegistration(req.user, challenge, req.body.response);
    res.json(publicUser(req.user));
  });

  r.post('/notifications/token', async (req, res) => {
    const token = text(req.body.token, 10, 220, 'Push token');
    if (!isExpoPushToken(token)) throw new AppError(400, 'Invalid Expo push token');
    await PushToken.findOneAndUpdate(
      { token },
      { user: req.user._id, token },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    res.status(204).end();
  });

  r.delete('/notifications/token', async (req, res) => {
    const token = text(req.body.token, 10, 220, 'Push token');
    await PushToken.deleteOne({ user: req.user._id, token });
    res.json({ ok: true });
  });

  r.use(approved);

  r.get('/notifications/web-vapid-key', (_req, res) => {
    try { res.json({ publicKey: getWebPushPublicKey() }); }
    catch { throw new AppError(503, 'Web push notifications are not configured on this server'); }
  });

  r.post('/notifications/web-subscription', limit, async (req, res) => {
    let subscription;
    try { subscription = validateWebPushSubscription(req.body); }
    catch (error) { throw new AppError(400, error.message); }
    try { getWebPushPublicKey(); }
    catch { throw new AppError(503, 'Web push notifications are not configured on this server'); }
    const existing = await WebPushSubscription.findOne({ endpoint: subscription.endpoint }).select('user');
    if (existing && String(existing.user) !== String(req.user._id)) {
      throw new AppError(409, 'This browser subscription is already linked to another account');
    }
    await WebPushSubscription.findOneAndUpdate(
      { endpoint: subscription.endpoint },
      { $set: { user: req.user._id, keys: subscription.keys, chatEnabled: true } },
      { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true },
    );
    res.status(204).end();
  });

  r.delete('/notifications/web-subscription', async (req, res) => {
    let url;
    try { url = new URL(text(req.body.endpoint, 8, 2048, 'Subscription endpoint')); }
    catch (error) { throw new AppError(400, error.message || 'Invalid subscription endpoint'); }
    await WebPushSubscription.deleteOne({ user: req.user._id, endpoint: url.href });
    res.json({ ok: true });
  });

  r.get('/notifications/chat', async (req, res) => {
    const [tokens, subscriptions] = await Promise.all([
      PushToken.find({ user: req.user._id }).select('chatEnabled').lean(),
      WebPushSubscription.find({ user: req.user._id }).select('chatEnabled').lean(),
    ]);
    const devices = [...tokens, ...subscriptions];
    res.json({
      enabled: devices.length > 0 && devices.every((device) => device.chatEnabled !== false),
      registered: devices.length > 0,
    });
  });

  r.put('/notifications/chat', async (req, res) => {
    if (typeof req.body.enabled !== 'boolean') throw new AppError(400, 'Choose whether chat notifications are enabled');
    await Promise.all([
      PushToken.updateMany({ user: req.user._id }, { $set: { chatEnabled: req.body.enabled } }),
      WebPushSubscription.updateMany({ user: req.user._id }, { $set: { chatEnabled: req.body.enabled } }),
    ]);
    const [hasPushToken, hasWebSubscription] = await Promise.all([
      PushToken.exists({ user: req.user._id }),
      WebPushSubscription.exists({ user: req.user._id }),
    ]);
    res.json({ enabled: req.body.enabled, registered: Boolean(hasPushToken || hasWebSubscription) });
  });

  r.post('/notifications/chat/test', limit, async (req, res) => {
    const [tokens, subscriptions] = await Promise.all([
      PushToken.distinct('token', { user: req.user._id, chatEnabled: { $ne: false } }),
      WebPushSubscription.find({ user: req.user._id, chatEnabled: { $ne: false } }).select('endpoint keys').lean(),
    ]);
    if (!tokens.length && !subscriptions.length) throw new AppError(409, 'Register a device for notifications and enable chat alerts first');
    const payload = {
      title: 'Vildash Jangi chat',
      body: 'Your chat notifications are working.',
      data: { screen: 'Chat' },
    };
    const results = await Promise.all([
      tokens.length ? sendPush(tokens, payload) : [],
      subscriptions.length ? sendWebPush(subscriptions, payload) : { sent: 0, invalid: [] },
    ]);
    const invalid = results[0];
    if (invalid.length) await PushToken.deleteMany({ user: req.user._id, token: { $in: invalid } });
    res.json({ sent: tokens.length - invalid.length + results[1].sent });
  });

  r.get('/amounts', async (_req, res) => res.json(await getAmounts()));

  r.get('/funds', async (req, res) => res.json(await fundSnapshot(req.user._id)));

  r.post('/funds/:fund/contribute', limit, async (req, res) => {
    const service = oneOf(req.body.service, ['MTN', 'ORANGE'], 'network');
    res.json(await contributeToFund(gateway, {
      user: req.user,
      fund: req.params.fund,
      amount: Number(req.body.amount),
      phone: req.body.phone,
      service,
    }));
  });

  r.post('/funds/savings/withdraw', limit, async (req, res) => {
    const service = oneOf(req.body.service, ['MTN', 'ORANGE'], 'network');
    res.json(await withdrawSavings(gateway, {
      user: req.user,
      amount: Number(req.body.amount),
      service,
    }));
  });

  r.post('/funds/transactions/:id/refresh', async (req, res) => {
    const transaction = await FundTransaction.findById(req.params.id);
    if (!transaction || String(transaction.user) !== String(req.user._id)) {
      throw new AppError(404, 'Fund transaction not found');
    }
    res.json(await refreshFund(gateway, transaction));
  });

  r.put('/me/plan', async (req, res) => {
    req.user.plan = oneOf(req.body.plan, ['FULL', 'HALF'], 'name');
    await req.user.save();
    res.json(publicUser(req.user));
  });

  r.get('/cycles', async (req, res) => {
    const cycle = await getCurrentCycle();
    res.json(cycle ? [await cycleView(cycle, req.user, cycle._id)] : []);
  });

  r.post('/cycles/:id/join', async (req, res) => {
    const cycle = await findCycle(req.params.id);
    const current = await assertCurrentCycle(cycle);
    const active = cycle.status === 'active';
    const hasPayments = active ? Boolean(await Payment.exists({ cycle: cycle._id })) : false;
    assertCycleJoinable(cycle.status, cycle.members, hasPayments);
    if (!req.user.plan) throw new AppError(409, 'Choose your name first');
    const mine = cycle.members.find((m) => String(m.user) === String(req.user._id));
    const proposedMembers = cycle.members.map((member) => ({
      plan: String(member.user) === String(req.user._id) ? req.user.plan : member.plan,
    }));
    if (!mine) proposedMembers.push({ plan: req.user.plan });
    if (active) {
      const turns = projectedTurns(proposedMembers, cycle.amounts);
      if (!cycle.months || cycle.months % turns !== 0) {
        throw new AppError(409, `The ${cycle.months || 'selected'}-month cycle cannot be split evenly across ${turns} payout turns. Adjust the cycle months or roster.`);
      }
      cycle.turns = turns;
      cycle.payoutIntervalMonths = cycle.months / turns;
    }
    if (mine) mine.plan = req.user.plan;
    else cycle.members.push({ user: req.user._id, plan: req.user.plan });
    await cycle.save();
    res.json(await cycleView(cycle, req.user, current._id));
  });

  r.post('/cycles/:id/draw', async (req, res) => {
    const cycle = await findCycle(req.params.id);
    const current = await assertCurrentCycle(cycle);
    if (cycle.status !== 'active') throw new AppError(409, 'The draw opens when the cycle starts');
    const { turns, payoutIntervalMonths } = validateCycleStart(cycle.members, cycle.amounts, cycle.months);
    if (cycle.turns !== turns) cycle.turns = turns;
    cycle.payoutIntervalMonths = payoutIntervalMonths;
    drawTurn(cycle.members, req.user._id, cycle.amounts, cycle.turns);
    await cycle.save(); // fails if someone else drew at the same moment
    res.json(await cycleView(cycle, req.user, current._id));
  });

  r.post('/cycles/:id/keep', async (req, res) => {
    const cycle = await findCycle(req.params.id);
    const current = await assertCurrentCycle(cycle);
    const me = cycle.members.find((m) => String(m.user) === String(req.user._id));
    if (!me?.position) throw new AppError(409, 'Draw a position first');
    me.locked = true;
    await cycle.save();
    res.json(await cycleView(cycle, req.user, current._id));
  });

  r.post('/cycles/:id/pay', limit, async (req, res) => {
    const cycle = await findCycle(req.params.id);
    await assertCurrentCycle(cycle);
    const service = oneOf(req.body.service, ['MTN', 'ORANGE'], 'network');
    res.json(await payContribution(gateway, {
      cycle, user: req.user, phone: req.body.phone, service, rounds: req.body.rounds,
    }));
  });

  r.get('/payments/mine', async (req, res) => {
    res.json(await Payment.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(100).populate('cycle', 'name'));
  });

  r.post('/payments/:id/refresh', async (req, res) => {
    const payment = await Payment.findById(req.params.id);
    if (!payment || (req.user.role !== 'admin' && String(payment.user) !== String(req.user._id))) {
      throw new AppError(404, 'Payment not found');
    }
    res.json(await refresh(gateway, payment));
  });

  r.get('/messages', async (req, res) => {
    const before = req.query.before ? { createdAt: { $lt: new Date(String(req.query.before)) } } : {};
    const messages = await Message.find(before).sort({ createdAt: -1 }).limit(50).populate('sender', 'name');
    res.json(messages.reverse());
  });

  r.get('/chat/messages', async (req, res) => {
    let before = null;
    if (req.query.before) {
      try {
        const decoded = Buffer.from(String(req.query.before), 'base64url').toString('utf8');
        before = JSON.parse(decoded);
      } catch {
        throw new AppError(400, 'Invalid message cursor');
      }
      if (!before?.date || !before?.id || !Number.isFinite(new Date(before.date).getTime())) {
        throw new AppError(400, 'Invalid message cursor');
      }
    }
    const filter = { deletedFor: { $ne: req.user._id } };
    if (before) filter.$or = [
      { createdAt: { $lt: new Date(before.date) } },
      { createdAt: new Date(before.date), _id: { $lt: before.id } },
    ];
    const rows = await Message.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(41)
      .populate('sender', 'name picture')
      .populate({ path: 'replyTo', select: 'text sender media deletedAt', populate: { path: 'sender', select: 'name picture' } });
    const hasMore = rows.length > 40;
    const page = rows.slice(0, 40);
    const messages = await Promise.all(page.reverse().map(chatMessageView));
    const oldest = page[0];
    res.json({
      messages,
      hasMore,
      nextCursor: hasMore && oldest
        ? Buffer.from(JSON.stringify({ date: oldest.createdAt.toISOString(), id: String(oldest._id) })).toString('base64url')
        : null,
    });
  });

  r.get('/chat/members', async (_req, res) => {
    const users = await User.find({ status: 'approved' }).select('name picture lastSeenAt').sort({ name: 1 });
    res.json({ members: users.map((user) => ({
      id: String(user._id), name: user.name, picture: user.picture || null, lastSeenAt: user.lastSeenAt || null,
    })) });
  });

  r.get('/chat/media', async (req, res) => {
    let before = null;
    if (req.query.before) {
      try { before = JSON.parse(Buffer.from(String(req.query.before), 'base64url').toString('utf8')); }
      catch { throw new AppError(400, 'Invalid media cursor'); }
      if (!before?.date || !before?.id || !Number.isFinite(new Date(before.date).getTime())) {
        throw new AppError(400, 'Invalid media cursor');
      }
    }
    const filter = {
      'media.0': { $exists: true },
      deletedAt: null,
      deletedFor: { $ne: req.user._id },
    };
    if (before) filter.$or = [
      { createdAt: { $lt: new Date(before.date) } },
      { createdAt: new Date(before.date), _id: { $lt: before.id } },
    ];
    const rows = await Message.find(filter).sort({ createdAt: -1, _id: -1 })
      .limit(61).populate('sender', 'name picture');
    const hasMore = rows.length > 60;
    const page = rows.slice(0, 60);
    const oldest = page[page.length - 1];
    res.json({
      media: page.flatMap((message) => message.media.map((asset) => ({
        ...asset.toObject(), member: {
          id: String(message.sender._id), name: message.sender.name, picture: message.sender.picture || null,
        },
        createdAt: message.createdAt,
      }))),
      hasMore,
      nextCursor: hasMore && oldest
        ? Buffer.from(JSON.stringify({ date: oldest.createdAt.toISOString(), id: String(oldest._id) })).toString('base64url')
        : null,
    });
  });

  r.get('/chat/members/:memberId/jangi-summary', async (req, res) => {
    if (!/^[a-f\d]{24}$/i.test(req.params.memberId)) throw new AppError(400, 'Invalid member');
    const member = await User.findOne({ _id: req.params.memberId, status: 'approved' }).select('name picture lastSeenAt');
    if (!member) throw new AppError(404, 'Jangi member not found');
    const [current, savings] = await Promise.all([
      getCurrentCycle(),
      FundAccount.findOne({ owner: member._id, fund: 'savings' }).select('balance'),
    ]);
    const isParticipant = Boolean(current?.members.some((item) => String(item.user) === String(member._id)));
    const currentMember = current?.members.find((item) => String(item.user) === String(member._id));
    const canSeePrivateDetails = String(member._id) === String(req.user._id) || req.user.role === 'admin';
    const currentView = current && isParticipant
      ? await cycleView(current, member, current._id)
      : null;
    const payouts = current && isParticipant && canSeePrivateDetails
      ? await Payment.find({ cycle: current._id, user: member._id, direction: 'out', status: { $ne: 'failed' } })
        .sort({ round: 1 }).lean()
      : null;
    res.json({
      member: {
        id: String(member._id), name: member.name, picture: member.picture || null,
        lastSeenAt: member.lastSeenAt || null,
      },
      cycle: current ? {
        id: String(current._id),
        name: current.name,
        status: current.status,
        startDate: current.startDate,
        endDate: current.endDate || null,
        durationMonths: current.months || null,
      } : null,
      isParticipant,
      draw: currentMember?.position ? {
        position: currentMember.position,
        draws: currentMember.draws || 0,
        finalized: Boolean(currentMember.locked),
      } : null,
      visibility: {
        contributions: canSeePrivateDetails,
        payouts: canSeePrivateDetails,
        savings: canSeePrivateDetails,
      },
      contributions: canSeePrivateDetails ? currentView?.monthlyContributions.map((item) => ({
        month: item.month,
        expectedAmount: item.amount,
        serviceFee: item.serviceFee,
        lateFee: item.lateFee,
        status: item.status,
        dueDate: item.date,
      })) || [] : null,
      payouts: payouts?.map((payment) => ({
        position: payment.round,
        amount: payment.amount,
        status: payment.status,
        scheduledDate: current ? roundDueDate(current.startDate, current.frequency, payment.round) : null,
        disbursedAt: payment.updatedAt || null,
      })) ?? null,
      savings: canSeePrivateDetails ? { balance: savings?.balance || 0 } : null,
    });
  });

  r.get('/chat/appearance', async (_req, res) => res.json(await getChatAppearance()));

  r.put('/chat/appearance', async (req, res) => {
    if (req.user.role !== 'admin') throw new AppError(403, 'Administrators only');
    const preset = oneOf(req.body.preset, ['classic', 'lagoon', 'violet', 'sunset'], 'appearance preset');
    const backgroundImage = req.body.backgroundImage == null ? null : text(req.body.backgroundImage, 1, 2000, 'Background image URL');
    const previous = await ChatAppearance.findById('group').select('backgroundImage');
    if (backgroundImage && backgroundImage !== previous?.backgroundImage) {
      let parsed;
      try { parsed = new URL(backgroundImage); } catch { throw new AppError(400, 'Invalid background image URL'); }
      const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
      const prefix = `/${cloudName}/image/upload/`;
      if (!cloudName || parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com'
        || !parsed.pathname.startsWith(prefix)) {
        throw new AppError(400, 'Chat backgrounds must be uploaded to the configured Cloudinary account');
      }
      const publicId = parsed.pathname.slice(prefix.length).replace(/^v\d+\//, '').replace(/\.[^/.]+$/, '');
      const permit = await UploadPermit.findOne({
        user: req.user._id,
        publicId,
        resourceType: 'image',
        expiresAt: { $gt: new Date() },
      });
      if (!permit) throw new AppError(403, 'Upload a new background image before selecting it');
      await UploadPermit.deleteOne({ _id: permit._id });
    }
    const saved = await ChatAppearance.findOneAndUpdate(
      { _id: 'group' }, { preset, backgroundImage }, { upsert: true, new: true, runValidators: true },
    );
    const appearance = { preset: saved.preset, backgroundImage: saved.backgroundImage || null };
    broadcastChatAppearance(appearance);
    res.json(appearance);
  });

  r.post('/chat/link-preview', limit, async (req, res) => {
    const url = text(req.body.url, 8, 2048, 'URL');
    try { res.json({ preview: await getLinkPreview(url) }); }
    catch (error) {
      if (error instanceof LinkPreviewError) throw new AppError(error.statusCode, error.message);
      throw new AppError(502, 'The link preview could not be loaded');
    }
  });

  r.post('/chat/calls/token', limit, async (req, res) => {
    if (!chatCallSessions || !process.env.LIVEKIT_URL || !process.env.LIVEKIT_API_KEY || !process.env.LIVEKIT_API_SECRET) {
      throw new AppError(503, 'Group video calls are not configured');
    }
    const roomName = text(req.body.roomName, 1, 120, 'Call room');
    const call = chatCallSessions.getForMember(roomName, String(req.user._id));
    if (!call) throw new AppError(403, 'Join the active Jangi call before requesting a video token');
    const token = await createLiveKitParticipantToken({
      apiKey: process.env.LIVEKIT_API_KEY,
      apiSecret: process.env.LIVEKIT_API_SECRET,
      roomName,
      memberId: String(req.user._id),
      memberName: req.user.name,
    });
    res.json({ url: process.env.LIVEKIT_URL, token, roomName });
  });

  r.post('/chat/uploads/signature', limit, async (req, res) => {
    const resourceType = oneOf(req.body.resourceType, ['image', 'raw', 'video'], 'upload type');
    const upload = createUploadSignature(req.user._id, resourceType);
    await UploadPermit.create({
      user: req.user._id,
      publicId: upload.publicId,
      resourceType,
      expiresAt: new Date(Date.now() + 15 * 60_000),
    });
    res.json(upload);
  });

  r.get('/announcements', async (_req, res) => {
    res.json(await Announcement.find().sort({ createdAt: -1 }).limit(20));
  });

  // ---------- Administrator ----------
  const a = Router();
  a.use(admin);

  a.get('/cycles', async (req, res) => {
    const [cycles, current] = await Promise.all([
      Cycle.find().sort({ createdAt: -1 }).limit(20),
      getCurrentCycle(),
    ]);
    res.json(await Promise.all(cycles.map((cycle) => cycleView(cycle, req.user, current?._id))));
  });

  a.get('/summary', async (_req, res) => {
    const [members, pending, activeCycles, sums, waiting] = await Promise.all([
      User.countDocuments({ status: 'approved' }),
      User.countDocuments({ status: 'pending' }),
      Cycle.countDocuments({ status: 'active' }),
      Payment.aggregate([{ $match: { status: 'success' } }, { $group: { _id: '$direction', total: { $sum: '$amount' } } }]),
      Payment.countDocuments({ status: 'pending' }),
    ]);
    const total = (d) => sums.find((s) => s._id === d)?.total || 0;
    res.json({ members, pending, activeCycles, collected: total('in'), paidOut: total('out'), waiting });
  });

  a.get('/funds', async (_req, res) => res.json(await fundTotals()));

  a.get('/funds/transactions', async (_req, res) => {
    res.json(await FundTransaction.find().sort({ createdAt: -1 }).limit(200).populate('user', 'name'));
  });

  a.post('/funds/transactions/:id/resolve', async (req, res) => {
    const transaction = await FundTransaction.findById(req.params.id);
    if (!transaction || transaction.status !== 'pending') {
      throw new AppError(409, 'Only pending fund transactions can be resolved');
    }
    const status = oneOf(req.body.status, ['success', 'failed'], 'result');
    const note = `Resolved by ${req.user.name}: ${text(req.body.note, 3, 200, 'Reason')}`;
    res.json(await resolveFund(transaction, status, note));
  });

  a.get('/members', async (_req, res) => {
    res.json((await User.find().sort({ createdAt: -1 })).map(publicUser));
  });

  a.post('/members/:id/status', async (req, res) => {
    const status = oneOf(req.body.status, ['approved', 'suspended'], 'status');
    const user = await User.findById(req.params.id);
    if (!user) throw new AppError(404, 'Member not found');
    if (user.role === 'admin') throw new AppError(409, 'The administrator cannot be suspended');
    const wasApproved = user.status === 'approved';
    user.status = status;
    await user.save();
    if (status === 'suspended') await PushToken.deleteMany({ user: user._id });
    if (status === 'approved' && !wasApproved) {
      await notifyUsers([user._id], {
        title: 'Jangi access approved',
        body: 'Your Vildash Network Jangi account is ready.',
        data: { screen: 'Jangi' },
      }).catch((error) => console.error('Member approval notification failed:', error.message));
    }
    res.json(publicUser(user));
  });

  // There is no email or SMS sender, so the administrator resets forgotten passwords.
  a.post('/members/:id/password', async (req, res) => {
    const user = await User.findById(req.params.id);
    if (!user) throw new AppError(404, 'Member not found');
    user.passwordHash = await hashPassword(text(req.body.password, 8, 100, 'Password'));
    user.tokenVersion += 1;
    await user.save();
    res.json({ ok: true });
  });

  a.put('/amounts', async (req, res) => {
    const value = { FULL: Number(req.body.FULL), HALF: Number(req.body.HALF) };
    halvesPerTurn(value);
    await Setting.findByIdAndUpdate('amounts', { value }, { upsert: true });
    res.json(value);
  });

  a.post('/cycles', async (req, res) => {
    const name = text(req.body.name, 2, 80, 'Cycle name');
    const selectedAdminPlan = req.body.adminPlan || req.user.plan;
    if (!selectedAdminPlan) throw new AppError(409, 'Choose your full or half name before creating the cycle.');
    const adminPlan = oneOf(selectedAdminPlan, ['FULL', 'HALF'], 'your Jangi name');
    const range = parseMonthRange(req.body.startMonth, req.body.endMonth);
    const amounts = await getAmounts();
    const session = await Cycle.startSession();
    let cycle;
    try {
      await session.withTransaction(async () => {
        const active = await Cycle.findOne({ status: 'active' }).session(session);
        if (active) throw new AppError(409, 'Finish the active Jangi cycle before creating another current cycle.');
        await User.updateOne(
          { _id: req.user._id },
          { $set: { plan: adminPlan } },
          { session },
        );
        await Cycle.updateMany(
          { status: 'open' },
          { $set: { status: 'archived' } },
          { session },
        );
        [cycle] = await Cycle.create([{
          name,
          frequency: 'monthly',
          ...range,
          amounts,
          members: [{ user: req.user._id, plan: adminPlan }],
        }], { session });
        await Setting.findOneAndUpdate(
          { _id: 'currentCycle' },
          { value: cycle._id },
          { upsert: true, new: true, session },
        );
      });
    } finally {
      await session.endSession();
    }
    res.status(201).json(await cycleView(cycle, req.user, cycle._id));
  });

  a.post('/cycles/:id/start', async (req, res) => {
    const cycle = await findCycle(req.params.id);
    const current = await assertCurrentCycle(cycle);
    if (cycle.status !== 'open') throw new AppError(409, 'This cycle has already started');
    const existingAdmin = cycle.members.find((member) => String(member.user) === String(req.user._id));
    const selectedAdminPlan = req.body.adminPlan || req.user.plan;
    if (!existingAdmin && !selectedAdminPlan) {
      throw new AppError(409, 'Choose your full or half name before starting; you will be added to the cycle.');
    }
    const adminPlan = existingAdmin?.plan || oneOf(selectedAdminPlan, ['FULL', 'HALF'], 'your Jangi name');
    if (!existingAdmin) cycle.members.push({ user: req.user._id, plan: adminPlan });
    const { turns, payoutIntervalMonths } = validateCycleStart(cycle.members, cycle.amounts, cycle.months);
    cycle.turns = turns;
    cycle.payoutIntervalMonths = payoutIntervalMonths;
    cycle.status = 'active';
    req.user.plan = adminPlan;
    await req.user.save();
    await cycle.save();
    res.json(await cycleView(cycle, req.user, current._id));
  });

  a.delete('/cycles/:id', async (req, res) => {
    const cycle = await findCycle(req.params.id);
    if (await Payment.exists({ cycle: cycle._id })) throw new AppError(409, 'A cycle with payments cannot be deleted');
    await cycle.deleteOne();
    res.json({ ok: true });
  });

  // Give positions to members who have not drawn.
  a.post('/cycles/:id/draw-rest', async (req, res) => {
    const cycle = await findCycle(req.params.id);
    const current = await assertCurrentCycle(cycle);
    if (cycle.status !== 'active') throw new AppError(409, 'Start the cycle first');
    const { turns, payoutIntervalMonths } = validateCycleStart(cycle.members, cycle.amounts, cycle.months);
    cycle.turns = turns;
    cycle.payoutIntervalMonths = payoutIntervalMonths;
    for (const m of cycle.members.filter((x) => !x.position)) {
      drawTurn(cycle.members, m.user, cycle.amounts, cycle.turns);
    }
    await cycle.save();
    res.json(await cycleView(cycle, req.user, current._id));
  });

  a.post('/cycles/:id/payout', async (req, res) => {
    const cycle = await findCycle(req.params.id);
    await assertCurrentCycle(cycle);
    const service = oneOf(req.body.service, ['MTN', 'ORANGE'], 'network');
    res.json(await payOut(gateway, { cycle, userId: req.body.userId, service, note: req.body.note }));
  });

  a.get('/payments', async (_req, res) => {
    res.json(await Payment.find().sort({ createdAt: -1 }).limit(200).populate('user', 'name').populate('cycle', 'name'));
  });

  a.get('/reports/transactions.csv', async (req, res) => {
    const filter = reportDateRange(req.query.from, req.query.to);
    const payments = await Payment.find(filter)
      .sort({ createdAt: 1 })
      .populate('user', 'name phone')
      .populate('cycle', 'name');
    const rows = payments.map(paymentCsv);
    const csv = [paymentCsvHeader, ...rows].join('\r\n');
    res
      .status(200)
      .type('text/csv')
      .set('Content-Disposition', 'attachment; filename="vildash-jangi-transactions.csv"')
      .send(`\uFEFF${csv}\r\n`);
  });

  // For a payment stuck on pending: check the MeSomb dashboard first, then record the truth.
  a.post('/payments/:id/resolve', async (req, res) => {
    const status = oneOf(req.body.status, ['success', 'failed'], 'result');
    const payment = await Payment.findById(req.params.id);
    if (!payment || payment.status !== 'pending') throw new AppError(409, 'Only pending payments can be resolved');
    payment.note = `Resolved by ${req.user.name}: ${text(req.body.note, 3, 200, 'Reason')}`;
    await payment.save();
    await settle(payment, { status });
    res.json(await Payment.findById(payment._id));
  });

  a.post('/announcements', async (req, res) => {
    const announcement = await Announcement.create({
      title: text(req.body.title, 2, 120, 'Title'),
      body: text(req.body.body, 2, 2000, 'Message'),
    });
    const members = await User.distinct('_id', { status: 'approved' });
    await notifyUsers(members, {
      title: announcement.title,
      body: announcement.body.slice(0, 160),
      data: { screen: 'Jangi' },
    }).catch((error) => console.error('Announcement notification failed:', error.message));
    res.status(201).json(announcement);
  });

  r.use('/admin', a);
  return r;
}
