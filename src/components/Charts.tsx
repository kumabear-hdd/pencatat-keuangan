import React, { useState } from 'react';
import {
  formatCompactRupiah,
  formatIndonesianDate,
  formatRupiah,
  type CategoryBreakdownItem,
  type DailySeriesPoint,
} from '../utils/finance';

interface CashflowBarChartProps {
  data: DailySeriesPoint[];
}

export const CashflowBarChart: React.FC<CashflowBarChartProps> = ({ data }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [chartMode, setChartMode] = useState<'expense' | 'both'>('expense');

  if (data.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-500 dark:text-slate-400">
        Belum ada data arus kas pada bulan ini.
      </div>
    );
  }

  const maxVal = Math.max(
    100000,
    ...data.map((d) => (chartMode === 'expense' ? d.expense : Math.max(d.expense, d.income)))
  );
  const stepUnit = maxVal >= 2_000_000 ? 500_000 : 100_000;
  const niceMax = Math.ceil(maxVal / stepUnit) * stepUnit;
  const chartHeight = 200;
  const chartWidth = 620;
  const padLeft = 66;
  const padRight = 16;
  const padTop = 16;
  const padBottom = 32;
  const innerW = chartWidth - padLeft - padRight;
  const innerH = chartHeight - padTop - padBottom;
  const slotW = innerW / data.length;
  const barW = Math.min(22, Math.max(10, slotW * (chartMode === 'expense' ? 0.48 : 0.34)));

  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const activePoint = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <div className="relative">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setChartMode('expense')}
            className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
              chartMode === 'expense'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            Pengeluaran Harian
          </button>
          <button
            type="button"
            onClick={() => setChartMode('both')}
            className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
              chartMode === 'both'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            Masuk vs Keluar
          </button>
        </div>
        {activePoint ? (
          <div className="font-mono-num text-xs font-medium text-slate-900 dark:text-slate-100">
            {formatIndonesianDate(activePoint.date)} · Keluar {formatRupiah(activePoint.expense)}
            {chartMode === 'both' ? ` · Masuk ${formatRupiah(activePoint.income)}` : ''}
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-xs bg-teal-700 dark:bg-teal-500" />
              Pengeluaran
            </span>
            {chartMode === 'both' && (
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-xs bg-emerald-500/80 dark:bg-emerald-400/80" />
                Pemasukan
              </span>
            )}
          </div>
        )}
      </div>

      <svg
        viewBox={`0 0 ${chartWidth} ${chartHeight}`}
        className="h-56 w-full overflow-visible"
        role="img"
        aria-label="Grafik batang arus kas harian pengeluaran dan pemasukan"
      >
        {ticks.map((t) => {
          const y = padTop + innerH * (1 - t);
          return (
            <g key={t}>
              <line
                x1={padLeft}
                x2={chartWidth - padRight}
                y1={y}
                y2={y}
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeDasharray={t === 0 ? undefined : '3 3'}
                strokeWidth={1}
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-500 text-[10px] font-mono-num dark:fill-slate-400"
              >
                {formatCompactRupiah(niceMax * t)}
              </text>
            </g>
          );
        })}

        {data.map((d, idx) => {
          const cx = padLeft + idx * slotW + slotW / 2;
          const expH = (d.expense / niceMax) * innerH;
          const incH = (d.income / niceMax) * innerH;
          const showInc = chartMode === 'both' && d.income > 0;
          const isHovered = hoveredIdx === idx;

          return (
            <g
              key={d.date}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="cursor-pointer"
            >
              <rect
                x={padLeft + idx * slotW}
                y={padTop}
                width={slotW}
                height={innerH + padBottom}
                fill={isHovered ? 'rgba(15, 118, 110, 0.05)' : 'transparent'}
                rx={4}
              />
              {showInc && (
                <rect
                  x={cx - barW - 1.5}
                  y={padTop + innerH - incH}
                  width={barW}
                  height={Math.max(2, incH)}
                  rx={3}
                  className="fill-emerald-500/85 transition-opacity dark:fill-emerald-400/85"
                />
              )}
              {d.expense > 0 && (
                <rect
                  x={showInc ? cx + 1.5 : cx - barW / 2}
                  y={padTop + innerH - expH}
                  width={barW}
                  height={Math.max(3, expH)}
                  rx={3}
                  className="fill-teal-700 transition-opacity dark:fill-teal-500"
                />
              )}
              <text
                x={cx}
                y={chartHeight - 10}
                textAnchor="middle"
                className={`text-[10px] font-mono-num ${
                  isHovered
                    ? 'fill-teal-700 font-semibold dark:fill-teal-300'
                    : 'fill-slate-500 dark:fill-slate-400'
                }`}
              >
                {d.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

interface CategoryDonutChartProps {
  items: CategoryBreakdownItem[];
  totalExpense: number;
}

export const CategoryDonutChart: React.FC<CategoryDonutChartProps> = ({
  items,
  totalExpense,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

  if (items.length === 0 || totalExpense <= 0) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-500 dark:text-slate-400">
        Belum ada pengeluaran tercatat untuk divisualisasikan.
      </div>
    );
  }

  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  let cumulativeFraction = 0;

  const focusedItem = selectedCategory
    ? items.find((i) => i.category === selectedCategory) ?? null
    : null;

  return (
    <div className="grid grid-cols-1 items-center gap-6 sm:grid-cols-[180px_1fr]">
      <div className="relative mx-auto flex h-44 w-44 items-center justify-center">
        <svg viewBox="0 0 180 180" className="h-44 w-44 -rotate-90" role="img" aria-label="Proporsi pengeluaran per kategori">
          <circle
            cx="90"
            cy="90"
            r={radius}
            fill="none"
            strokeWidth="22"
            className="stroke-slate-100 dark:stroke-slate-800"
          />
          {items.map((item) => {
            const fraction = item.amount / totalExpense;
            const dashLength = Math.max(2, fraction * circumference - 2);
            const dashOffset = -cumulativeFraction * circumference;
            cumulativeFraction += fraction;
            const dimmed = selectedCategory !== null && selectedCategory !== item.category;

            return (
              <circle
                key={item.category}
                cx="90"
                cy="90"
                r={radius}
                fill="none"
                stroke={item.color}
                strokeWidth={selectedCategory === item.category ? 26 : 22}
                strokeDasharray={`${dashLength} ${circumference}`}
                strokeDashoffset={dashOffset}
                strokeLinecap="butt"
                opacity={dimmed ? 0.35 : 1}
                className="cursor-pointer transition-all duration-150"
                onClick={() =>
                  setSelectedCategory((prev) => (prev === item.category ? null : item.category))
                }
              />
            );
          })}
        </svg>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {focusedItem ? focusedItem.category : 'Total Keluar'}
          </span>
          <span className="font-mono-num mt-0.5 text-sm font-bold text-slate-900 dark:text-white">
            {formatCompactRupiah(focusedItem ? focusedItem.amount : totalExpense)}
          </span>
          {focusedItem && (
            <span className="font-mono-num text-[11px] font-semibold text-teal-700 dark:text-teal-400">
              {focusedItem.percentage}%
            </span>
          )}
        </div>
      </div>

      <div className="space-y-2.5">
        {items.slice(0, 6).map((item) => {
          const isSelected = selectedCategory === item.category;
          return (
            <button
              key={item.category}
              type="button"
              onClick={() =>
                setSelectedCategory((prev) => (prev === item.category ? null : item.category))
              }
              className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                isSelected
                  ? 'bg-slate-100 dark:bg-slate-800'
                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-xs"
                  style={{ backgroundColor: item.color }}
                />
                <span className="truncate text-xs font-medium text-slate-700 dark:text-slate-200">
                  {item.category}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-2 text-xs">
                <span className="font-mono-num font-semibold text-slate-900 dark:text-white">
                  {formatRupiah(item.amount)}
                </span>
                <span className="font-mono-num w-9 text-right text-slate-500 dark:text-slate-400">
                  {item.percentage}%
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
