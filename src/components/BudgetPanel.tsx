import React, { useState } from 'react';
import { Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  formatMonthLabel,
  formatRupiah,
  getCategoryColor,
  type BudgetProgressItem,
  type MonthlySummary,
} from '../utils/finance';

interface BudgetPanelProps {
  month: string;
  summary: MonthlySummary;
  budgetProgress: BudgetProgressItem[];
  onSaveBudget: (category: string, limitAmount: number, existingId?: string) => Promise<void> | void;
  onDeleteBudget: (id: string) => Promise<void> | void;
}

export const BudgetPanel: React.FC<BudgetPanelProps> = ({
  month,
  summary,
  budgetProgress,
  onSaveBudget,
  onDeleteBudget,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [newCategory, setNewCategory] = useState<string>('Pendidikan');
  const [newLimit, setNewLimit] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [formError, setFormError] = useState('');

  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiInsight, setAiInsight] = useState<{ headline: string; tips: string[] } | null>(null);

  const existingCategories = new Set(budgetProgress.map((b) => b.category));
  const availableCategories = EXPENSE_CATEGORIES.filter((c) => !existingCategories.has(c));

  const startEdit = (item: BudgetProgressItem) => {
    setEditingId(item.id);
    setEditValue(String(item.limitAmount));
  };

  const commitEdit = async (item: BudgetProgressItem) => {
    const val = Number(editValue.replace(/[^0-9]/g, ''));
    if (!Number.isFinite(val) || val < 0) return;
    await onSaveBudget(item.category, val, item.id);
    setEditingId(null);
  };

  const handleAddBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const val = Number(newLimit.replace(/[^0-9]/g, ''));
    if (!Number.isFinite(val) || val <= 0) {
      setFormError('Batas anggaran harus lebih besar dari Rp 0.');
      return;
    }
    const targetCat = availableCategories.includes(newCategory as (typeof EXPENSE_CATEGORIES)[number])
      ? newCategory
      : availableCategories[0] || newCategory;
    await onSaveBudget(targetCat, val);
    setNewLimit('');
    setShowAddForm(false);
  };

  const handleRequestAiInsight = async () => {
    setAiLoading(true);
    setAiError('');
    try {
      const res = await fetch('/api/ai/budget-insight', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          summary: {
            bulan: formatMonthLabel(month),
            totalPengeluaran: summary.totalExpense,
            totalAnggaran: summary.totalBudget,
            totalPemasukan: summary.totalIncome,
            rincianKategori: budgetProgress.map((b) => ({
              kategori: b.category,
              terpakai: b.spentAmount,
              batas: b.limitAmount,
              persen: b.percentUsed,
            })),
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal memuat analisis AI.');
      }
      setAiInsight(data.insight);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Gagal memuat analisis anggaran.');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Anggaran Bulan {formatMonthLabel(month)}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Terpakai{' '}
            <span className="font-mono-num font-semibold text-slate-900 dark:text-white">
              {formatRupiah(summary.totalExpense)}
            </span>{' '}
            dari total batas{' '}
            <span className="font-mono-num font-semibold text-slate-900 dark:text-white">
              {formatRupiah(summary.totalBudget)}
            </span>
            {' · '}
            <span className="font-mono-num font-semibold text-teal-700 dark:text-teal-400">
              {summary.budgetUtilizationPct}%
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleRequestAiInsight}
            disabled={aiLoading}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Sparkles className="h-4 w-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
            {aiLoading ? 'Menganalisis...' : 'Saran Hemat AI'}
          </button>

          {availableCategories.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setNewCategory(availableCategories[0]);
                setShowAddForm((prev) => !prev);
              }}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Tambah Kategori Anggaran
            </button>
          )}
        </div>
      </div>

      {aiError && (
        <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300">
          {aiError}
        </div>
      )}

      {aiInsight && (
        <div className="rounded-2xl border border-teal-200 bg-teal-50/70 p-5 dark:border-teal-900/60 dark:bg-teal-950/30">
          <h3 className="text-sm font-bold text-teal-900 dark:text-teal-200">
            {aiInsight.headline}
          </h3>
          <ul className="mt-2.5 space-y-1.5 text-sm text-teal-900/90 dark:text-teal-100/90">
            {aiInsight.tips.map((tip, idx) => (
              <li key={idx}>
                {idx + 1}. {tip}
              </li>
            ))}
          </ul>
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={handleAddBudget}
          className="grid grid-cols-1 items-end gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-900"
        >
          <div>
            <label htmlFor="new-budget-cat" className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Kategori Pengeluaran
            </label>
            <select
              id="new-budget-cat"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              {availableCategories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="new-budget-limit" className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Batas Anggaran (Rp)
            </label>
            <input
              id="new-budget-limit"
              type="number"
              min={1}
              placeholder="Contoh: 500000"
              value={newLimit}
              onChange={(e) => setNewLimit(e.target.value)}
              className="font-mono-num mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="h-11 flex-1 rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white hover:bg-teal-800"
            >
              Simpan Batas
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="h-11 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
            >
              Batal
            </button>
          </div>
          {formError && (
            <p className="text-xs font-medium text-rose-600 sm:col-span-3">{formError}</p>
          )}
        </form>
      )}

      {budgetProgress.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Belum ada target anggaran untuk bulan ini. Tambahkan kategori untuk mulai memantau pengeluaran.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {budgetProgress.map((item) => {
            const barWidth = Math.min(100, item.percentUsed);
            const barColor =
              item.status === 'exceeded'
                ? 'bg-rose-600'
                : item.status === 'warning'
                  ? 'bg-amber-600'
                  : 'bg-teal-700 dark:bg-teal-500';
            const statusTextClass =
              item.status === 'exceeded'
                ? 'text-rose-700 dark:text-rose-400'
                : item.status === 'warning'
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-emerald-700 dark:text-emerald-400';

            return (
              <article
                key={item.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="h-3 w-3 shrink-0 rounded-xs"
                        style={{ backgroundColor: getCategoryColor(item.category) }}
                      />
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        {item.category}
                      </h3>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => startEdit(item)}
                        aria-label={`Ubah anggaran ${item.category}`}
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteBudget(item.id)}
                        aria-label={`Hapus anggaran ${item.category}`}
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-700 dark:text-slate-400 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {editingId === item.id ? (
                    <div className="mt-3 flex items-center gap-2">
                      <label htmlFor={`edit-bdg-${item.id}`} className="sr-only">
                        Batas baru {item.category}
                      </label>
                      <input
                        id={`edit-bdg-${item.id}`}
                        type="number"
                        min={0}
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                        className="font-mono-num h-9 w-full rounded-lg border border-teal-700 bg-white px-2.5 text-sm text-slate-900 outline-none dark:bg-slate-950 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => commitEdit(item)}
                        className="h-9 rounded-lg bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
                      >
                        Simpan
                      </button>
                    </div>
                  ) : (
                    <div className="mt-3 flex items-baseline justify-between gap-2">
                      <span className="font-mono-num text-lg font-bold text-slate-900 dark:text-white">
                        {formatRupiah(item.spentAmount)}
                      </span>
                      <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
                        dari {formatRupiah(item.limitAmount)}
                      </span>
                    </div>
                  )}

                  <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all duration-200 ${barColor}`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between text-xs">
                  <span className={`font-semibold ${statusTextClass}`}>
                    {item.statusLabel} ({item.percentUsed}%)
                  </span>
                  <span className="font-mono-num text-slate-500 dark:text-slate-400">
                    {item.remainingAmount >= 0
                      ? `Sisa ${formatRupiah(item.remainingAmount)}`
                      : `Lebih ${formatRupiah(Math.abs(item.remainingAmount))}`}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
