import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  ListOrdered,
  LogOut,
  Moon,
  PiggyBank,
  Plus,
  RefreshCw,
  Send,
  Sun,
} from 'lucide-react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase';
import { DEFAULT_MONTH, SEED_BUDGETS, SEED_TRANSACTIONS } from './data/seedData';
import {
  computeBudgetProgress,
  computeCategoryBreakdown,
  computeDailySeries,
  computeMonthlySummary,
  formatIndonesianDate,
  formatMonthLabel,
  formatRupiah,
  type BudgetRecord,
  type ParsedTelegramTransaction,
  type TransactionRecord,
  type TransactionType,
} from './utils/finance';
import { CashflowBarChart, CategoryDonutChart } from './components/Charts';
import { TransactionModal } from './components/TransactionModal';
import { TelegramHub } from './components/TelegramHub';
import { BudgetPanel } from './components/BudgetPanel';
import { TransactionsView } from './components/TransactionsView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { LoginScreen } from './components/LoginScreen';
import {
  mergeTelegramHistoryIntoTransactions,
  type ServerTelegramHistoryEvent,
} from './utils/telegramSync';

type ActiveTab = 'dashboard' | 'transactions' | 'budgets' | 'telegram';

const LS_TX_KEY = 'kassaku_transactions_v2';
const LS_BUDGET_KEY = 'kassaku_budgets_v1';
const LS_TG_KEY = 'kassaku_tg_settings_v2';
const LS_DISMISSED_TG_KEY = 'kassaku_dismissed_tg_v1';
const LS_THEME_KEY = 'kassaku_theme_v1';

function loadLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

