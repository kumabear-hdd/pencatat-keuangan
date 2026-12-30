import {
  computeBudgetProgress,
  computeCategoryBreakdown,
  computeMonthlySummary,
  formatIndonesianDate,
  formatMonthLabel,
  formatRupiah,
  parseIndonesianExpenseMessage,
  type BudgetRecord,
  type ParsedTelegramTransaction,
  type TransactionRecord,
} from './finance.ts';

export type TelegramCommandIntent =
  | { kind: 'help' }
  | { kind: 'sync'; syncCode: string }
  | { kind: 'report_expense'; month?: string }
  | { kind: 'report_income'; month?: string }
  | { kind: 'report_balance'; month?: string }
  | { kind: 'record'; message: string; forcedType?: 'expense' | 'income' }
  | { kind: 'plain'; message: string };

const INDONESIAN_MONTH_MAP: Record<string, string> = {
  jan: '01',
  januari: '01',
  feb: '02',
  februari: '02',
  mar: '03',
  maret: '03',
  apr: '04',
  april: '04',
  mei: '05',
  may: '05',
  jun: '06',
  juni: '06',
  jul: '07',
  juli: '07',
  agu: '08',
  ags: '08',
  agustus: '08',
  aug: '08',
  sep: '09',
  sept: '09',
  september: '09',
  okt: '10',
  oktober: '10',
  oct: '10',
  nov: '11',
  november: '11',
  des: '12',
  desember: '12',
  dec: '12',
};

/**
 * Parses an optional month argument like "2026-12", "12", or "desember".
 * Returns YYYY-MM or undefined when input is not a recognized month specifier.
 */
export function parseMonthArgument(arg: string, referenceMonth: string): string | undefined {
  const clean = arg.trim().toLowerCase();
  if (!clean) return undefined;

  // YYYY-MM
  const ym = clean.match(/^(\d{4})[-/](\d{1,2})$/);
  if (ym) {
    const year = ym[1];
    const m = Number(ym[2]);
    if (m >= 1 && m <= 12) return `${year}-${String(m).padStart(2, '0')}`;
  }

  const refYear = referenceMonth.slice(0, 4) || String(new Date().getFullYear());

  // "desember 2026" or "desember"
  const parts = clean.split(/\s+/);
  if (parts.length <= 2) {
    const monthNum = INDONESIAN_MONTH_MAP[parts[0]];
    if (monthNum) {
      const year = parts[1] && /^\d{4}$/.test(parts[1]) ? parts[1] : refYear;
      return `${year}-${monthNum}`;
    }
  }

  // Numeric month "1".."12"
  if (/^\d{1,2}$/.test(clean)) {
    const m = Number(clean);
    if (m >= 1 && m <= 12) {
      return `${refYear}-${String(m).padStart(2, '0')}`;
    }
  }

  return undefined;
}

/**
 * Detects whether a Telegram message is a query/input command or plain text.
 * Supports hyphens/underscores and optional @botname suffix (e.g. /sisa-kas@kassakubot).
 */
