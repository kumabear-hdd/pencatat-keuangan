import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import {
  ALL_CATEGORIES,
  formatRupiah,
  parseIndonesianExpenseMessage,
  type BudgetRecord,
  type ParsedTelegramTransaction,
  type TransactionRecord,
} from './src/utils/finance.ts';
import {
  applyForcedTransactionType,
  formatBalanceReport,
  formatExpenseReport,
  formatIncomeReport,
  formatTelegramHelpMessage,
  parseTelegramCommand,
} from './src/utils/telegramCommands.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function getTelegramBotToken(): string {
  return (process.env.TELEGRAM_BOT_TOKEN || '').trim();
}

function getTelegramWebhookSecret(): string {
  return (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
}

const DATA_DIR = path.resolve(__dirname, '.data');
const QUEUE_FILE = path.join(DATA_DIR, 'tg-queue.json');
const HISTORY_FILE = path.join(DATA_DIR, 'tg-history.json');
const BINDINGS_FILE = path.join(DATA_DIR, 'tg-bindings.json');
const SNAPSHOTS_FILE = path.join(DATA_DIR, 'tg-snapshots.json');

interface SyncSnapshot {
  month: string;
  transactions: TransactionRecord[];
  budgets: BudgetRecord[];
  updatedAt: string;
}

export interface QueuedTelegramEvent {
  id: string;
  syncCode: string;
  sender: string;
  chatId: string;
  rawMessage: string;
  parsed: ParsedTelegramTransaction;
  parserEngine: 'gemini' | 'indonesia-nlp';
  replyText: string;
  receivedAt: string;
}

function ensureQueueFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(QUEUE_FILE)) {
    fs.writeFileSync(QUEUE_FILE, '[]', 'utf8');
  }
}

