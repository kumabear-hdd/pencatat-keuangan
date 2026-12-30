export type TransactionType = 'expense' | 'income';
export type TransactionSource = 'telegram' | 'dashboard';

export const EXPENSE_CATEGORIES = [
  'Makanan & Minuman',
  'Transportasi',
  'Tagihan & Utilitas',
  'Belanja',
  'Hiburan',
  'Kesehatan',
  'Pendidikan',
  'Lainnya',
] as const;

export const INCOME_CATEGORIES = ['Gaji & Pemasukan', 'Lainnya'] as const;

export const ALL_CATEGORIES = [
  ...EXPENSE_CATEGORIES,
  'Gaji & Pemasukan',
] as const;

export type CategoryName = (typeof ALL_CATEGORIES)[number];

export interface TransactionRecord {
  id: string;
  userId: string;
  type: TransactionType;
  amount: number;
  category: string;
  description: string;
  merchant?: string;
  source: TransactionSource;
  rawMessage?: string;
  date: string; // YYYY-MM-DD
  createdAt?: string;
  updatedAt?: string;
}

export interface BudgetRecord {
  id: string;
  userId: string;
  category: string;
  limitAmount: number;
  month: string; // YYYY-MM
}

export interface CategoryMeta {
  name: string;
  color: string;
  bgTint: string;
  textTone: string;
}

export const CATEGORY_META: Record<string, CategoryMeta> = {
  'Makanan & Minuman': {
    name: 'Makanan & Minuman',
    color: '#0D9488',
    bgTint: 'bg-teal-50 dark:bg-teal-950/50',
    textTone: 'text-teal-700 dark:text-teal-300',
  },
  Transportasi: {
    name: 'Transportasi',
    color: '#0284C7',
    bgTint: 'bg-sky-50 dark:bg-sky-950/50',
    textTone: 'text-sky-700 dark:text-sky-300',
  },
  'Tagihan & Utilitas': {
    name: 'Tagihan & Utilitas',
    color: '#D97706',
    bgTint: 'bg-amber-50 dark:bg-amber-950/50',
    textTone: 'text-amber-700 dark:text-amber-300',
  },
  Belanja: {
    name: 'Belanja',
    color: '#7C3AED',
    bgTint: 'bg-violet-50 dark:bg-violet-950/50',
    textTone: 'text-violet-700 dark:text-violet-300',
  },
  Hiburan: {
    name: 'Hiburan',
    color: '#DB2777',
    bgTint: 'bg-pink-50 dark:bg-pink-950/50',
    textTone: 'text-pink-700 dark:text-pink-300',
  },
  Kesehatan: {
    name: 'Kesehatan',
    color: '#DC2626',
    bgTint: 'bg-rose-50 dark:bg-rose-950/50',
    textTone: 'text-rose-700 dark:text-rose-300',
  },
  Pendidikan: {
    name: 'Pendidikan',
    color: '#4F46E5',
    bgTint: 'bg-indigo-50 dark:bg-indigo-950/50',
    textTone: 'text-indigo-700 dark:text-indigo-300',
  },
  'Gaji & Pemasukan': {
    name: 'Gaji & Pemasukan',
    color: '#16A34A',
    bgTint: 'bg-emerald-50 dark:bg-emerald-950/50',
    textTone: 'text-emerald-700 dark:text-emerald-300',
  },
  Lainnya: {
    name: 'Lainnya',
    color: '#64748B',
    bgTint: 'bg-slate-100 dark:bg-slate-800/70',
    textTone: 'text-slate-700 dark:text-slate-300',
  },
};

export function getCategoryColor(category: string): string {
  return CATEGORY_META[category]?.color ?? '#64748B';
}

export function formatRupiah(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const prefix = safe < 0 ? '-Rp ' : 'Rp ';
  return prefix + Math.abs(safe).toLocaleString('id-ID');
}

export function formatCompactRupiah(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1_000_000_000) {
    return `${sign}Rp ${(abs / 1_000_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} M`;
  }
  if (abs >= 1_000_000) {
    return `${sign}Rp ${(abs / 1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} jt`;
  }
  if (abs >= 1_000) {
    return `${sign}Rp ${(abs / 1_000).toLocaleString('id-ID', { maximumFractionDigits: 0 })} rb`;
  }
  return `${sign}Rp ${Math.round(abs).toLocaleString('id-ID')}`;
}

