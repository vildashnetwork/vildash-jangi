import assert from 'node:assert/strict';
import test from 'node:test';
import { groupContributionSlots, groupPayoutSlots } from '../src/payments.js';

test('legacy contribution payments reserve every month and flag duplicate active records', () => {
  const slots = groupContributionSlots([
    { _id: 'payment-a', cycle: 'cycle-a', user: 'user-a', round: 1, rounds: [1, 2], status: 'success' },
    { _id: 'payment-b', cycle: 'cycle-a', user: 'user-a', round: 2, status: 'pending' },
  ]);

  assert.deepEqual(slots.map(({ round, status, conflict }) => ({ round, status, conflict })), [
    { round: 1, status: 'success', conflict: false },
    { round: 2, status: 'conflict', conflict: true },
  ]);
});

test('payout migration identifies active duplicate payouts for the same cycle turn', () => {
  const slots = groupPayoutSlots([
    { _id: 'payout-a', cycle: 'cycle-a', round: 1, status: 'success' },
    { _id: 'payout-b', cycle: 'cycle-a', round: 1, status: 'pending' },
    { _id: 'payout-c', cycle: 'cycle-a', round: 2, status: 'pending' },
  ]);

  assert.deepEqual(slots.map(({ round, status, conflict }) => ({ round, status, conflict })), [
    { round: 1, status: 'conflict', conflict: true },
    { round: 2, status: 'pending', conflict: false },
  ]);
});
