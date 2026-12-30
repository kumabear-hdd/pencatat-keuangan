import type { ParsedTelegramTransaction, TransactionRecord } from './finance.ts';

export interface ServerTelegramHistoryEvent {
  id: string;
  syncCode: string;
  sender: string;
  chatId?: string;
  rawMessage: string;
  parsed: ParsedTelegramTransaction;
  parserEngine: 'gemini' | 'indonesia-nlp';
  replyText: string;
  receivedAt: string;
}

export interface MergeResult {
  merged: TransactionRecord[];
  newlyAdded: TransactionRecord[];
  addedCount: number;
}

/**
 * Pure helper that converts server Telegram history events into TransactionRecords,
 * deduplicates against existing dashboard records, and skips explicitly deleted IDs.
 */
export function mergeTelegramHistoryIntoTransactions(
  existing: TransactionRecord[],
  events: ServerTelegramHistoryEvent[],
  dismissedIds: ReadonlySet<string>,
  userId: string
): MergeResult {
  const existingIds = new Set(existing.map((tx) => tx.id));
  const newlyAdded: TransactionRecord[] = [];
  const seenEventIds = new Set<string>();

  for (const ev of events) {
    if (!ev || !ev.id || !ev.parsed) continue;
    if (seenEventIds.has(ev.id)) continue;
    seenEventIds.add(ev.id);

    if (existingIds.has(ev.id)) continue;
    if (dismissedIds.has(ev.id)) continue;

    const amount = Math.round(Number(ev.parsed.amount) || 0);
    if (amount <= 0) continue;

    const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(ev.parsed.date)
      ? ev.parsed.date
      : new Date().toISOString().slice(0, 10);

    newlyAdded.push({
      id: ev.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128),
      userId,
      type: ev.parsed.type === 'income' ? 'income' : 'expense',
      amount,
      category: String(ev.parsed.category || 'Lainnya').slice(0, 60),
      description: String(ev.parsed.description || ev.rawMessage || 'Transaksi Telegram').slice(0, 200),
      merchant: String(ev.parsed.merchant || '').slice(0, 100),
      source: 'telegram',
      rawMessage: String(ev.rawMessage || '').slice(0, 500),
      date: safeDate,
    });
  }

  const merged = [...newlyAdded, ...existing].sort((a, b) => b.date.localeCompare(a.date));
  return {
    merged,
    newlyAdded,
    addedCount: newlyAdded.length,
  };
}