function readQueue(): QueuedTelegramEvent[] {
  try {
    ensureQueueFile();
    const raw = fs.readFileSync(QUEUE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeQueue(events: QueuedTelegramEvent[]) {
  ensureQueueFile();
  fs.writeFileSync(QUEUE_FILE, JSON.stringify(events.slice(-200), null, 2), 'utf8');
}

function readHistory(): QueuedTelegramEvent[] {
  try {
    ensureQueueFile();
    if (!fs.existsSync(HISTORY_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function appendHistory(event: QueuedTelegramEvent) {
  const history = readHistory();
  if (history.some((e) => e.id === event.id)) return;
  history.push(event);
  ensureQueueFile();
  fs.writeFileSync(HISTORY_FILE, JSON.stringify(history.slice(-500), null, 2), 'utf8');
}

function getMergedTelegramHistory(syncCode: string): QueuedTelegramEvent[] {
  const byId = new Map<string, QueuedTelegramEvent>();
  const history = readHistory().filter((e) => e.syncCode === syncCode);
  const queue = readQueue().filter((e) => e.syncCode === syncCode);

  for (const ev of [...history, ...queue]) {
    byId.set(ev.id, ev);
  }

  // Also include any tg_* records already preserved in the server snapshot
  const snapshots = readSnapshots();
  const snap = snapshots[syncCode];
  if (snap) {
    for (const tx of snap.transactions) {
      if (tx.source === 'telegram' && tx.id.startsWith('tg_') && !byId.has(tx.id)) {
        byId.set(tx.id, {
          id: tx.id,
          syncCode,
          sender: '@pengguna_tg',
          chatId: '',
          rawMessage: tx.rawMessage || tx.description,
          parsed: {
            type: tx.type,
            amount: tx.amount,
            category: tx.category,
            description: tx.description,
            merchant: tx.merchant || '',
            date: tx.date,
            confidence: 'high',
          },
          parserEngine: 'indonesia-nlp',
          replyText: '',
          receivedAt: snap.updatedAt,
        });
      }
    }
  }

  return Array.from(byId.values()).sort((a, b) =>
    (b.receivedAt || b.parsed.date).localeCompare(a.receivedAt || a.parsed.date)
  );
}

function readBindings(): Record<string, string> {
  try {
    ensureQueueFile();
    if (!fs.existsSync(BINDINGS_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(BINDINGS_FILE, 'utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveBinding(chatId: string, username: string, syncCode: string) {
  const cleanCode = syncCode.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'KASSAKU-DEMO';
  const bindings = readBindings();
  const cleanChatId = chatId.trim();
  const cleanUser = username.trim().toLowerCase().replace(/^@/, '');
  if (cleanChatId) bindings[`chat:${cleanChatId}`] = cleanCode;
  if (cleanUser) bindings[`user:${cleanUser}`] = cleanCode;
  bindings['default:last'] = cleanCode;
  ensureQueueFile();
  fs.writeFileSync(BINDINGS_FILE, JSON.stringify(bindings, null, 2), 'utf8');
}

function resolveSyncCode(chatId: string, username: string, explicitSyncCode?: string): string {
  const explicit = (explicitSyncCode || '').trim();
  if (explicit && explicit !== 'KASSAKU-DEMO') return explicit;
  const bindings = readBindings();
  const cleanChatId = chatId.trim();
  const cleanUser = username.trim().toLowerCase().replace(/^@/, '');
  if (cleanChatId && bindings[`chat:${cleanChatId}`]) return bindings[`chat:${cleanChatId}`];
  if (cleanUser && bindings[`user:${cleanUser}`]) return bindings[`user:${cleanUser}`];
  if (bindings['default:last']) return bindings['default:last'];
  return explicit || 'KASSAKU-DEMO';
}

function readSnapshots(): Record<string, SyncSnapshot> {
  try {
    ensureQueueFile();
    if (!fs.existsSync(SNAPSHOTS_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(SNAPSHOTS_FILE, 'utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, SyncSnapshot>) : {};
  } catch {
    return {};
  }
}

function writeSnapshots(snapshots: Record<string, SyncSnapshot>) {
  ensureQueueFile();
  fs.writeFileSync(SNAPSHOTS_FILE, JSON.stringify(snapshots, null, 2), 'utf8');
}

function sanitizeTransaction(raw: unknown): TransactionRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = String(obj.id || '').slice(0, 120);
  const date = String(obj.date || '');
  const amount = Number(obj.amount);
  if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(amount) || amount < 0) {
    return null;
  }
  return {
    id,
    userId: String(obj.userId || 'local').slice(0, 120),
    type: obj.type === 'income' ? 'income' : 'expense',
    amount: Math.round(amount),
    category: String(obj.category || 'Lainnya').slice(0, 64),
    description: String(obj.description || '').slice(0, 200),
    merchant: obj.merchant ? String(obj.merchant).slice(0, 100) : '',
    source: obj.source === 'telegram' ? 'telegram' : 'dashboard',
    rawMessage: obj.rawMessage ? String(obj.rawMessage).slice(0, 500) : '',
    date,
  };
}

function sanitizeBudget(raw: unknown): BudgetRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = String(obj.id || '').slice(0, 120);
  const month = String(obj.month || '');
  const limitAmount = Number(obj.limitAmount);
  if (!id || !/^\d{4}-\d{2}$/.test(month) || !Number.isFinite(limitAmount) || limitAmount < 0) {
    return null;
  }
  return {
    id,
    userId: String(obj.userId || 'local').slice(0, 120),
    category: String(obj.category || 'Lainnya').slice(0, 64),
    limitAmount: Math.round(limitAmount),
    month,
  };
}

function saveSnapshot(
  syncCode: string,
  month: string,
  rawTransactions: unknown[],
  rawBudgets: unknown[]
) {
  const cleanCode = syncCode.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'KASSAKU-DEMO';
  const cleanMonth = /^\d{4}-\d{2}$/.test(month) ? month : new Date().toISOString().slice(0, 7);
  const transactions = rawTransactions
    .map(sanitizeTransaction)
    .filter((t): t is TransactionRecord => Boolean(t))
    .slice(0, 500);
  const budgets = rawBudgets
    .map(sanitizeBudget)
    .filter((b): b is BudgetRecord => Boolean(b))
    .slice(0, 100);

  const snapshots = readSnapshots();
  snapshots[cleanCode] = {
    month: cleanMonth,
    transactions,
    budgets,
    updatedAt: new Date().toISOString(),
  };
  writeSnapshots(snapshots);
}

function getEffectiveSnapshot(syncCode: string): SyncSnapshot {
  const snapshots = readSnapshots();
  const existing = snapshots[syncCode];
  const pendingEvents = readQueue().filter((e) => e.syncCode === syncCode);

  const baseTx = existing ? [...existing.transactions] : [];
  const seenIds = new Set(baseTx.map((t) => t.id));
  for (const ev of pendingEvents) {
    if (seenIds.has(ev.id)) continue;
    seenIds.add(ev.id);
    baseTx.unshift({
      id: ev.id,
      userId: 'telegram',
      type: ev.parsed.type,
      amount: ev.parsed.amount,
      category: ev.parsed.category,
      description: ev.parsed.description,
      merchant: ev.parsed.merchant || '',
      source: 'telegram',
      rawMessage: ev.rawMessage,
      date: ev.parsed.date,
    });
  }

  return {
    month: existing?.month || new Date().toISOString().slice(0, 7),
    transactions: baseTx,
    budgets: existing?.budgets || [],
    updatedAt: existing?.updatedAt || new Date().toISOString(),
  };
}

function appendTransactionToSnapshot(syncCode: string, ev: QueuedTelegramEvent) {
  const snapshots = readSnapshots();
  const current = snapshots[syncCode] || {
    month: ev.parsed.date.slice(0, 7),
    transactions: [],
    budgets: [],
    updatedAt: new Date().toISOString(),
  };
  if (current.transactions.some((t) => t.id === ev.id)) return;
  current.transactions.unshift({
    id: ev.id,
    userId: 'telegram',
    type: ev.parsed.type,
    amount: ev.parsed.amount,
    category: ev.parsed.category,
    description: ev.parsed.description,
    merchant: ev.parsed.merchant || '',
    source: 'telegram',
    rawMessage: ev.rawMessage,
    date: ev.parsed.date,
  });
  current.transactions = current.transactions.slice(0, 500);
  current.updatedAt = new Date().toISOString();
  snapshots[syncCode] = current;
  writeSnapshots(snapshots);
}

async function registerTelegramCommands() {
  const token = getTelegramBotToken();
  if (!token) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/setMyCommands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        commands: [
          { command: 'pengeluaran', description: 'Lihat pengeluaran bulanan' },
          { command: 'pemasukan', description: 'Lihat pemasukan bulanan' },
          { command: 'sisa_kas', description: 'Lihat sisa kas & anggaran bulan ini' },
          { command: 'keluar', description: 'Catat pengeluaran (/keluar kopi 28rb)' },
          { command: 'masuk', description: 'Catat pemasukan (/masuk gaji 5jt)' },
          { command: 'catat', description: 'Catat transaksi otomatis' },
          { command: 'sync', description: 'Hubungkan kode sesi dasbor' },
          { command: 'bantuan', description: 'Daftar perintah Bot KasSaku' },
        ],
      }),
    });
  } catch (err) {
    console.warn('Gagal mendaftarkan daftar perintah Telegram:', err);
  }
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.trim() === '') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function parseExpenseWithGemini(
  message: string,
  defaultDate: string
): Promise<ParsedTelegramTransaction | null> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY belum dikonfigurasi pada server.');
  }

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: `Ekstrak transaksi keuangan dari pesan Telegram berbahasa Indonesia berikut:\n"${message}"\nTanggal default jika tidak disebutkan: ${defaultDate}`,
    system_instruction:
      'Kamu adalah asisten pencatat keuangan berbahasa Indonesia di Telegram. Ubah pesan singkat Telegram (seperti "kopi kenangan 28rb", "bayar listrik 350k", "terima gaji 8.5jt") menjadi JSON terstruktur. Kategori harus salah satu dari: Makanan & Minuman, Transportasi, Tagihan & Utilitas, Belanja, Hiburan, Kesehatan, Pendidikan, Gaji & Pemasukan, Lainnya. Jika nominal tidak ditemukan, isi amount = 0.',
    generation_config: { thinking_level: 'minimal' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['expense', 'income'] },
          amount: { type: 'number' },
          category: { type: 'string', enum: [...ALL_CATEGORIES] },
          description: { type: 'string' },
          merchant: { type: 'string' },
          date: { type: 'string' },
        },
        required: ['type', 'amount', 'category', 'description', 'date'],
      },
    },
  });

  const text = interaction.output_text?.trim();
  if (!text) return null;
  const data = JSON.parse(text) as Partial<ParsedTelegramTransaction>;
  if (!data.amount || data.amount <= 0) return null;

  const validDate =
    data.date && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(data.date) ? data.date : defaultDate;

  return {
    type: data.type === 'income' ? 'income' : 'expense',
    amount: Math.round(Number(data.amount)),
    category: ALL_CATEGORIES.includes(data.category as (typeof ALL_CATEGORIES)[number])
      ? String(data.category)
      : 'Lainnya',
    description: String(data.description || message).slice(0, 200),
    merchant: String(data.merchant || '').slice(0, 100),
    date: validDate,
    confidence: 'high',
  };
}