export function formatIndonesianDate(dateStr: string): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateStr;
  const [y, m, d] = parts;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return `${d} ${months[(m - 1) % 12]} ${y}`;
}

export function formatMonthLabel(monthStr: string): string {
  const [y, m] = monthStr.split('-').map(Number);
  if (!y || !m) return monthStr;
  const months = [
    'Januari',
    'Februari',
    'Maret',
    'April',
    'Mei',
    'Juni',
    'Juli',
    'Agustus',
    'September',
    'Oktober',
    'November',
    'Desember',
  ];
  return `${months[(m - 1) % 12]} ${y}`;
}

export interface ParsedTelegramTransaction {
  type: TransactionType;
  amount: number;
  category: string;
  description: string;
  merchant: string;
  date: string;
  confidence: 'high' | 'medium';
}

const KEYWORD_CATEGORY_RULES: Array<{ category: string; keywords: string[] }> = [
  {
    category: 'Makanan & Minuman',
    keywords: [
      'makan', 'minum', 'kopi', 'coffee', 'kenangan', 'janji jiwa', 'starbucks', 'fore',
      'warteg', 'nasi', 'bakso', 'mie', 'ayam', 'sate', 'gofood', 'grabfood', 'shopeefood',
      'sarapan', 'siang', 'malam', 'jajan', 'snack', 'roti', 'kue', 'teh', 'boba', 'mixue', 'restoran', 'kafe',
    ],
  },
  {
    category: 'Transportasi',
    keywords: [
      'gojek', 'grab', 'goride', 'gocar', 'grabcar', 'grabbike', 'maxim', 'bluebird', 'taksi',
      'bensin', 'pertamax', 'pertalite', 'solar', 'bbm', 'shell', 'spbu', 'parkir', 'tol',
      'etoll', 'flazz', 'kereta', 'krl', 'mrt', 'lrt', 'transjakarta', 'busway', 'tiket', 'ojol', 'servis motor',
    ],
  },
  {
    category: 'Tagihan & Utilitas',
    keywords: [
      'listrik', 'pln', 'token', 'pdam', 'air', 'wifi', 'internet', 'indihome', 'biznet', 'firstmedia',
      'pulsa', 'paket data', 'telkomsel', 'xl', 'indosat', 'tri', 'axis', 'byu', 'cicilan', 'kos', 'kontrakan', 'sewa', 'iuran',
    ],
  },
  {
    category: 'Belanja',
    keywords: [
      'belanja', 'indomaret', 'alfamart', 'alfamidi', 'superindo', 'hypermart', 'tokopedia',
      'shopee', 'lazada', 'blibli', 'baju', 'sepatu', 'celana', 'skincare', 'sabun', 'shampoo', 'deterjen', 'supermarket', 'minimarket',
    ],
  },
  {
    category: 'Hiburan',
    keywords: [
      'nonton', 'bioskop', 'xxi', 'cgv', 'cinepolis', 'netflix', 'spotify', 'youtube', 'disney',
      'game', 'steam', 'topup', 'karaoke', 'liburan', 'wisata', 'konser',
    ],
  },
  {
    category: 'Kesehatan',
    keywords: [
      'obat', 'apotek', 'kimia farma', 'k24', 'halodoc', 'dokter', 'klinik', 'rumah sakit',
      'rs', 'bpjs', 'vitamin', 'suplemen', 'periksa', 'gigi', 'lab',
    ],
  },
  {
    category: 'Pendidikan',
    keywords: [
      'buku', 'kursus', 'seminar', 'pelatihan', 'kelas', 'spp', 'ukt', 'kuliah', 'sekolah', 'udemy', 'alat tulis',
    ],
  },
];

const INCOME_KEYWORDS = [
  'gaji', 'salary', 'pemasukan', 'terima', 'dapat', 'masuk', 'bonus', 'thr', 'honor',
  'freelance', 'komisi', 'dividen', 'jualan', 'omzet', 'cashback', 'refund', 'reimburse',
];

/**
 * Parses Indonesian amount expressions like "28rb", "1.5jt", "Rp 35.000", "250k", "50ribu".
 */
