import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Send, Webhook } from 'lucide-react';
import { formatRupiah, type ParsedTelegramTransaction } from '../utils/finance';

export interface TelegramChatEntry {
  id: string;
  direction: 'user' | 'bot';
  text: string;
  timestamp: string;
  parsed?: ParsedTelegramTransaction;
  engine?: string;
}

interface TelegramHubProps {
  syncCode: string;
  telegramUsername: string;
  telegramChatId: string;
  onUpdateTelegramSettings: (
    username: string,
    chatId: string,
    syncCode: string
  ) => Promise<void> | void;
  onSendTelegramMessage: (message: string, preferAi: boolean) => Promise<{
    replyText: string;
    parsed?: ParsedTelegramTransaction;
    engine: string;
  }>;
  onSyncHistory?: () => void;
  syncingHistory?: boolean;
}

const QUICK_EXAMPLES = [
  '/pengeluaran',
  '/pemasukan',
  '/sisa-kas',
  '/keluar kopi kenangan 28rb',
  '/masuk gaji freelance 2.5jt',
  '/bantuan',
];

const COMMAND_GUIDE = [
  { cmd: '/pengeluaran', desc: 'Total & rincian pengeluaran bulan ini' },
  { cmd: '/pemasukan', desc: 'Total & daftar pemasukan bulan ini' },
  { cmd: '/sisa-kas', desc: 'Sisa uang (kas) & sisa anggaran (atau /sisa_kas)' },
  { cmd: '/keluar <ket> <nominal>', desc: 'Catat pengeluaran baru' },
  { cmd: '/masuk <ket> <nominal>', desc: 'Catat pemasukan baru' },
  { cmd: '/catat <pesan>', desc: 'Catat transaksi otomatis' },
];