function extractTelegramPayload(
  body: Record<string, unknown>,
  querySyncCode?: string
): {
  sender: string;
  chatId: string;
  message: string;
  syncCode: string;
  isTelegramBotApi: boolean;
} {
  // 1. Official Telegram Bot API Update object (message or edited_message)
  const tgMsg = (body.message ?? body.edited_message) as
    | {
        chat?: { id?: number | string };
        from?: { username?: string; first_name?: string; id?: number | string };
        text?: string;
        caption?: string;
      }
    | undefined;

  if (tgMsg && typeof tgMsg === 'object' && tgMsg.chat) {
    const username = tgMsg.from?.username
      ? `@${tgMsg.from.username}`
      : tgMsg.from?.first_name || 'Pengguna Telegram';
    return {
      sender: String(username),
      chatId: String(tgMsg.chat.id ?? ''),
      message: String(tgMsg.text ?? tgMsg.caption ?? ''),
      syncCode: String(querySyncCode || body.syncCode || 'KASSAKU-DEMO'),
      isTelegramBotApi: true,
    };
  }

  // 2. Direct JSON / Simulator format
  const message = String(body.message ?? body.text ?? body.pesan ?? '');
  const sender = String(body.sender ?? body.username ?? body.from ?? '@pengguna_tg');
  const chatId = String(body.chatId ?? body.chat_id ?? '');
  const syncCode = String(querySyncCode ?? body.syncCode ?? body.code ?? 'KASSAKU-DEMO');

  return { sender, chatId, message, syncCode, isTelegramBotApi: false };
}