interface ServerTelegramEvent {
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

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [selectedMonth, setSelectedMonth] = useState<string>(DEFAULT_MONTH);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem(LS_THEME_KEY) === 'dark';
  });

  // Auth state
  const [authReady, setAuthReady] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const [cloudLoaded, setCloudLoaded] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState('');

  // Data state (Local fallback + Firestore synced when signed in)
  const [localTransactions, setLocalTransactions] = useState<TransactionRecord[]>(() =>
    loadLocalJson<TransactionRecord[]>(LS_TX_KEY, SEED_TRANSACTIONS)
  );
  const [localBudgets, setLocalBudgets] = useState<BudgetRecord[]>(() =>
    loadLocalJson<BudgetRecord[]>(LS_BUDGET_KEY, SEED_BUDGETS)
  );
  const [tgSettings, setTgSettings] = useState<{
    telegramUsername: string;
    telegramChatId: string;
    syncCode: string;
  }>(() =>
    loadLocalJson(LS_TG_KEY, {
      telegramUsername: '@pengguna_tg',
      telegramChatId: '',
      syncCode: 'KASSAKU-DEMO',
    })
  );

  const [cloudTransactions, setCloudTransactions] = useState<TransactionRecord[]>([]);
  const [cloudBudgets, setCloudBudgets] = useState<BudgetRecord[]>([]);

  // Modal & sync UI state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<TransactionRecord | null>(null);
  const [syncBanner, setSyncBanner] = useState('');
  const [syncingHistory, setSyncingHistory] = useState(false);

  const syncedTgIdsRef = useRef<Set<string>>(new Set());
  const dismissedTgIdsRef = useRef<Set<string>>(
    new Set(loadLocalJson<string[]>(LS_DISMISSED_TG_KEY, []))
  );
  const cloudTransactionsRef = useRef<TransactionRecord[]>([]);
  const autoSyncedKeyRef = useRef<string>('');

  // Apply dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem(LS_THEME_KEY, 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem(LS_THEME_KEY, 'light');
    }
  }, [darkMode]);

  // Persist local mode state
  useEffect(() => {
    if (!user) {
      localStorage.setItem(LS_TX_KEY, JSON.stringify(localTransactions));
    }
  }, [localTransactions, user]);

  useEffect(() => {
    if (!user) {
      localStorage.setItem(LS_BUDGET_KEY, JSON.stringify(localBudgets));
    }
  }, [localBudgets, user]);

  useEffect(() => {
    localStorage.setItem(LS_TG_KEY, JSON.stringify(tgSettings));
    void fetch('/api/telegram/bind', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        syncCode: tgSettings.syncCode,
        chatId: tgSettings.telegramChatId,
        username: tgSettings.telegramUsername,
      }),
    }).catch(() => {});
  }, [tgSettings]);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        setProfileReady(false);
        setCloudLoaded(false);
        setCloudTransactions([]);
        setCloudBudgets([]);
        cloudTransactionsRef.current = [];
        syncedTgIdsRef.current.clear();
        autoSyncedKeyRef.current = '';
        return;
      }

      setProfileReady(false);
      setCloudLoaded(false);
      const userRef = doc(db, 'users', nextUser.uid);
      try {
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
          await setDoc(userRef, {
            uid: nextUser.uid,
            displayName: (nextUser.displayName || 'Pengguna KasSaku').slice(0, 100),
            email: (nextUser.email || '').slice(0, 254),
            telegramUsername: tgSettings.telegramUsername,
            telegramChatId: tgSettings.telegramChatId,
            syncCode: tgSettings.syncCode,
            monthlyTarget: 5000000,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const data = snap.data();
          if (data?.syncCode || data?.telegramUsername || data?.telegramChatId) {
            setTgSettings({
              telegramUsername: String(data.telegramUsername || '@pengguna_tg'),
              telegramChatId: String(data.telegramChatId || ''),
              syncCode: String(data.syncCode || 'KASSAKU-DEMO'),
            });
          }
        }
      } catch (err) {
        console.warn('Profil cloud belum dapat disinkronkan:', err);
      } finally {
        setProfileReady(true);
      }
    });
    return unsub;
  }, []);

  // Firestore real-time listeners when signed in
  const uid = user?.uid;
  useEffect(() => {
    if (!authReady || !uid) return;

    const txPath = `users/${uid}/transactions`;
    const txQuery = query(
      collection(db, txPath),
      where('userId', '==', uid),
      orderBy('date', 'desc'),
      limit(200)
    );

    const unsubTx = onSnapshot(
      txQuery,
      (snapshot) => {
        const items: TransactionRecord[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            userId: String(data.userId),
            type: data.type === 'income' ? 'income' : 'expense',
            amount: Number(data.amount) || 0,
            category: String(data.category || 'Lainnya'),
            description: String(data.description || ''),
            merchant: data.merchant ? String(data.merchant) : '',
            source: data.source === 'telegram' ? 'telegram' : 'dashboard',
            rawMessage: data.rawMessage ? String(data.rawMessage) : '',
            date: String(data.date || DEFAULT_MONTH + '-01'),
          };
        });
        cloudTransactionsRef.current = items;
        setCloudTransactions(items);
        setCloudLoaded(true);
      },
      (error) => {
        setCloudLoaded(true);
        handleFirestoreError(error, OperationType.LIST, txPath);
      }
    );

    const bdgPath = `users/${uid}/budgets`;
    const bdgQuery = query(
      collection(db, bdgPath),
      where('userId', '==', uid),
      limit(50)
    );

    const unsubBdg = onSnapshot(
      bdgQuery,
      (snapshot) => {
        const items: BudgetRecord[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            userId: String(data.userId),
            category: String(data.category || 'Lainnya'),
            limitAmount: Number(data.limitAmount) || 0,
            month: String(data.month || DEFAULT_MONTH),
          };
        });
        setCloudBudgets(items);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, bdgPath);
      }
    );

    return () => {
      unsubTx();
      unsubBdg();
    };
  }, [authReady, uid]);

  const transactions = user ? cloudTransactions : localTransactions;
  const budgets = user ? cloudBudgets : localBudgets;

  // Keep server-side Telegram snapshot updated so /pengeluaran, /pemasukan, and /sisa-kas stay accurate
  useEffect(() => {
    if (!user || !profileReady || !cloudLoaded) return;
    const timer = setTimeout(() => {
      void fetch('/api/telegram/snapshot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          syncCode: tgSettings.syncCode || 'KASSAKU-DEMO',
          month: selectedMonth,
          transactions: cloudTransactions,
          budgets: cloudBudgets,
        }),
      }).catch(() => {});
    }, 250);
    return () => clearTimeout(timer);
  }, [user, profileReady, cloudLoaded, cloudTransactions, cloudBudgets, selectedMonth, tgSettings.syncCode]);

  // Ingest incoming Telegram webhook/polling event into active Firestore store
  const ingestTelegramEvent = useCallback(
    async (ev: ServerTelegramEvent) => {
      if (!user || !profileReady) return;
      if (syncedTgIdsRef.current.has(ev.id) || dismissedTgIdsRef.current.has(ev.id)) return;
      syncedTgIdsRef.current.add(ev.id);

      const safeAmount = Math.round(Number(ev.parsed.amount) || 0);
      if (safeAmount <= 0) return;

      const safeId = ev.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
      const newTx: TransactionRecord = {
        id: safeId,
        userId: user.uid,
        type: ev.parsed.type === 'income' ? 'income' : 'expense',
        amount: safeAmount,
        category: String(ev.parsed.category || 'Lainnya').slice(0, 60),
        description: String(ev.parsed.description || ev.rawMessage || 'Transaksi Telegram').slice(0, 200),
        merchant: String(ev.parsed.merchant || '').slice(0, 100),
        source: 'telegram',
        rawMessage: String(ev.rawMessage || '').slice(0, 500),
        date: /^\d{4}-\d{2}-\d{2}$/.test(ev.parsed.date)
          ? ev.parsed.date
          : new Date().toISOString().slice(0, 10),
      };

      const txPath = `users/${user.uid}/transactions`;
      try {
        await setDoc(doc(db, txPath, newTx.id), {
          ...newTx,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        syncedTgIdsRef.current.delete(ev.id);
        handleFirestoreError(error, OperationType.CREATE, `${txPath}/${newTx.id}`);
      }

      setSyncBanner(`Tercatat dari Telegram: ${newTx.description} (${formatRupiah(newTx.amount)})`);
      setTimeout(() => setSyncBanner(''), 4000);

      void fetch('/api/telegram/ack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [ev.id] }),
      }).catch(() => {});
    },
    [user, profileReady]
  );

  // Pull persistent Telegram recording history and upsert any missing records into Firestore
  const syncTelegramHistory = useCallback(
    async (manual = false) => {
      if (!user || !profileReady) return;
      setSyncingHistory(true);
      try {
        const code = encodeURIComponent(tgSettings.syncCode || 'KASSAKU-DEMO');
        const res = await fetch(`/api/telegram/history?syncCode=${code}`);
        if (!res.ok) throw new Error('Gagal mengambil riwayat Telegram dari server.');
        const data = (await res.json()) as { events?: ServerTelegramHistoryEvent[] };
        const events = Array.isArray(data.events) ? data.events : [];

        const { newlyAdded, addedCount } = mergeTelegramHistoryIntoTransactions(
          cloudTransactionsRef.current,
          events,
          dismissedTgIdsRef.current,
          user.uid
        );

        const txPath = `users/${user.uid}/transactions`;
        for (const tx of newlyAdded) {
          await setDoc(doc(db, txPath, tx.id), {
            ...tx,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          syncedTgIdsRef.current.add(tx.id);
        }

        if (addedCount > 0) {
          setSyncBanner(`${addedCount} riwayat pencatatan Telegram berhasil disinkronkan ke dasbor.`);
          setTimeout(() => setSyncBanner(''), 4500);
        } else if (manual) {
          setSyncBanner('Semua riwayat pencatatan Telegram sudah sinkron dengan dasbor.');
          setTimeout(() => setSyncBanner(''), 3500);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal menyinkronkan riwayat Telegram.';
        if (manual) setSyncBanner(msg);
        console.warn('Sinkronisasi riwayat Telegram gagal:', err);
      } finally {
        setSyncingHistory(false);
      }
    },
    [user, profileReady, tgSettings.syncCode]
  );

  // Auto-sync persistent Telegram history once user profile & Firestore snapshot are ready
  useEffect(() => {
    if (!user || !profileReady || !cloudLoaded) return;
    const key = `${user.uid}:${tgSettings.syncCode || 'KASSAKU-DEMO'}`;
    if (autoSyncedKeyRef.current === key) return;
    autoSyncedKeyRef.current = key;
    void syncTelegramHistory(false);
  }, [user, profileReady, cloudLoaded, tgSettings.syncCode, syncTelegramHistory]);

  // Pull pending Telegram webhook events + listen to SSE stream while signed in
  useEffect(() => {
    if (!user || !profileReady) return;
    const code = encodeURIComponent(tgSettings.syncCode || 'KASSAKU-DEMO');

    void fetch(`/api/telegram/events?syncCode=${code}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.events)) {
          for (const ev of data.events as ServerTelegramEvent[]) {
            void ingestTelegramEvent(ev);
          }
        }
      })
      .catch(() => {});

    const sse = new EventSource(`/api/telegram/stream?syncCode=${code}`);
    sse.addEventListener('transaction', (e) => {
      try {
        const ev = JSON.parse((e as MessageEvent).data) as ServerTelegramEvent;
        void ingestTelegramEvent(ev);
      } catch {
        // ignore malformed event
      }
    });

    return () => {
      sse.close();
    };
  }, [user, profileReady, tgSettings.syncCode, ingestTelegramEvent]);

  // CRUD handlers
  const handleSaveTransaction = async (payload: {
    id?: string;
    type: TransactionType;
    amount: number;
    category: string;
    description: string;
    merchant: string;
    date: string;
  }) => {
    const txId = payload.id || `tx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    if (user) {
      const txPath = `users/${user.uid}/transactions`;
      const ref = doc(db, txPath, txId);
      try {
        if (payload.id) {
          await updateDoc(ref, {
            type: payload.type,
            amount: payload.amount,
            category: payload.category,
            description: payload.description,
            merchant: payload.merchant,
            date: payload.date,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            id: txId,
            userId: user.uid,
            type: payload.type,
            amount: payload.amount,
            category: payload.category,
            description: payload.description,
            merchant: payload.merchant,
            source: 'dashboard',
            date: payload.date,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(
          error,
          payload.id ? OperationType.UPDATE : OperationType.CREATE,
          `${txPath}/${txId}`
        );
      }
      return;
    }

    setLocalTransactions((prev) => {
      if (payload.id) {
        return prev.map((t) =>
          t.id === payload.id
            ? {
                ...t,
                type: payload.type,
                amount: payload.amount,
                category: payload.category,
                description: payload.description,
                merchant: payload.merchant,
                date: payload.date,
              }
            : t
        );
      }
      const created: TransactionRecord = {
        id: txId,
        userId: 'local',
        type: payload.type,
        amount: payload.amount,
        category: payload.category,
        description: payload.description,
        merchant: payload.merchant,
        source: 'dashboard',
        date: payload.date,
      };
      return [created, ...prev];
    });
  };

  const handleDeleteTransaction = async (id: string) => {
    if (id.startsWith('tg_')) {
      dismissedTgIdsRef.current.add(id);
      localStorage.setItem(
        LS_DISMISSED_TG_KEY,
        JSON.stringify(Array.from(dismissedTgIdsRef.current).slice(-500))
      );
    }
    if (user) {
      const txPath = `users/${user.uid}/transactions/${id}`;
      try {
        await deleteDoc(doc(db, `users/${user.uid}/transactions`, id));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, txPath);
      }
      return;
    }
    setLocalTransactions((prev) => prev.filter((t) => t.id !== id));
  };

  const handleSaveBudget = async (category: string, limitAmount: number, existingId?: string) => {
    const budgetId = existingId || `bdg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    if (user) {
      const bdgPath = `users/${user.uid}/budgets`;
      const ref = doc(db, bdgPath, budgetId);
      try {
        if (existingId) {
          await updateDoc(ref, {
            category,
            limitAmount,
            month: selectedMonth,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            id: budgetId,
            userId: user.uid,
            category,
            limitAmount,
            month: selectedMonth,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(
          error,
          existingId ? OperationType.UPDATE : OperationType.CREATE,
          `${bdgPath}/${budgetId}`
        );
      }
      return;
    }

    setLocalBudgets((prev) => {
      if (existingId) {
        return prev.map((b) => (b.id === existingId ? { ...b, category, limitAmount } : b));
      }
      return [
        ...prev,
        {
          id: budgetId,
          userId: 'local',
          category,
          limitAmount,
          month: selectedMonth,
        },
      ];
    });
  };

  const handleDeleteBudget = async (id: string) => {
    if (user) {
      const bdgPath = `users/${user.uid}/budgets/${id}`;
      try {
        await deleteDoc(doc(db, `users/${user.uid}/budgets`, id));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, bdgPath);
      }
      return;
    }
    setLocalBudgets((prev) => prev.filter((b) => b.id !== id));
  };

  const handleUpdateTelegramSettings = async (
    telegramUsername: string,
    telegramChatId: string,
    syncCode: string
  ) => {
    const cleanCode = syncCode.replace(/[^a-zA-Z0-9_-]/g, '') || 'KASSAKU-DEMO';
    const cleanUsername = telegramUsername.replace(/[^@a-zA-Z0-9_]/g, '').slice(0, 64);
    const cleanChatId = telegramChatId.replace(/[^-0-9]/g, '').slice(0, 32);
    setTgSettings({
      telegramUsername: cleanUsername,
      telegramChatId: cleanChatId,
      syncCode: cleanCode,
    });

    if (user) {
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          telegramUsername: cleanUsername,
          telegramChatId: cleanChatId,
          syncCode: cleanCode,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
      }
    }
  };

  const handleSendTelegramMessage = async (message: string, preferAi: boolean) => {
    const res = await fetch('/api/telegram/webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sender: tgSettings.telegramUsername || '@pengguna_tg',
        chatId: tgSettings.telegramChatId || '',
        message,
        syncCode: tgSettings.syncCode || 'KASSAKU-DEMO',
        preferAi,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Gagal mencatat pesan Telegram.');
    }

    if (data.command) {
      return {
        replyText: String(data.replyText || ''),
        engine: 'telegram-bot',
      };
    }

    const ev = data.event as ServerTelegramEvent;
    await ingestTelegramEvent(ev);

    return {
      replyText: ev.replyText,
      parsed: ev.parsed,
      engine: ev.parserEngine,
    };
  };

  const handleGoogleLogin = async () => {
    setAuthError('');
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk dengan Google.';
      if (msg.includes('popup-closed-by-user')) {
        setAuthError('Jendela login Google ditutup sebelum selesai.');
      } else if (msg.includes('unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'kassakubot.vercel.app';
        setAuthError(
          `Domain ${host} belum diizinkan di Firebase Authentication. Tambahkan ${host} di Firebase Console > Authentication > Settings > Authorized domains.`
        );
      } else {
        setAuthError(msg);
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const handleSeedCloudData = async () => {
    if (!user) return;
    for (const tx of SEED_TRANSACTIONS) {
      const id = `${tx.id}_${Date.now().toString(36).slice(-4)}`;
      await setDoc(doc(db, `users/${user.uid}/transactions`, id), {
        ...tx,
        id,
        userId: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const b of SEED_BUDGETS) {
      const id = `${b.id}_${Date.now().toString(36).slice(-4)}`;
      await setDoc(doc(db, `users/${user.uid}/budgets`, id), {
        ...b,
        id,
        userId: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  };

  // Derived analytics
  const summary = useMemo(
    () => computeMonthlySummary(transactions, budgets, selectedMonth),
    [transactions, budgets, selectedMonth]
  );

  const budgetProgress = useMemo(
    () => computeBudgetProgress(transactions, budgets, selectedMonth),
    [transactions, budgets, selectedMonth]
  );

  const categoryBreakdown = useMemo(
    () => computeCategoryBreakdown(transactions, selectedMonth),
    [transactions, selectedMonth]
  );

  const dailySeries = useMemo(
    () => computeDailySeries(transactions, selectedMonth, 12),
    [transactions, selectedMonth]
  );

  const recentTransactions = useMemo(
    () =>
      transactions
        .filter((t) => t.date.startsWith(selectedMonth))
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 6),
    [transactions, selectedMonth]
  );

  const availableMonths = useMemo(() => {
    const set = new Set<string>([DEFAULT_MONTH, '2026-11', '2027-01']);
    for (const t of transactions) set.add(t.date.slice(0, 7));
    return Array.from(set).sort().reverse();
  }, [transactions]);

  const navItems: Array<{ id: ActiveTab; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: 'Ringkasan', icon: <BarChart3 className="h-4 w-4" aria-hidden="true" /> },
    { id: 'transactions', label: 'Transaksi', icon: <ListOrdered className="h-4 w-4" aria-hidden="true" /> },
    { id: 'budgets', label: 'Anggaran', icon: <PiggyBank className="h-4 w-4" aria-hidden="true" /> },
    { id: 'telegram', label: 'Telegram', icon: <Send className="h-4 w-4" aria-hidden="true" /> },
  ];

  // Auth loading state while Firebase resolves current session
  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-600 dark:bg-slate-950 dark:text-slate-300">
        <div className="text-center">
          <p className="font-display text-xl font-extrabold text-teal-800 dark:text-teal-400">
            KasSaku
          </p>
          <p className="mt-2 text-xs">Memeriksa sesi login Anda...</p>
        </div>
      </div>
    );
  }

  // Mandatory Login Gate before accessing main dashboard
  if (!user) {
    return (
      <>
        <LoginScreen
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((prev) => !prev)}
          onGoogleLogin={handleGoogleLogin}
          authLoading={authLoading}
          authError={authError}
        />
        <OfflineIndicator />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-20 text-slate-900 md:pb-10 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Bar Contract: Exactly 3 Zones */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 md:h-16">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="font-display text-lg font-extrabold tracking-tight text-teal-800 whitespace-nowrap shrink-0 dark:text-teal-400"
          >
            KasSaku
          </button>

          {/* Zone 2: 4 Single-line Navigation Links */}
          <nav aria-label="Navigasi utama" className="hidden items-center gap-6 md:flex">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`border-b-2 py-5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'border-teal-700 text-teal-800 dark:border-teal-400 dark:text-teal-300'
                      : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary CTA */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => {
                setEditingTx(null);
                setModalOpen(true);
              }}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap shrink-0 sm:text-sm"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Catat Transaksi
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
        {/* Workspace Toolbar */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
              {activeTab === 'dashboard' && 'Ringkasan Keuangan'}
              {activeTab === 'transactions' && 'Daftar Transaksi'}
              {activeTab === 'budgets' && 'Perencanaan Anggaran'}
              {activeTab === 'telegram' && 'Pencatatan Otomatis Telegram'}
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              <span>{formatMonthLabel(selectedMonth)}</span>
              <span aria-hidden="true"> · </span>
              <span>{user ? `Tersinkron ke Cloud (${user.email})` : 'Penyimpanan Lokal Perangkat'}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label htmlFor="month-selector" className="sr-only">
              Pilih Bulan
            </label>
            <select
              id="month-selector"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 sm:h-9 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {availableMonths.map((m) => (
                <option key={m} value={m}>
                  {formatMonthLabel(m)}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void syncTelegramHistory(true)}
              disabled={syncingHistory || !profileReady}
              className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-teal-700 transition-colors hover:bg-teal-50 disabled:opacity-50 whitespace-nowrap shrink-0 sm:h-9 dark:border-slate-700 dark:bg-slate-900 dark:text-teal-400 dark:hover:bg-slate-800"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncingHistory ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              {syncingHistory ? 'Menyinkronkan...' : 'Sinkron Telegram'}
            </button>

            <PWAInstallButton />

            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              aria-label={darkMode ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 sm:h-9 sm:w-9 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 sm:h-9 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Keluar
            </button>
          </div>
        </div>

        {authError && (
          <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
            {authError}
          </div>
        )}

        {syncBanner && (
          <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
            {syncBanner}
          </div>
        )}

        {user && cloudTransactions.length === 0 && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Akun Cloud Anda Masih Kosong
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Catat transaksi baru lewat dasbor/Telegram atau muat contoh data awal untuk melihat visualisasi.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSeedCloudData}
              className="h-10 rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
            >
              Muat Contoh Data Awal
            </button>
          </div>
        )}

        {/* Active View */}
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            {/* 4-column KPI Strip */}
            <section aria-label="Ringkasan metrik bulan ini" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Total Pengeluaran
                </p>
                <p className="font-mono-num mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                  {formatRupiah(summary.totalExpense)}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  {summary.budgetUtilizationPct}% dari total anggaran
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Sisa Anggaran
                </p>
                <p
                  className={`font-mono-num mt-2 text-2xl font-bold ${
                    summary.remainingBudget < 0
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-teal-700 dark:text-teal-400'
                  }`}
                >
                  {formatRupiah(summary.remainingBudget)}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  Batas total {formatRupiah(summary.totalBudget)}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Pemasukan Bulan Ini
                </p>
                <p className="font-mono-num mt-2 text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                  {formatRupiah(summary.totalIncome)}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  Selisih kas {formatRupiah(summary.netCashflow)}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Tercatat via Telegram
                </p>
                <p className="font-mono-num mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                  {summary.telegramCount} transaksi
                </p>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <span>{summary.dashboardCount} dari dasbor</span>
                  <span aria-hidden="true"> · </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('telegram')}
                    className="font-semibold text-teal-700 hover:underline dark:text-teal-400"
                  >
                    Buka Chat Telegram
                  </button>
                </p>
              </div>
            </section>

            {/* Charts Row */}
            <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
                <div className="mb-4 flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Tren Arus Kas Harian
                  </h2>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {formatMonthLabel(selectedMonth)}
                  </span>
                </div>
                <CashflowBarChart data={dailySeries} />
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
                <div className="mb-4 flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Proporsi Kategori
                  </h2>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Klik kategori untuk sorot
                  </span>
                </div>
                <CategoryDonutChart
                  items={categoryBreakdown}
                  totalExpense={summary.totalExpense}
                />
              </div>
            </section>

            {/* Budget Summary + Recent Transactions */}
            <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
                <div className="mb-4 flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Pemantauan Anggaran
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('budgets')}
                    className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
                  >
                    Kelola Semua
                  </button>
                </div>

                {budgetProgress.length === 0 ? (
                  <p className="py-6 text-sm text-slate-500 dark:text-slate-400">
                    Belum ada target anggaran pada bulan ini.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {budgetProgress.slice(0, 5).map((item) => {
                      const barColor =
                        item.status === 'exceeded'
                          ? 'bg-rose-600'
                          : item.status === 'warning'
                            ? 'bg-amber-600'
                            : 'bg-teal-700 dark:bg-teal-500';
                      return (
                        <div key={item.id}>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {item.category}
                            </span>
                            <span className="font-mono-num text-slate-600 dark:text-slate-400">
                              {formatRupiah(item.spentAmount)} / {formatRupiah(item.limitAmount)}
                            </span>
                          </div>
                          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            <div
                              className={`h-full rounded-full ${barColor}`}
                              style={{ width: `${Math.min(100, item.percentUsed)}%` }}
                            />
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                            <span>{item.statusLabel}</span>
                            <span className="font-mono-num">{item.percentUsed}%</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
                <div className="mb-4 flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Transaksi Terbaru
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('transactions')}
                    className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
                  >
                    Lihat Semua
                  </button>
                </div>

                {recentTransactions.length === 0 ? (
                  <p className="py-6 text-sm text-slate-500 dark:text-slate-400">
                    Belum ada transaksi pada bulan ini.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                    {recentTransactions.map((tx) => (
                      <li
                        key={tx.id}
                        className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                            {tx.description}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                            <span>{tx.category}</span>
                            <span aria-hidden="true"> · </span>
                            <span
                              className={
                                tx.source === 'telegram'
                                  ? 'font-semibold text-sky-700 dark:text-sky-400'
                                  : ''
                              }
                            >
                              {tx.source === 'telegram' ? 'Telegram' : 'Dasbor'}
                            </span>
                            <span aria-hidden="true"> · </span>
                            <span className="font-mono-num">{formatIndonesianDate(tx.date)}</span>
                          </p>
                        </div>
                        <div
                          className={`font-mono-num shrink-0 text-sm font-bold ${
                            tx.type === 'income'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {tx.type === 'income' ? '+' : '-'}
                          {formatRupiah(tx.amount)}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </div>
        )}

        {activeTab === 'transactions' && (
          <TransactionsView
            transactions={transactions}
            month={selectedMonth}
            onEdit={(tx) => {
              setEditingTx(tx);
              setModalOpen(true);
            }}
            onDelete={handleDeleteTransaction}
            onOpenNew={() => {
              setEditingTx(null);
              setModalOpen(true);
            }}
          />
        )}

        {activeTab === 'budgets' && (
          <BudgetPanel
            month={selectedMonth}
            summary={summary}
            budgetProgress={budgetProgress}
            onSaveBudget={handleSaveBudget}
            onDeleteBudget={handleDeleteBudget}
          />
        )}

        {activeTab === 'telegram' && (
          <TelegramHub
            syncCode={tgSettings.syncCode}
            telegramUsername={tgSettings.telegramUsername}
            telegramChatId={tgSettings.telegramChatId}
            onUpdateTelegramSettings={handleUpdateTelegramSettings}
            onSendTelegramMessage={handleSendTelegramMessage}
            onSyncHistory={() => void syncTelegramHistory(true)}
            syncingHistory={syncingHistory}
          />
        )}
      </main>

      {/* Mobile Bottom Tab Bar (Thumb Zone) */}
      <nav
        aria-label="Navigasi seluler"
        className="fixed right-0 bottom-0 left-0 z-40 grid h-16 grid-cols-4 border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden dark:border-slate-800 dark:bg-slate-900/95"
      >
        {navItems.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors ${
                isActive
                  ? 'text-teal-700 dark:text-teal-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <TransactionModal
        isOpen={modalOpen}
        initialData={editingTx}
        onClose={() => {
          setModalOpen(false);
          setEditingTx(null);
        }}
        onSave={handleSaveTransaction}
      />

      <OfflineIndicator />
    </div>
  );
}
