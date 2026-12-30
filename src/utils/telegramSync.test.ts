import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeTelegramHistoryIntoTransactions,
  type ServerTelegramHistoryEvent,
} from './telegramSync';
import type { TransactionRecord } from './finance';

const makeEvent = (
  id: string,
  amount: number,
  description: string,
  date = '2026-12-30'
): ServerTelegramHistoryEvent => ({
  id,
  syncCode: 'KASSAKU-DEMO',
  sender: '@hanif',
  rawMessage: `${description} ${amount}`,
  parsed: {
    type: 'expense',
    amount,
    category: 'Makanan & Minuman',
    description,
    merchant: '',
    date,
    confidence: 'high',
  },
  parserEngine: 'indonesia-nlp',
  replyText: 'Tercatat!',
  receivedAt: '2026-12-30T03:00:00.000Z',
});

test('mergeTelegramHistoryIntoTransactions deduplicates existing and dismissed records', () => {
  const existing: TransactionRecord[] = [
    {
      id: 'tg_existing',
      userId: 'uid_1',
      type: 'expense',
      amount: 25000,
      category: 'Makanan & Minuman',
      description: 'Kopi yang sudah diedit',
      source: 'telegram',
      date: '2026-12-28',
    },
  ];

  const events: ServerTelegramHistoryEvent[] = [
    makeEvent('tg_existing', 28000, 'Kopi lama', '2026-12-28'),
    makeEvent('tg_deleted', 50000, 'Sudah dihapus', '2026-12-29'),
    makeEvent('tg_new', 35000, 'Nasi Goreng', '2026-12-30'),
    makeEvent('tg_new', 35000, 'Nasi Goreng Duplikat', '2026-12-30'),
  ];

  const dismissed = new Set(['tg_deleted']);
  const result = mergeTelegramHistoryIntoTransactions(existing, events, dismissed, 'uid_1');

  assert.equal(result.addedCount, 1);
  assert.equal(result.newlyAdded[0].id, 'tg_new');
  assert.equal(result.newlyAdded[0].userId, 'uid_1');
  assert.equal(result.merged.length, 2);
  // Existing edited record must stay untouched
  const kept = result.merged.find((tx) => tx.id === 'tg_existing');
  assert.equal(kept?.description, 'Kopi yang sudah diedit');
  assert.equal(kept?.amount, 25000);
});

test('mergeTelegramHistoryIntoTransactions skips invalid zero-amount events', () => {
  const res = mergeTelegramHistoryIntoTransactions(
    [],
    [makeEvent('tg_zero', 0, 'Kosong')],
    new Set(),
    'uid_1'
  );
  assert.equal(res.addedCount, 0);
  assert.equal(res.merged.length, 0);
});