async function sendTelegramReply(chatId: string, text: string) {
  const token = getTelegramBotToken();
  if (!token || !chatId) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
      }),
    });
  } catch (err) {
    console.warn('Gagal mengirim balasan ke API Telegram:', err);
  }
}

function buildIndonesianReply(parsed: ParsedTelegramTransaction): string {
  const kind = parsed.type === 'income' ? 'Pemasukan' : 'Pengeluaran';
  return (
    `Tercatat di KasSaku!\n` +
    `${kind}: ${parsed.description}\n` +
    `Nominal: ${formatRupiah(parsed.amount)}\n` +
    `Kategori: ${parsed.category}\n` +
    `Tanggal: ${parsed.date}`
  );
}

// SSE subscribers keyed by syncCode
const sseClients = new Map<string, Set<Response>>();

function broadcastEvent(event: QueuedTelegramEvent) {
  const targets = sseClients.get(event.syncCode);
  if (!targets) return;
  const payload = `event: transaction\ndata: ${JSON.stringify(event)}\n\n`;
  for (const res of targets) {
    res.write(payload);
  }
}

async function processTelegramMessage(params: {
  sender: string;
  chatId: string;
  message: string;
  syncCode?: string;
  preferAi: boolean;
  isTelegramBotApi: boolean;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const trimmed = params.message.trim();
  if (!trimmed) {
    return {
      status: 400,
      body: {
        error: 'Pesan Telegram kosong. Sertakan nominal dan keterangan, misalnya "beli kopi 28rb".',
      },
    };
  }

  const resolvedSyncCode = resolveSyncCode(params.chatId, params.sender, params.syncCode);
  const snapshot = getEffectiveSnapshot(resolvedSyncCode);
  const referenceMonth = snapshot.month || new Date().toISOString().slice(0, 7);
  const intent = parseTelegramCommand(trimmed, referenceMonth);

  if (intent.kind === 'help') {
    const welcome = formatTelegramHelpMessage(resolvedSyncCode);
    if (params.isTelegramBotApi && params.chatId) {
      await sendTelegramReply(params.chatId, welcome);
    }
    return { status: 200, body: { ok: true, command: true, replyText: welcome } };
  }

  if (intent.kind === 'sync') {
    saveBinding(params.chatId, params.sender, intent.syncCode);
    const reply = `Berhasil! Chat Telegram ini sekarang terhubung ke sesi KasSaku: ${intent.syncCode}`;
    if (params.isTelegramBotApi && params.chatId) {
      await sendTelegramReply(params.chatId, reply);
    }
    return { status: 200, body: { ok: true, command: true, replyText: reply } };
  }

  if (intent.kind === 'report_expense') {
    const targetMonth = intent.month || referenceMonth;
    const reply = formatExpenseReport(snapshot.transactions, snapshot.budgets, targetMonth);
    if (params.isTelegramBotApi && params.chatId) {
      await sendTelegramReply(params.chatId, reply);
    }
    return { status: 200, body: { ok: true, command: true, replyText: reply } };
  }

  if (intent.kind === 'report_income') {
    const targetMonth = intent.month || referenceMonth;
    const reply = formatIncomeReport(snapshot.transactions, snapshot.budgets, targetMonth);
    if (params.isTelegramBotApi && params.chatId) {
      await sendTelegramReply(params.chatId, reply);
    }
    return { status: 200, body: { ok: true, command: true, replyText: reply } };
  }

  if (intent.kind === 'report_balance') {
    const targetMonth = intent.month || referenceMonth;
    const reply = formatBalanceReport(snapshot.transactions, snapshot.budgets, targetMonth);
    if (params.isTelegramBotApi && params.chatId) {
      await sendTelegramReply(params.chatId, reply);
    }
    return { status: 200, body: { ok: true, command: true, replyText: reply } };
  }

  const recordText = intent.kind === 'record' ? intent.message.trim() : trimmed;
  const forcedType = intent.kind === 'record' ? intent.forcedType : undefined;

  if (!recordText) {
    const hint =
      forcedType === 'income'
        ? 'Sertakan keterangan & nominal pemasukan. Contoh: /masuk gaji freelance 2.5jt'
        : forcedType === 'expense'
          ? 'Sertakan keterangan & nominal pengeluaran. Contoh: /keluar kopi kenangan 28rb'
          : 'Sertakan keterangan & nominal transaksi. Contoh: /catat makan siang 35k';
    if (params.isTelegramBotApi && params.chatId) {
      await sendTelegramReply(params.chatId, hint);
      return { status: 200, body: { ok: true, command: true, replyText: hint } };
    }
    return { status: 400, body: { error: hint, replyText: hint } };
  }

  const today = new Date().toISOString().slice(0, 10);
  const useGemini = params.preferAi && Boolean(getGeminiClient());
  let parsed: ParsedTelegramTransaction | null = null;
  let parserEngine: 'gemini' | 'indonesia-nlp' = 'indonesia-nlp';

  if (useGemini) {
    try {
      parsed = await Promise.race([
        parseExpenseWithGemini(recordText, today),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
      ]);
      if (parsed) parserEngine = 'gemini';
    } catch (err) {
      console.warn('Gemini parse fallback triggered on Telegram message:', err);
    }
  }

  if (!parsed) {
    parsed = parseIndonesianExpenseMessage(recordText, today);
    parserEngine = 'indonesia-nlp';
  }

  if (!parsed) {
    const errReply =
      'Maaf, nominal belum terbaca. Coba kirim seperti: /keluar kopi 28rb, /masuk gaji 5jt, atau /bantuan untuk daftar perintah.';
    if (params.isTelegramBotApi && params.chatId) {
      await sendTelegramReply(params.chatId, errReply);
      return { status: 200, body: { ok: false, replyText: errReply } };
    }
    return {
      status: 422,
      body: {
        error:
          'Nominal transaksi tidak terbaca. Contoh format: /keluar makan siang 35rb atau /masuk bonus 500rb.',
        replyText: errReply,
      },
    };
  }

  const finalParsed = applyForcedTransactionType(parsed, forcedType);
  const event: QueuedTelegramEvent = {
    id: `tg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    syncCode: resolvedSyncCode,
    sender: params.sender.trim() || '@pengguna_tg',
    chatId: params.chatId.trim(),
    rawMessage: trimmed.slice(0, 500),
    parsed: finalParsed,
    parserEngine,
    replyText: buildIndonesianReply(finalParsed),
    receivedAt: new Date().toISOString(),
  };

  const queue = readQueue();
  queue.push(event);
  writeQueue(queue);
  appendHistory(event);
  appendTransactionToSnapshot(resolvedSyncCode, event);
  broadcastEvent(event);

  if (params.isTelegramBotApi && params.chatId) {
    await sendTelegramReply(params.chatId, event.replyText);
  }

  return {
    status: 201,
    body: {
      ok: true,
      event,
      replyText: event.replyText,
    },
  };
}

let pollingActive = false;
let pollingTokenInUse = '';
let pollingAbortController: AbortController | null = null;
let updateOffset = 0;

function stopTelegramPolling() {
  pollingActive = false;
  pollingTokenInUse = '';
  if (pollingAbortController) {
    pollingAbortController.abort();
    pollingAbortController = null;
  }
}

function isProtectedPreviewUrl(url: string): boolean {
  return /ais-dev-|localhost|127\.0\.0\.1/i.test(url);
}

async function startTelegramPolling(forcePolling = false): Promise<{
  started: boolean;
  mode: 'polling' | 'webhook' | 'unconfigured';
  reason?: string;
}> {
  const token = getTelegramBotToken();
  if (!token) {
    stopTelegramPolling();
    return { started: false, mode: 'unconfigured', reason: 'TELEGRAM_BOT_TOKEN belum disetel.' };
  }

  if (pollingActive && pollingTokenInUse === token) {
    return { started: true, mode: 'polling' };
  }

  stopTelegramPolling();

  try {
    const whRes = await fetch(`https://api.telegram.org/bot${token}/getWebhookInfo`);
    const whData = (await whRes.json()) as { ok?: boolean; result?: { url?: string } };
    const currentWebhook = whData.result?.url || '';

    // AI Studio's ais-dev-* URL redirects external callers to Google Sign-In (__cookie_check.html),
    // so Telegram webhooks cannot reach it. Automatically switch to getUpdates long polling instead.
    if (currentWebhook && !isProtectedPreviewUrl(currentWebhook) && !forcePolling) {
      return { started: false, mode: 'webhook' };
    }

    if (currentWebhook) {
      await fetch(`https://api.telegram.org/bot${token}/deleteWebhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ drop_pending_updates: false }),
      });
    }
  } catch (err) {
    console.warn('Gagal memeriksa status webhook Telegram saat boot:', err);
  }

  pollingActive = true;
  pollingTokenInUse = token;

  void (async () => {
    while (pollingActive && getTelegramBotToken() === token) {
      pollingAbortController = new AbortController();
      try {
        const res = await fetch(
          `https://api.telegram.org/bot${token}/getUpdates?offset=${updateOffset}&timeout=15&allowed_updates=${encodeURIComponent(
            JSON.stringify(['message', 'edited_message'])
          )}`,
          { signal: pollingAbortController.signal }
        );
        const data = (await res.json()) as {
          ok?: boolean;
          error_code?: number;
          description?: string;
          result?: Array<Record<string, unknown> & { update_id?: number }>;
        };

        if (!data.ok) {
          if (data.error_code === 409) {
            console.warn('Telegram getUpdates berhenti karena webhook eksternal aktif (409).');
            stopTelegramPolling();
            break;
          }
          if (data.error_code === 401 || data.error_code === 404) {
            console.warn('Token bot Telegram tidak valid:', data.description);
            stopTelegramPolling();
            break;
          }
          await new Promise((r) => setTimeout(r, 3000));
          continue;
        }

        if (Array.isArray(data.result)) {
          for (const upd of data.result) {
            if (typeof upd.update_id === 'number') {
              updateOffset = Math.max(updateOffset, upd.update_id + 1);
            }
            const extracted = extractTelegramPayload(upd);
            if (!extracted.message.trim()) continue;
            await processTelegramMessage({
              sender: extracted.sender,
              chatId: extracted.chatId,
              message: extracted.message,
              syncCode: extracted.syncCode,
              preferAi: true,
              isTelegramBotApi: true,
            });
          }
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') break;
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  })();

  return { started: true, mode: 'polling' };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(getGeminiClient()),
      telegramBotConfigured: Boolean(getTelegramBotToken()),
    });
  });

  // Verify current server-side TELEGRAM_BOT_TOKEN with Telegram getMe (never exposes token)
  app.get('/api/telegram/bot-info', async (_req: Request, res: Response) => {
    const token = getTelegramBotToken();
    if (!token) {
      res.status(200).json({ configured: false, ok: false, error: 'TELEGRAM_BOT_TOKEN belum disetel.' });
      return;
    }
    try {
      const [meRes, whRes] = await Promise.all([
        fetch(`https://api.telegram.org/bot${token}/getMe`),
        fetch(`https://api.telegram.org/bot${token}/getWebhookInfo`),
      ]);
      const meData = (await meRes.json()) as {
        ok?: boolean;
        description?: string;
        result?: { username?: string; first_name?: string };
      };
      const whData = (await whRes.json()) as {
        ok?: boolean;
        result?: { url?: string };
      };
      res.json({
        configured: true,
        ok: Boolean(meData.ok),
        username: meData.result?.username ? `@${meData.result.username}` : undefined,
        firstName: meData.result?.first_name,
        webhookUrl: whData.result?.url || '',
        mode: pollingActive ? 'polling' : whData.result?.url ? 'webhook' : 'idle',
        error: meData.ok ? undefined : meData.description || 'Token bot Telegram tidak valid atau sudah dicabut.',
      });
    } catch (err) {
      res.status(502).json({
        configured: true,
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal menghubungi Telegram Bot API.',
      });
    }
  });

  // Bind a dashboard syncCode to chatId / username so Live Polling routes messages to the right session
  app.post('/api/telegram/bind', (req: Request, res: Response) => {
    const syncCode = String(req.body?.syncCode || 'KASSAKU-DEMO');
    const chatId = String(req.body?.chatId || '');
    const username = String(req.body?.username || '');
    saveBinding(chatId, username, syncCode);
    res.json({ ok: true });
  });

  // Sync latest dashboard transactions & budgets snapshot so bot query commands return accurate numbers
  app.post('/api/telegram/snapshot', (req: Request, res: Response) => {
    const syncCode = String(req.body?.syncCode || 'KASSAKU-DEMO');
    const month = String(req.body?.month || new Date().toISOString().slice(0, 7));
    const transactions = Array.isArray(req.body?.transactions) ? req.body.transactions : [];
    const budgets = Array.isArray(req.body?.budgets) ? req.body.budgets : [];
    saveSnapshot(syncCode, month, transactions, budgets);
    res.json({ ok: true });
  });

  // Register Telegram Bot API webhook (or auto-switch to Live Polling on protected ais-dev preview URLs)
  app.post('/api/telegram/register-webhook', async (req: Request, res: Response) => {
    const token = getTelegramBotToken();
    if (!token) {
      res.status(400).json({
        error: 'TELEGRAM_BOT_TOKEN belum terpasang di Settings > Secrets pada server.',
      });
      return;
    }

    const syncCode =
      String(req.body?.syncCode || 'KASSAKU-DEMO')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 64) || 'KASSAKU-DEMO';

    const requestedUrl = typeof req.body?.webhookUrl === 'string' ? req.body.webhookUrl.trim() : '';
    const appBaseUrl = (process.env.APP_URL || '').replace(/\/+$/, '');
    const targetUrl = requestedUrl.startsWith('https://')
      ? requestedUrl
      : appBaseUrl.startsWith('https://')
        ? `${appBaseUrl}/api/telegram/webhook?syncCode=${encodeURIComponent(syncCode)}`
        : '';

    if (!targetUrl || isProtectedPreviewUrl(targetUrl)) {
      const pollState = await startTelegramPolling(true);
      res.json({
        ok: pollState.started,
        mode: 'polling',
        message:
          'Mode Live Polling aktif! Karena domain pratinjau dev terlindung login Google, server langsung mendengarkan chat Telegram tanpa perlu webhook publik.',
      });
      return;
    }

    stopTelegramPolling();

    const secret = getTelegramWebhookSecret();
    const payload: Record<string, unknown> = { url: targetUrl };
    if (secret) {
      payload.secret_token = secret;
    }

    try {
      const tgRes = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const tgData = (await tgRes.json()) as { ok?: boolean; description?: string };
      if (!tgRes.ok || !tgData.ok) {
        res.status(400).json({
          error: tgData.description || 'Telegram menolak pendaftaran webhook. Pastikan TELEGRAM_BOT_TOKEN valid.',
        });
        return;
      }
      res.json({ ok: true, mode: 'webhook', webhookUrl: targetUrl });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal mendaftarkan webhook ke Telegram.',
      });
    }
  });

  // Telegram Bot Webhook Info check
  app.get('/api/telegram/webhook', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'KasSaku Telegram Bot Webhook',
      instructions: 'Kirim HTTP POST dari Telegram Bot API (setWebhook) ke URL ini.',
    });
  });

  // Real Telegram Bot API Webhook Receiver & In-App Chat Simulator
  app.post('/api/telegram/webhook', async (req: Request, res: Response) => {
    const webhookSecret = getTelegramWebhookSecret();
    if (webhookSecret) {
      const incomingSecret = req.header('X-Telegram-Bot-Api-Secret-Token');
      if (incomingSecret && incomingSecret !== webhookSecret) {
        res.status(403).json({ error: 'Secret token webhook Telegram tidak valid.' });
        return;
      }
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const querySyncCode = typeof req.query.syncCode === 'string' ? req.query.syncCode : undefined;
    const { sender, chatId, message, syncCode, isTelegramBotApi } = extractTelegramPayload(
      body,
      querySyncCode
    );

    const result = await processTelegramMessage({
      sender,
      chatId,
      message,
      syncCode,
      preferAi: Boolean(body.preferAi),
      isTelegramBotApi,
    });
    res.status(result.status).json(result.body);
  });

  // Explicit Gemini AI Parser Endpoint
  app.post('/api/ai/parse-telegram', async (req: Request, res: Response) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) {
      res.status(400).json({ error: 'Pesan tidak boleh kosong.' });
      return;
    }

    try {
      const parsed = await parseExpenseWithGemini(message, new Date().toISOString().slice(0, 10));
      if (!parsed) {
        res.status(422).json({ error: 'Gemini AI tidak menemukan nominal transaksi yang valid.' });
        return;
      }
      res.json({ ok: true, parsed, engine: 'gemini' });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Gagal memproses dengan Gemini AI.';
      res.status(502).json({ error: msg });
    }
  });

  // Explicit Gemini AI Budget Analysis Endpoint
  app.post('/api/ai/budget-insight', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY belum terpasang di Settings > Secrets untuk analisis AI.',
      });
      return;
    }

    const summary = req.body?.summary;
    if (!summary || typeof summary !== 'object') {
      res.status(400).json({ error: 'Data ringkasan anggaran diperlukan.' });
      return;
    }

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Berikan 3 saran penghematan dan pengelolaan anggaran praktis dalam Bahasa Indonesia berdasarkan ringkasan pengeluaran bulan ini:\n${JSON.stringify(summary)}`,
        system_instruction:
          'Kamu adalah perencana keuangan pribadi Indonesia yang lugas dan ramah. Berikan jawaban JSON berisi 3 poin singkat yang langsung bisa dipraktikkan.',
        generation_config: { thinking_level: 'minimal' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              headline: { type: 'string' },
              tips: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['headline', 'tips'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
      res.json({ ok: true, insight: parsed });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Gagal membuat analisis anggaran.';
      res.status(502).json({ error: msg });
    }
  });

  // Fetch pending Telegram events for a syncCode
  app.get('/api/telegram/events', (req: Request, res: Response) => {
    const syncCode = String(req.query.syncCode || 'KASSAKU-DEMO').trim();
    const events = readQueue().filter((e) => e.syncCode === syncCode);
    res.json({ events });
  });

  // Fetch persistent Telegram recording history (never wiped by queue ack)
  app.get('/api/telegram/history', (req: Request, res: Response) => {
    const syncCode = String(req.query.syncCode || 'KASSAKU-DEMO').trim();
    const events = getMergedTelegramHistory(syncCode);
    res.json({ events });
  });

  // Acknowledge synced Telegram events
  app.post('/api/telegram/ack', (req: Request, res: Response) => {
    const ids = Array.isArray(req.body?.ids) ? new Set(req.body.ids.map(String)) : new Set<string>();
    if (ids.size === 0) {
      res.json({ ok: true, removed: 0 });
      return;
    }
    const current = readQueue();
    const next = current.filter((e) => !ids.has(e.id));
    writeQueue(next);
    res.json({ ok: true, removed: current.length - next.length });
  });

  // Real-time SSE stream for instant Telegram-to-PWA sync
  app.get('/api/telegram/stream', (req: Request, res: Response) => {
    const syncCode = String(req.query.syncCode || 'KASSAKU-DEMO').trim();
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let group = sseClients.get(syncCode);
    if (!group) {
      group = new Set();
      sseClients.set(syncCode, group);
    }
    group.add(res);

    res.write(`event: connected\ndata: ${JSON.stringify({ syncCode })}\n\n`);

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      group?.delete(res);
      if (group && group.size === 0) {
        sseClients.delete(syncCode);
      }
    });
  });

  // Mount Vite dev middleware or static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KasSaku server listening on http://0.0.0.0:${PORT}`);
    void registerTelegramCommands();
    void startTelegramPolling(false);
  });
}

startServer();
