import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractIndonesianAmount,
  parseIndonesianExpenseMessage,
  computeMonthlySummary,
  computeBudgetProgress,
  computeCategoryBreakdown,
  formatRupiah,
  type TransactionRecord,
  type BudgetRecord,
} from './finance';

test('extractIndonesianAmount parses rb, k, jt, and formatted Rupiah', () => {
  assert.equal(extractIndonesianAmount('beli kopi 28rb'), 28000);
  assert.equal(extractIndonesianAmount('makan siang 45k pake qris'), 45000);
  assert.equal(extractIndonesianAmount('bayar kos 1.5jt'), 1500000);
  assert.equal(extractIndonesianAmount('gaji masuk 8,5 juta'), 8500000);
  assert.equal(extractIndonesianAmount('belanja alfamart Rp 125.500'), 125500);
  assert.equal(extractIndonesianAmount('tidak ada nominal'), 0);
});

test('parseIndonesianExpenseMessage categorizes Indonesian expenses and income', () => {
  const kopi = parseIndonesianExpenseMessage('beli kopi kenangan 28rb pake qris', '2026-12-29');
  assert.ok(kopi);
  assert.equal(kopi.type, 'expense');
  assert.equal(kopi.amount, 28000);
  assert.equal(kopi.category, 'Makanan & Minuman');

  const listrik = parseIndonesianExpenseMessage('bayar listrik pln 350rb', '2026-12-29');
  assert.ok(listrik);
  assert.equal(listrik.type, 'expense');
  assert.equal(listrik.amount, 350000);
  assert.equal(listrik.category, 'Tagihan & Utilitas');

  const gaji = parseIndonesianExpenseMessage('terima gaji bulan desember 8.5jt', '2026-12-29');
  assert.ok(gaji);
  assert.equal(gaji.type, 'income');
  assert.equal(gaji.amount, 8500000);
  assert.equal(gaji.category, 'Gaji & Pemasukan');
});

test('computeMonthlySummary and computeBudgetProgress calculate totals accurately', () => {
  const txs: TransactionRecord[] = [
    {
      id: 't1',
      userId: 'u1',
      type: 'expense',
      amount: 450000,
      category: 'Makanan & Minuman',
      description: 'Makan minggu ini',
      source: 'telegram',
      date: '2026-12-10',
    },
    {
      id: 't2',
      userId: 'u1',
      type: 'expense',
      amount: 600000,
      category: 'Transportasi',
      description: 'Bensin & Tol',
      source: 'dashboard',
      date: '2026-12-15',
    },
    {
      id: 't3',
      userId: 'u1',
      type: 'income',
      amount: 7000000,
      category: 'Gaji & Pemasukan',
      description: 'Gaji',
      source: 'dashboard',
      date: '2026-12-01',
    },
  ];

  const budgets: BudgetRecord[] = [
    { id: 'b1', userId: 'u1', category: 'Makanan & Minuman', limitAmount: 1000000, month: '2026-12' },
    { id: 'b2', userId: 'u1', category: 'Transportasi', limitAmount: 500000, month: '2026-12' },
  ];

  const summary = computeMonthlySummary(txs, budgets, '2026-12');
  assert.equal(summary.totalExpense, 1050000);
  assert.equal(summary.totalIncome, 7000000);
  assert.equal(summary.totalBudget, 1500000);
  assert.equal(summary.remainingBudget, 450000);
  assert.equal(summary.telegramCount, 1);
  assert.equal(summary.dashboardCount, 2);

  const progress = computeBudgetProgress(txs, budgets, '2026-12');
  assert.equal(progress[0].category, 'Transportasi');
  assert.equal(progress[0].status, 'exceeded');
  assert.equal(progress[1].category, 'Makanan & Minuman');
  assert.equal(progress[1].status, 'safe');

  const breakdown = computeCategoryBreakdown(txs, '2026-12');
  assert.equal(breakdown.length, 2);
  assert.equal(breakdown[0].category, 'Transportasi');
});

test('formatRupiah formats Indonesian currency cleanly', () => {
  assert.equal(formatRupiah(150000), 'Rp 150.000');
  assert.equal(formatRupiah(-25000), '-Rp 25.000');
});