export function parseTelegramCommand(
  rawMessage: string,
  referenceMonth: string
): TelegramCommandIntent {
  const trimmed = rawMessage.trim();
  if (!trimmed.startsWith('/')) {
    return { kind: 'plain', message: trimmed };
  }

  const match = trimmed.match(/^\/([a-zA-Z0-9_-]+)(?:@[a-zA-Z0-9_]+)?(?:\s+([\s\S]*))?$/);
  if (!match) {
    return { kind: 'plain', message: trimmed };
  }

  const cmd = match[1].toLowerCase().replace(/-/g, '_');
  const rest = (match[2] || '').trim();

  if (cmd === 'start' || cmd === 'help' || cmd === 'bantuan' || cmd === 'menu') {
    return { kind: 'help' };
  }

  if (cmd === 'sync' && rest) {
    const code = rest.split(/\s+/)[0].replace(/[^a-zA-Z0-9_-]/g, '');
    if (code.length >= 3) {
      return { kind: 'sync', syncCode: code };
    }
  }

  if (cmd === 'keluar' || cmd === 'tambah_pengeluaran') {
    return { kind: 'record', message: rest, forcedType: 'expense' };
  }

  if (cmd === 'masuk' || cmd === 'tambah_pemasukan') {
    return { kind: 'record', message: rest, forcedType: 'income' };
  }

  if (cmd === 'catat' || cmd === 'tambah') {
    return { kind: 'record', message: rest };
  }

  if (cmd === 'pengeluaran' || cmd === 'expense' || cmd === 'out') {
    if (!rest) return { kind: 'report_expense' };
    const month = parseMonthArgument(rest, referenceMonth);
    if (month) return { kind: 'report_expense', month };
    // Allow shorthand input like "/pengeluaran beli kopi 28rb"
    return { kind: 'record', message: rest, forcedType: 'expense' };
  }

  if (cmd === 'pemasukan' || cmd === 'income' || cmd === 'in') {
    if (!rest) return { kind: 'report_income' };
    const month = parseMonthArgument(rest, referenceMonth);
    if (month) return { kind: 'report_income', month };
    // Allow shorthand input like "/pemasukan gaji freelance 2.5jt"
    return { kind: 'record', message: rest, forcedType: 'income' };
  }

  if (
    cmd === 'sisa_kas' ||
    cmd === 'sisakas' ||
    cmd === 'saldo' ||
    cmd === 'kas' ||
    cmd === 'sisa' ||
    cmd === 'ringkasan' ||
    cmd === 'rekap'
  ) {
    const month = rest ? parseMonthArgument(rest, referenceMonth) : undefined;
    return { kind: 'report_balance', month };
  }

  return { kind: 'plain', message: trimmed };
}

/**
 * Forces transaction type when a user records via /keluar or /masuk.
 */
export function applyForcedTransactionType(
  parsed: ParsedTelegramTransaction,
  forcedType?: 'expense' | 'income'
): ParsedTelegramTransaction {
  if (!forcedType || parsed.type === forcedType) return parsed;
  return {
    ...parsed,
    type: forcedType,
    category: forcedType === 'income' ? 'Gaji & Pemasukan' : parsed.category === 'Gaji & Pemasukan' ? 'Lainnya' : parsed.category,
  };
}

export function formatTelegramHelpMessage(activeCode: string): string {
  return (
    `Perintah Bot KasSaku:\n\n` +
    `Lihat Laporan (Output):\n` +
    `• /pengeluaran — Total & rincian pengeluaran bulan ini\n` +
    `• /pemasukan — Total & daftar pemasukan bulan ini\n` +
    `• /sisa-kas (atau /sisa_kas) — Sisa uang & anggaran bulan ini\n` +
    `  Tips: Tambahkan nama bulan, misal /pengeluaran desember\n\n` +
    `Catat Transaksi (Input):\n` +
    `• /keluar kopi kenangan 28rb — Catat pengeluaran\n` +
    `• /masuk gaji freelance 2.5jt — Catat pemasukan\n` +
    `• /catat makan siang 35k — Deteksi otomatis\n` +
    `• Atau langsung ketik biasa: "bayar listrik PLN 350rb"\n\n` +
    `Pengaturan:\n` +
    `• /sync KODE — Hubungkan sesi dasbor (aktif: ${activeCode})`
  );
}

