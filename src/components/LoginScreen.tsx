import React from 'react';
import { BarChart3, CheckCircle2, Moon, Send, ShieldCheck, Sun } from 'lucide-react';

interface LoginScreenProps {
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onGoogleLogin: () => Promise<void> | void;
  authLoading: boolean;
  authError: string;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  darkMode,
  onToggleDarkMode,
  onGoogleLogin,
  authLoading,
  authError,
}) => {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-slate-200 bg-white/95 dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <span className="font-display text-lg font-extrabold tracking-tight text-teal-800 dark:text-teal-400">
            KasSaku
          </span>
          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label={darkMode ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 sm:h-10 sm:w-10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <main className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-6xl items-center px-4 py-6 sm:px-6 sm:py-10">
        <div className="grid w-full grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
          {/* Kolom Kiri: Ringkasan Nilai Produk */}
          <section className="order-2 space-y-5 lg:order-1 lg:col-span-7 lg:space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-semibold tracking-wider text-teal-700 uppercase dark:text-teal-400">
                Pencatat Keuangan & Bot Telegram PWA
              </p>
              <h1 className="font-display text-3xl font-extrabold leading-tight tracking-tight text-slate-900 sm:text-4xl dark:text-white">
                Catat dari Telegram, pantau anggaran rapi di dasbor.
              </h1>
              <p className="max-w-xl text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-400">
                Masuk ke akun Google Anda untuk menyimpan transaksi secara aman di cloud dan menyinkronkan seluruh riwayat pencatatan dari Bot Telegram <span className="font-semibold text-slate-800 dark:text-slate-200">@kassakubot</span>.
              </p>
            </div>

            <ul className="space-y-3.5 text-sm text-slate-700 dark:text-slate-300">
              <li className="flex items-start gap-3">
                <Send className="mt-0.5 h-5 w-5 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                <span>
                  <strong className="font-semibold text-slate-900 dark:text-white">Sinkronisasi riwayat Telegram</strong>
                  {' — '}seluruh catatan <code className="font-mono-num text-xs">/keluar</code>, <code className="font-mono-num text-xs">/masuk</code>, dan chat otomatis masuk ke dasbor.
                </span>
              </li>
              <li className="flex items-start gap-3">
                <BarChart3 className="mt-0.5 h-5 w-5 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden="true" />
                <span>
                  <strong className="font-semibold text-slate-900 dark:text-white">Visualisasi & kontrol anggaran</strong>
                  {' — '}pantau pengeluaran harian, proporsi kategori, serta batas anggaran bulanan dalam Rupiah.
                </span>
              </li>
              <li className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <span>
                  <strong className="font-semibold text-slate-900 dark:text-white">Cek saldo langsung di chat</strong>
                  {' — '}gunakan perintah <code className="font-mono-num text-xs">/pengeluaran</code>, <code className="font-mono-num text-xs">/pemasukan</code>, dan <code className="font-mono-num text-xs">/sisa-kas</code>.
                </span>
              </li>
            </ul>
          </section>

          {/* Kolom Kanan: Kartu Masuk */}
          <section className="order-1 lg:order-2 lg:col-span-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-400">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </div>

              <h2 className="mt-4 text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                Masuk ke KasSaku
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                Login diperlukan sebelum membuka dasbor keuangan pribadi Anda agar data dan riwayat Telegram tetap terlindungi.
              </p>

              {authError && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
                >
                  {authError}
                </div>
              )}

              <button
                type="button"
                onClick={() => void onGoogleLogin()}
                disabled={authLoading}
                className="mt-6 inline-flex h-12 w-full items-center justify-center gap-3 rounded-xl bg-teal-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-60"
              >
                <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.8 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.5c-.2 1.3-1 2.4-2.1 3.1v2.6h3.4c2-1.8 3-4.6 3-7.6z"
                  />
                  <path
                    fill="currentColor"
                    d="M12 22c2.7 0 5-.9 6.7-2.4l-3.4-2.6c-.9.6-2 1-3.3 1-2.6 0-4.8-1.7-5.6-4.1H3v2.7C4.7 19.9 8.1 22 12 22z"
                  />
                  <path
                    fill="currentColor"
                    d="M6.4 13.9c-.2-.6-.3-1.2-.3-1.9s.1-1.3.3-1.9V7.4H3C2.4 8.8 2 10.4 2 12s.4 3.2 1 4.6l3.4-2.7z"
                  />
                  <path
                    fill="currentColor"
                    d="M12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9C17 3 14.7 2 12 2 8.1 2 4.7 4.1 3 7.4l3.4 2.7C7.2 7.7 9.4 6 12 6z"
                  />
                </svg>
                {authLoading ? 'Menghubungkan ke Google...' : 'Masuk dengan Google'}
              </button>

              <p className="mt-4 text-center text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Data transaksi Anda disimpan secara terpisah per akun di Firebase Cloud Firestore.
              </p>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};