export const TelegramHub: React.FC<TelegramHubProps> = ({
  syncCode,
  telegramUsername,
  telegramChatId,
  onUpdateTelegramSettings,
  onSendTelegramMessage,
  onSyncHistory,
  syncingHistory = false,
}) => {
  const [messageInput, setMessageInput] = useState('');
  const [preferAi, setPreferAi] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [usernameInput, setUsernameInput] = useState(telegramUsername);
  const [chatIdInput, setChatIdInput] = useState(telegramChatId);
  const [codeInput, setCodeInput] = useState(syncCode);
  const [savedNotice, setSavedNotice] = useState('');
  const [registeringWebhook, setRegisteringWebhook] = useState(false);
  const [webhookNotice, setWebhookNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [botUsername, setBotUsername] = useState<string>('');

  useEffect(() => {
    void fetch('/api/telegram/bot-info')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { ok?: boolean; username?: string } | null) => {
        if (data?.ok && data.username) {
          setBotUsername(data.username);
        }
      })
      .catch(() => {});
  }, []);

  const [messages, setMessages] = useState<TelegramChatEntry[]>([
    {
      id: 'welcome_bot',
      direction: 'bot',
      text: 'Halo! Gunakan perintah /pengeluaran, /pemasukan, atau /sisa-kas untuk melihat laporan bulanan, atau catat transaksi dengan /keluar kopi 28rb dan /masuk freelance 2.5jt.',
      timestamp: 'Siap menerima pesan',
    },
  ]);

  const chatListRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = chatListRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length]);

  const activeCode = (codeInput || syncCode || 'KASSAKU-DEMO').trim();
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://kassakubot.vercel.app';
  const webhookUrl = `${origin}/api/telegram/webhook?syncCode=${encodeURIComponent(activeCode)}`;

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard might be restricted in non-HTTPS contexts
    }
  };

  const handleSubmitChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = messageInput.trim();
    if (!text || sending) return;

    setError('');
    setSending(true);
    const nowLabel = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    const userMsg: TelegramChatEntry = {
      id: `u_${Date.now()}`,
      direction: 'user',
      text,
      timestamp: nowLabel,
    };
    setMessages((prev) => [...prev, userMsg]);
    setMessageInput('');

    try {
      const result = await onSendTelegramMessage(text, preferAi);
      const botMsg: TelegramChatEntry = {
        id: `b_${Date.now()}`,
        direction: 'bot',
        text: result.replyText,
        timestamp: nowLabel,
        parsed: result.parsed,
        engine: result.engine,
      };
      setMessages((prev) => [...prev, botMsg]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memproses pesan Telegram.';
      setError(msg);
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          direction: 'bot',
          text: msg,
          timestamp: nowLabel,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedNotice('');
    await onUpdateTelegramSettings(
      usernameInput.trim(),
      chatIdInput.trim(),
      codeInput.trim() || 'KASSAKU-DEMO'
    );
    setSavedNotice('Pengaturan akun Telegram & kode sinkronisasi disimpan.');
    setTimeout(() => setSavedNotice(''), 2500);
  };

  const handleRegisterWebhook = async () => {
    if (registeringWebhook) return;
    setRegisteringWebhook(true);
    setWebhookNotice(null);
    try {
      const res = await fetch('/api/telegram/register-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          syncCode: activeCode,
          webhookUrl,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        mode?: string;
        message?: string;
        webhookUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setWebhookNotice({
          ok: false,
          text: data.error || 'Gagal mengaktifkan koneksi Telegram.',
        });
      } else {
        setWebhookNotice({
          ok: true,
          text:
            data.message ||
            (data.webhookUrl
              ? `Webhook aktif di ${data.webhookUrl}`
              : 'Koneksi Bot Telegram aktif.'),
        });
      }
    } catch (err) {
      setWebhookNotice({
        ok: false,
        text: err instanceof Error ? err.message : 'Gagal menghubungi server.',
      });
    } finally {
      setRegisteringWebhook(false);
    }
  };

  const samplePayload = JSON.stringify(
    {
      update_id: 10000123,
      message: {
        message_id: 42,
        from: {
          username: (usernameInput || '@pengguna_tg').replace(/^@/, ''),
          first_name: 'Pengguna',
        },
        chat: {
          id: Number(chatIdInput) || 123456789,
          type: 'private',
        },
        text: 'Beli makan malam 45rb',
      },
    },
    null,
    2
  );

  const curlSetWebhook = `curl -X POST "https://api.telegram.org/bot<TOKEN_BOT_ANDA>/setWebhook" -H "Content-Type: application/json" -d '{"url":"${webhookUrl}"}'`;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Kolom Kiri: Simulasi Chat Bot Telegram Langsung */}
      <section className="flex flex-col rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-600 text-white">
              <Send className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Asisten Catat Telegram
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pesan bot Telegram masuk ke webhook & langsung tersinkron ke dasbor
              </p>
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={preferAi}
              onChange={(e) => setPreferAi(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
            />
            Gunakan AI Gemini (bila aktif)
          </label>
        </div>

        <div
          ref={chatListRef}
          className="flex-1 space-y-3 overflow-y-auto bg-slate-50 p-5 dark:bg-slate-950/60"
          style={{ minHeight: '300px', maxHeight: '420px' }}
        >
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.direction === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  m.direction === 'user'
                    ? 'bg-sky-700 text-white'
                    : 'border border-slate-200 bg-white text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100'
                }`}
              >
                <p className="whitespace-pre-line">{m.text}</p>
                {m.parsed && (
                  <div className="mt-2 border-t border-slate-200/70 pt-2 text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                    <span className="font-mono-num font-semibold text-teal-700 dark:text-teal-400">
                      {formatRupiah(m.parsed.amount)}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>{m.parsed.category}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{m.engine === 'gemini' ? 'Gemini AI' : 'Parser Indonesia'}</span>
                  </div>
                )}
                <div
                  className={`mt-1 text-[11px] ${
                    m.direction === 'user' ? 'text-sky-100' : 'text-slate-400'
                  }`}
                >
                  {m.timestamp}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          <div className="mb-2.5 flex flex-wrap gap-1.5">
            {QUICK_EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => setMessageInput(example)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {example}
              </button>
            ))}
          </div>

          {error && (
            <p role="alert" className="mb-2 text-xs font-medium text-rose-600 dark:text-rose-400">
              {error}
            </p>
          )}

          <form onSubmit={handleSubmitChat} className="flex items-center gap-2">
            <label htmlFor="tg-chat-input" className="sr-only">
              Ketik pesan pengeluaran Telegram
            </label>
            <input
              id="tg-chat-input"
              type="text"
              placeholder="Ketik perintah, misal: /pengeluaran, /sisa-kas, /keluar kopi 28rb"
              value={messageInput}
              onChange={(e) => setMessageInput(e.target.value)}
              className="h-11 flex-1 rounded-xl border border-slate-200 bg-white px-4 text-sm text-slate-900 outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <button
              type="submit"
              disabled={sending || !messageInput.trim()}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-teal-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              {sending ? 'Mengirim...' : 'Kirim Telegram'}
            </button>
          </form>
        </div>
      </section>

      {/* Kolom Kanan: Konfigurasi Webhook Telegram Bot API */}
      <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <Webhook className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Koneksi Bot Telegram {botUsername ? `(${botUsername})` : ''}
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {botUsername
                ? `Bot ${botUsername} terhubung otomatis via Live Polling di pratinjau ini. Langsung kirim pesan transaksi Anda di Telegram, atau ketik /sync ${activeCode} jika memakai kode sesi khusus.`
                : 'Buat bot di @BotFather, pasang token bot di variabel server TELEGRAM_BOT_TOKEN, lalu aktifkan koneksi di bawah.'}
            </p>
          </div>
        </div>

        <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Perintah Bot Telegram (Input & Output)
            </h3>
            {onSyncHistory && (
              <button
                type="button"
                onClick={onSyncHistory}
                disabled={syncingHistory}
                className="text-xs font-semibold text-teal-700 hover:underline disabled:opacity-50 dark:text-teal-400"
              >
                {syncingHistory ? 'Menyinkronkan...' : 'Sinkronkan Riwayat'}
              </button>
            )}
          </div>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/70 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/60">
            {COMMAND_GUIDE.map((item) => (
              <li
                key={item.cmd}
                className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2 text-xs"
              >
                <code className="font-mono-num font-semibold text-teal-700 dark:text-teal-400">
                  {item.cmd}
                </code>
                <span className="text-slate-500 dark:text-slate-400">{item.desc}</span>
              </li>
            ))}
          </ul>
        </div>

        <form
          onSubmit={handleSaveConfig}
          className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="tg-username-input"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                Username Telegram
              </label>
              <input
                id="tg-username-input"
                type="text"
                placeholder="@pengguna_tg"
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                className="font-mono-num mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <div>
              <label
                htmlFor="tg-chatid-input"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                Chat ID Telegram
              </label>
              <input
                id="tg-chatid-input"
                type="text"
                placeholder="123456789"
                value={chatIdInput}
                onChange={(e) => setChatIdInput(e.target.value)}
                className="font-mono-num mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="tg-sync-code"
              className="block text-xs font-semibold text-slate-600 dark:text-slate-300"
            >
              Kode Sinkronisasi Sesi
            </label>
            <input
              id="tg-sync-code"
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              className="font-mono-num mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="submit"
              className="h-10 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              Simpan Pengaturan
            </button>
            {savedNotice && (
              <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                {savedNotice}
              </span>
            )}
          </div>
        </form>

        <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                URL Webhook Telegram (POST & GET)
              </span>
              <button
                type="button"
                onClick={() => handleCopy('url', webhookUrl)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800 dark:text-teal-400"
              >
                {copiedKey === 'url' ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedKey === 'url' ? 'Tersalin' : 'Salin URL'}
              </button>
            </div>
            <div className="font-mono-num mt-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
              {webhookUrl}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleRegisterWebhook}
                disabled={registeringWebhook}
                className="h-9 rounded-lg bg-teal-700 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-50"
              >
                {registeringWebhook ? 'Menghubungkan...' : 'Aktifkan / Sinkronkan Bot Telegram'}
              </button>
              {webhookNotice && (
                <span
                  className={`text-xs font-medium ${
                    webhookNotice.ok
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {webhookNotice.text}
                </span>
              )}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Perintah setWebhook (@BotFather)
              </span>
              <button
                type="button"
                onClick={() => handleCopy('curl', curlSetWebhook)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800 dark:text-teal-400"
              >
                {copiedKey === 'curl' ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedKey === 'curl' ? 'Tersalin' : 'Salin cURL'}
              </button>
            </div>
            <pre className="font-mono-num mt-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
              {curlSetWebhook}
            </pre>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Contoh Payload Telegram Bot API (Update)
              </span>
              <button
                type="button"
                onClick={() => handleCopy('json', samplePayload)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800 dark:text-teal-400"
              >
                {copiedKey === 'json' ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedKey === 'json' ? 'Tersalin' : 'Salin JSON'}
              </button>
            </div>
            <pre className="font-mono-num mt-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
              {samplePayload}
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
};