export function formatExpenseReport(
  transactions: TransactionRecord[],
  budgets: BudgetRecord[],
  month: string
): string {
  const label = formatMonthLabel(month);
  const summary = computeMonthlySummary(transactions, budgets, month);
  const breakdown = computeCategoryBreakdown(transactions, month);
  const recentExpenses = transactions
    .filter((t) => t.type === 'expense' && t.date.startsWith(month))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 5);

  if (recentExpenses.length === 0) {
    return (
      `Pengeluaran ${label}: Rp 0\n` +
      `Belum ada pengeluaran tercatat pada bulan ini.\n` +
      `Catat lewat: /keluar kopi 28rb`
    );
  }

  const lines: string[] = [
    `Pengeluaran Bulan ${label}`,
    `Total: ${formatRupiah(summary.totalExpense)}`,
  ];

  if (summary.totalBudget > 0) {
    lines.push(
      `Anggaran: ${summary.budgetUtilizationPct}% dari ${formatRupiah(summary.totalBudget)}`
    );
  }

  if (breakdown.length > 0) {
    lines.push('', 'Per Kategori:');
    for (const item of breakdown.slice(0, 5)) {
      lines.push(`• ${item.category}: ${formatRupiah(item.amount)} (${item.percentage}%)`);
    }
  }

  lines.push('', 'Pengeluaran Terbaru:');
  for (const tx of recentExpenses) {
    lines.push(`• ${formatIndonesianDate(tx.date)} — ${tx.description}: ${formatRupiah(tx.amount)}`);
  }

  return lines.join('\n');
}

export function formatIncomeReport(
  transactions: TransactionRecord[],
  budgets: BudgetRecord[],
  month: string
): string {
  const label = formatMonthLabel(month);
  const summary = computeMonthlySummary(transactions, budgets, month);
  const recentIncomes = transactions
    .filter((t) => t.type === 'income' && t.date.startsWith(month))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 5);

  if (recentIncomes.length === 0) {
    return (
      `Pemasukan ${label}: Rp 0\n` +
      `Belum ada pemasukan tercatat pada bulan ini.\n` +
      `Catat lewat: /masuk gaji 5jt`
    );
  }

  const lines: string[] = [
    `Pemasukan Bulan ${label}`,
    `Total: ${formatRupiah(summary.totalIncome)}`,
    '',
    'Pemasukan Terbaru:',
  ];

  for (const tx of recentIncomes) {
    lines.push(`• ${formatIndonesianDate(tx.date)} — ${tx.description}: ${formatRupiah(tx.amount)}`);
  }

  return lines.join('\n');
}

export function formatBalanceReport(
  transactions: TransactionRecord[],
  budgets: BudgetRecord[],
  month: string
): string {
  const label = formatMonthLabel(month);
  const summary = computeMonthlySummary(transactions, budgets, month);
  const progress = computeBudgetProgress(transactions, budgets, month);

  const lines: string[] = [
    `Sisa Kas Bulan ${label}`,
    `Sisa Kas: ${formatRupiah(summary.netCashflow)}`,
    `Pemasukan: ${formatRupiah(summary.totalIncome)}`,
    `Pengeluaran: ${formatRupiah(summary.totalExpense)}`,
  ];

  if (summary.totalBudget > 0) {
    lines.push(
      '',
      `Sisa Anggaran: ${formatRupiah(summary.remainingBudget)}`,
      `Terpakai: ${summary.budgetUtilizationPct}% dari ${formatRupiah(summary.totalBudget)}`
    );

    const risky = progress.filter((p) => p.status !== 'safe').slice(0, 3);
    if (risky.length > 0) {
      lines.push('', 'Perlu Perhatian:');
      for (const item of risky) {
        lines.push(`• ${item.category}: ${item.percentUsed}% (${item.statusLabel})`);
      }
    }
  }

  if (summary.netCashflow < 0) {
    lines.push('', 'Catatan: Pengeluaran melebihi pemasukan bulan ini.');
  }

  return lines.join('\n');
}

/**
 * Helper used in tests and fallback parsing to test record commands cleanly.
 */
export function parseRecordCommandMessage(
  text: string,
  defaultDate: string,
  forcedType?: 'expense' | 'income'
): ParsedTelegramTransaction | null {
  const parsed = parseIndonesianExpenseMessage(text, defaultDate);
  if (!parsed) return null;
  return applyForcedTransactionType(parsed, forcedType);
}