export function extractIndonesianAmount(text: string): number {
  const lower = text.toLowerCase();

  // Match patterns with multiplier suffixes first (jt/juta, rb/ribu/rbu/k)
  const suffixMatch = lower.match(
    /(?:rp\.?\s*)?(\d+(?:[.,]\d+)?)\s*(jt|juta|rb|ribu|rbu|k)\b/
  );
  if (suffixMatch) {
    const rawNum = suffixMatch[1];
    const unit = suffixMatch[2];
    const normalized = parseFloat(rawNum.replace(',', '.'));
    if (Number.isFinite(normalized) && normalized > 0) {
      if (unit === 'jt' || unit === 'juta') return Math.round(normalized * 1_000_000);
      return Math.round(normalized * 1_000);
    }
  }

  // Match Indonesian formatted numbers e.g. "Rp 150.000" or "35.000" or plain >= 100
  const plainMatches = [...lower.matchAll(/(?:rp\.?\s*)?(\d{1,3}(?:\.\d{3})+|\d{3,10})(?:,\d{1,2})?/g)];
  for (const m of plainMatches) {
    const digits = m[1].replace(/\./g, '');
    const val = parseInt(digits, 10);
    if (Number.isFinite(val) && val >= 100) {
      return val;
    }
  }

  return 0;
}

export function parseIndonesianExpenseMessage(
  rawText: string,
  defaultDate: string = new Date().toISOString().slice(0, 10)
): ParsedTelegramTransaction | null {
  const cleaned = rawText.trim();
  if (!cleaned) return null;

  const amount = extractIndonesianAmount(cleaned);
  if (!amount || amount <= 0) return null;

  const lower = cleaned.toLowerCase();
  const isIncome = INCOME_KEYWORDS.some((kw) => new RegExp(`\\b${kw}\\b`, 'i').test(lower));
  const type: TransactionType = isIncome ? 'income' : 'expense';

  let category = type === 'income' ? 'Gaji & Pemasukan' : 'Lainnya';
  if (type === 'expense') {
    for (const rule of KEYWORD_CATEGORY_RULES) {
      if (rule.keywords.some((kw) => lower.includes(kw))) {
        category = rule.category;
        break;
      }
    }
  }

  // Build clean description by removing amount token and filler words
  let desc = cleaned
    .replace(/(?:rp\.?\s*)?\d+(?:[.,]\d+)?\s*(?:jt|juta|rb|ribu|rbu|k)\b/gi, '')
    .replace(/(?:rp\.?\s*)?(?:\d{1,3}(?:\.\d{3})+|\d{3,10})(?:,\d{1,2})?/g, '')
    .replace(/^(?:catat|beli|bayar|habis|barusan|tadi|keluar|masuk|terima)\s+/i, '')
    .replace(/\b(?:pake|pakai|via|dengan|lewat)\s+(?:qris|gopay|ovo|dana|bca|mandiri|cash|tunai|shopeepay)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!desc) {
    desc = type === 'income' ? 'Pemasukan via Telegram' : `Pengeluaran ${category}`;
  } else {
    desc = desc.charAt(0).toUpperCase() + desc.slice(1);
  }

  // Extract merchant hint (last 1-2 meaningful capitalized/brand words or first noun phrase)
  const merchantMatch = cleaned.match(
    /(?:di|ke|dari|warung|toko)\s+([a-zA-Z0-9\s]{2,24}?)(?=\s+(?:rp|\d|$))/i
  );
  const merchant = merchantMatch ? merchantMatch[1].trim() : '';

  return {
    type,
    amount,
    category,
    description: desc.slice(0, 200),
    merchant: merchant.slice(0, 100),
    date: defaultDate,
    confidence: category !== 'Lainnya' ? 'high' : 'medium',
  };
}

export interface MonthlySummary {
  totalExpense: number;
  totalIncome: number;
  totalBudget: number;
  remainingBudget: number;
  budgetUtilizationPct: number;
  telegramCount: number;
  dashboardCount: number;
  netCashflow: number;
}

