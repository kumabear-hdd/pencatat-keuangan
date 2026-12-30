import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatBalanceReport,
  formatExpenseReport,
  formatIncomeReport,
  parseMonthArgument,
  parseRecordCommandMessage,
  parseTelegramCommand,
} from './telegramCommands';
import type { BudgetRecord, TransactionRecord } from './finance';

const SAMPLE_TX: TransactionRecord[] = [
  {
    id: 'tx1',
    userId: 'u1',
    type: 'income',
    amount: 8000000,
    category: 'Gaji & Pemasukan',
    description: 'Gaji Bulanan',
    source: 'dashboard',
    date: '2026-12-01',
  },
  {
    id: 'tx2',
    userId: 'u1',
    type: 'expense',
    amount: 1500000,
    category: 'Tagihan & Utilitas',
    description: 'Sewa Kos',
    source: 'dashboard',
    date: '2026-12-03',
  },
  {
    id: 'tx3',
    userId: 'u1',
    type: 'expense',
    amount: 500000,
    category: 'Makanan & Minuman',
    description: 'Makan & Kopi',
    source: 'telegram',
    date: '2026-12-10',
  },
];

const SAMPLE_BUDGETS: BudgetRecord[] = [
  {
    id: 'b1',
    userId: 'u1',
    category: 'Tagihan & Utilitas',
    limitAmount: 1600000,
    month: '2026-12',
  },
  {
    id: 'b2',
    userId: 'u1',
    category: 'Makanan & Minuman',
    limitAmount: 1000000,
    month: '2026-12',
  },
];

test('parseMonthArgument parses Indonesian month names, numbers, and YYYY-MM', () => {
  assert.equal(parseMonthArgument('2026-11', '2026-12'), '2026-11');
  assert.equal(parseMonthArgument('desember', '2026-12'), '2026-12');
  assert.equal(parseMonthArgument('november 2025', '2026-12'), '2025-11');
  assert.equal(parseMonthArgument('5', '2026-12'), '2026-05');
  assert.equal(parseMonthArgument('kopi 28rb', '2026-12'), undefined);
});

test('parseTelegramCommand recognizes query and input commands including @bot suffix and hyphens', () => {
  assert.deepEqual(parseTelegramCommand('/pengeluaran', '2026-12'), { kind: 'report_expense' });
  assert.deepEqual(parseTelegramCommand('/pengeluaran november', '2026-12'), {
    kind: 'report_expense',
    month: '2026-11',
  });
  assert.deepEqual(parseTelegramCommand('/pengeluaran kopi kenangan 28rb', '2026-12'), {
    kind: 'record',
    message: 'kopi kenangan 28rb',
    forcedType: 'expense',
  });
  assert.deepEqual(parseTelegramCommand('/pemasukan', '2026-12'), { kind: 'report_income' });
  assert.deepEqual(parseTelegramCommand('/pemasukan bonus 1jt', '2026-12'), {
    kind: 'record',
    message: 'bonus 1jt',
    forcedType: 'income',
  });
  assert.deepEqual(parseTelegramCommand('/sisa-kas', '2026-12'), {
    kind: 'report_balance',
    month: undefined,
  });
  assert.deepEqual(parseTelegramCommand('/sisa_kas@kassakubot desember', '2026-12'), {
    kind: 'report_balance',
    month: '2026-12',
  });
  assert.deepEqual(parseTelegramCommand('/keluar beli bensin 50rb', '2026-12'), {
    kind: 'record',
    message: 'beli bensin 50rb',
    forcedType: 'expense',
  });
  assert.deepEqual(parseTelegramCommand('/masuk freelance 2.5jt', '2026-12'), {
    kind: 'record',
    message: 'freelance 2.5jt',
    forcedType: 'income',
  });
  assert.deepEqual(parseTelegramCommand('beli kopi 25rb', '2026-12'), {
    kind: 'plain',
    message: 'beli kopi 25rb',
  });
});

test('parseRecordCommandMessage enforces /keluar and /masuk types', () => {
  const forcedExpense = parseRecordCommandMessage('bonus makan 50rb', '2026-12-10', 'expense');
  assert.ok(forcedExpense);
  assert.equal(forcedExpense.type, 'expense');
  assert.equal(forcedExpense.category, 'Lainnya');

  const forcedIncome = parseRecordCommandMessage('uang proyek 1.5jt', '2026-12-10', 'income');
  assert.ok(forcedIncome);
  assert.equal(forcedIncome.type, 'income');
  assert.equal(forcedIncome.category, 'Gaji & Pemasukan');
});

test('report formatters produce clear Indonesian summaries', () => {
  const expReport = formatExpenseReport(SAMPLE_TX, SAMPLE_BUDGETS, '2026-12');
  assert.match(expReport, /Pengeluaran Bulan Desember 2026/);
  assert.match(expReport, /Rp 2\.000\.000/);
  assert.match(expReport, /Tagihan & Utilitas/);
  assert.match(expReport, /Sewa Kos/);

  const incReport = formatIncomeReport(SAMPLE_TX, SAMPLE_BUDGETS, '2026-12');
  assert.match(incReport, /Pemasukan Bulan Desember 2026/);
  assert.match(incReport, /Rp 8\.000\.000/);
  assert.match(incReport, /Gaji Bulanan/);

  const balReport = formatBalanceReport(SAMPLE_TX, SAMPLE_BUDGETS, '2026-12');
  assert.match(balReport, /Sisa Kas Bulan Desember 2026/);
  assert.match(balReport, /Sisa Kas: Rp 6\.000\.000/);
  assert.match(balReport, /Sisa Anggaran: Rp 600\.000/);
  assert.match(balReport, /Hampir Habis/);
});
