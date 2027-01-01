import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { AppError, assertWithdrawable, normalizePhone } from './logic.js';
import { FundAccount, FundTransaction } from './models.js';

function accountOwner(userId, fund) {
  return fund === 'assistance' ? null : userId;
}

async function accountFor(userId, fund, session) {
  const owner = accountOwner(userId, fund);
  let account = await FundAccount.findOne({ owner, fund }).session(session);
  if (!account) {
    [account] = await FundAccount.create([{ owner, fund }], { session });
  }
  return account;
}

async function reserve({ user, fund, direction, amount, phone, service }) {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new AppError(400, 'Amount must be a whole number above zero');
  }
  const session = await mongoose.startSession();
  let transaction;
  try {
    await session.withTransaction(async () => {
      const account = await accountFor(user._id, fund, session);
      if (direction === 'out') {
        assertWithdrawable(account.balance, account.reserved, amount);
        account.reserved += amount;
        await account.save({ session });
      }
      [transaction] = await FundTransaction.create([{
        user: user._id,
        fund,
        direction,
        amount,
        phone: normalizePhone(phone),
        service,
        reference: randomUUID(),
      }], { session });
    });
  } catch (error) {
    if (error.code === 11000) throw new AppError(409, 'A payment for this fund is already being processed');
    throw error;
  } finally {
    await session.endSession();
  }
  return transaction;
}

async function settleFund(transaction, { status, gatewayId, note }) {
  if (!['success', 'failed'].includes(status)) return;
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const settled = await FundTransaction.findOneAndUpdate(
        { _id: transaction._id, status: 'pending' },
        { status, ...(gatewayId && { gatewayId }), ...(note && { note }) },
        { new: true, session },
      );
      if (!settled) return;
      const owner = accountOwner(settled.user, settled.fund);
      const account = await FundAccount.findOne({ owner, fund: settled.fund }).session(session);
      if (!account) throw new Error('Fund account is missing');
      if (settled.direction === 'in' && status === 'success') account.balance += settled.amount;
      if (settled.direction === 'out') {
        account.reserved -= settled.amount;
        if (status === 'success') account.balance -= settled.amount;
      }
      await account.save({ session });
    });
  } finally {
    await session.endSession();
  }
}

async function send(gateway, transaction) {
  const call = transaction.direction === 'in' ? gateway.collect : gateway.deposit;
  try {
    const result = await call({
      amount: transaction.amount,
      service: transaction.service,
      phone: transaction.phone,
      ref: transaction.reference,
    });
    await settleFund(transaction, result);
  } catch (error) {
    console.error(`MeSomb fund payment failed for ${transaction.reference}:`, error.message);
    await FundTransaction.updateOne(
      { _id: transaction._id, status: 'pending' },
      { note: 'No clear reply from MeSomb. Do not pay again; it is being checked.' },
    );
  }
  return FundTransaction.findById(transaction._id);
}

export async function contributeToFund(gateway, { user, fund, amount, phone, service }) {
  if (!['savings', 'assistance'].includes(fund)) throw new AppError(400, 'Choose a valid fund');
  const transaction = await reserve({ user, fund, direction: 'in', amount, phone, service });
  return send(gateway, transaction);
}

export async function withdrawSavings(gateway, { user, amount, service }) {
  const transaction = await reserve({
    user,
    fund: 'savings',
    direction: 'out',
    amount,
    phone: user.phone,
    service,
  });
  return send(gateway, transaction);
}

export async function refreshFund(gateway, transaction) {
  if (transaction.status === 'pending') await settleFund(transaction, await gateway.check(transaction.reference));
  return FundTransaction.findById(transaction._id);
}

export async function resolveFund(transaction, status, note) {
  if (!['success', 'failed'].includes(status)) throw new AppError(400, 'Choose a valid result');
  await settleFund(transaction, { status, note });
  return FundTransaction.findById(transaction._id);
}

export async function fundSnapshot(userId) {
  const [savings, assistance, transactions] = await Promise.all([
    FundAccount.findOne({ owner: userId, fund: 'savings' }),
    FundAccount.findOne({ owner: null, fund: 'assistance' }),
    FundTransaction.find({ user: userId }).sort({ createdAt: -1 }).limit(50),
  ]);
  const balance = savings?.balance || 0;
  const reserved = savings?.reserved || 0;
  return {
    savings: { balance, reserved, available: balance - reserved },
    assistance: { balance: assistance?.balance || 0 },
    transactions,
  };
}

export async function fundTotals() {
  const accounts = await FundAccount.aggregate([
    { $group: { _id: '$fund', balance: { $sum: '$balance' }, reserved: { $sum: '$reserved' } } },
  ]);
  const result = { savings: { balance: 0, reserved: 0 }, assistance: { balance: 0, reserved: 0 } };
  for (const account of accounts) result[account._id] = { balance: account.balance, reserved: account.reserved };
  return result;
}

export function watchPendingFunds(gateway) {
  setInterval(async () => {
    try {
      const pending = await FundTransaction.find({ status: 'pending' }).limit(50);
      for (const transaction of pending) {
        await refreshFund(gateway, transaction).catch((error) => console.error(error.message));
      }
    } catch (error) {
      console.error('Pending fund check failed:', error.message);
    }
  }, 60_000).unref();
}