export function computeMonthlySummary(
  transactions: TransactionRecord[],
  budgets: BudgetRecord[],
  month: string
): MonthlySummary {
  const monthTx = transactions.filter((t) => t.date.startsWith(month));
  const totalExpense = monthTx
    .filter((t) => t.type === 'expense')
    .reduce((sum, t) => sum + t.amount, 0);
  const totalIncome = monthTx
    .filter((t) => t.type === 'income')
    .reduce((sum, t) => sum + t.amount, 0);
  const totalBudget = budgets
    .filter((b) => b.month === month)
    .reduce((sum, b) => sum + b.limitAmount, 0);
  const telegramCount = monthTx.filter((t) => t.source === 'telegram').length;
  const dashboardCount = monthTx.filter((t) => t.source === 'dashboard').length;

  const remainingBudget = totalBudget - totalExpense;
  const budgetUtilizationPct =
    totalBudget > 0 ? Math.round((totalExpense / totalBudget) * 100) : 0;

  return {
    totalExpense,
    totalIncome,
    totalBudget,
    remainingBudget,
    budgetUtilizationPct,
    telegramCount,
    dashboardCount,
    netCashflow: totalIncome - totalExpense,
  };
}

export interface BudgetProgressItem {
  id: string;
  category: string;
  limitAmount: number;
  spentAmount: number;
  remainingAmount: number;
  percentUsed: number;
  status: 'safe' | 'warning' | 'exceeded';
  statusLabel: string;
}

export function computeBudgetProgress(
  transactions: TransactionRecord[],
  budgets: BudgetRecord[],
  month: string
): BudgetProgressItem[] {
  const expenseByCategory = new Map<string, number>();
  for (const t of transactions) {
    if (t.type === 'expense' && t.date.startsWith(month)) {
      expenseByCategory.set(t.category, (expenseByCategory.get(t.category) ?? 0) + t.amount);
    }
  }

  return budgets
    .filter((b) => b.month === month)
    .map((b) => {
      const spent = expenseByCategory.get(b.category) ?? 0;
      const pct = b.limitAmount > 0 ? Math.round((spent / b.limitAmount) * 100) : 0;
      let status: 'safe' | 'warning' | 'exceeded' = 'safe';
      let statusLabel = 'Aman';
      if (pct >= 100) {
        status = 'exceeded';
        statusLabel = 'Melebihi Batas';
      } else if (pct >= 80) {
        status = 'warning';
        statusLabel = 'Hampir Habis';
      }
      return {
        id: b.id,
        category: b.category,
        limitAmount: b.limitAmount,
        spentAmount: spent,
        remainingAmount: b.limitAmount - spent,
        percentUsed: pct,
        status,
        statusLabel,
      };
    })
    .sort((a, b) => b.percentUsed - a.percentUsed);
}

export interface CategoryBreakdownItem {
  category: string;
  amount: number;
  percentage: number;
  color: string;
}

export function computeCategoryBreakdown(
  transactions: TransactionRecord[],
  month: string
): CategoryBreakdownItem[] {
  const totals = new Map<string, number>();
  let grandTotal = 0;

  for (const t of transactions) {
    if (t.type === 'expense' && t.date.startsWith(month)) {
      totals.set(t.category, (totals.get(t.category) ?? 0) + t.amount);
      grandTotal += t.amount;
    }
  }

  return Array.from(totals.entries())
    .map(([category, amount]) => ({
      category,
      amount,
      percentage: grandTotal > 0 ? Math.round((amount / grandTotal) * 100) : 0,
      color: getCategoryColor(category),
    }))
    .sort((a, b) => b.amount - a.amount);
}

export interface DailySeriesPoint {
  date: string;
  label: string;
  expense: number;
  income: number;
}

export function computeDailySeries(
  transactions: TransactionRecord[],
  month: string,
  maxPoints: number = 14
): DailySeriesPoint[] {
  const byDate = new Map<string, { expense: number; income: number }>();

  for (const t of transactions) {
    if (!t.date.startsWith(month)) continue;
    const entry = byDate.get(t.date) ?? { expense: 0, income: 0 };
    if (t.type === 'expense') entry.expense += t.amount;
    else entry.income += t.amount;
    byDate.set(t.date, entry);
  }

  const sortedDates = Array.from(byDate.keys()).sort();
  const sliced = sortedDates.slice(-maxPoints);

  return sliced.map((date) => {
    const val = byDate.get(date)!;
    const day = date.slice(8, 10);
    return {
      date,
      label: day,
      expense: val.expense,
      income: val.income,
    };
  });
}
