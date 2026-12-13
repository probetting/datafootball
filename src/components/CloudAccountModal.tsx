import { useEffect } from 'react';
import type { User } from 'firebase/auth';
import {
  Archive,
  CheckCircle2,
  Cloud,
  Loader2,
  LogOut,
  X,
} from 'lucide-react';
import { isFirebaseUserVerified } from '../lib/firebase';
import type { PreferencesSyncStatus } from '../services/preferencesService';
import { PinAccountSettings, PinLoginForm } from './PinAuthSection';

interface CloudAccountModalProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  prefsSyncStatus: PreferencesSyncStatus;
  archivesCount: number;
  currentDayKey: string;
  currentDayMatchesCount: number;
  isArchivingCurrentDay: boolean;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onArchiveCurrentDay: () => Promise<void>;
  onOpenArchiveTab: () => void;
}

export function CloudAccountModal({
  open,
  onClose,
  user,
  prefsSyncStatus,
  archivesCount,
  currentDayKey,
  currentDayMatchesCount,
  isArchivingCurrentDay,
  onSignIn,
  onSignOut,
  onArchiveCurrentDay,
  onOpenArchiveTab,
}: CloudAccountModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isVerified = isFirebaseUserVerified(user);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-900/55 dark:bg-black/70"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Database Cloud e Sincronizzazione"
        className="relative z-10 w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl p-4 sm:p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2 min-w-0">
            <Cloud className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {user ? 'Account & Database Cloud' : 'Accedi per salvare su Cloud'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {user
                  ? user.email || 'Account collegato'
                  : 'Sincronizza leghe, preferenze, filtri, preferiti e giornate'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi"
            className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!user ? (
          <div className="space-y-3">
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Collega il tuo account per salvare automaticamente campionati scelti, preferiti,
              impostazioni filtri, tema e archiviare ogni giornata con risultati, PPG e quote
              pre-match senza dover riconfigurare nulla ad ogni accesso.
            </p>
            <PinLoginForm onSignInGoogle={onSignIn} onSuccess={onClose} />
          </div>
        ) : (
          <div className="space-y-3 text-xs">
            {/* Sync & Archive Status */}
            <div className="p-2.5 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {prefsSyncStatus === 'syncing' ? (
                  <Loader2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 animate-spin shrink-0" />
                ) : (
                  <CheckCircle2
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isVerified
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-500'
                    }`}
                  />
                )}
                <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200 truncate">
                  {!isVerified
                    ? 'Verifica email richiesta'
                    : prefsSyncStatus === 'syncing'
                      ? 'Sincronizzazione impostazioni...'
                      : prefsSyncStatus === 'error'
                        ? 'Errore di sincronizzazione'
                        : 'Preferenze sincronizzate'}
                </span>
              </div>
              <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                {archivesCount} {archivesCount === 1 ? 'giornata' : 'giornate'}
              </span>
            </div>

            <PinAccountSettings user={user} compact />

            {/* Quick Database Actions */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              {currentDayMatchesCount > 0 && (
                <button
                  type="button"
                  disabled={!isVerified || isArchivingCurrentDay}
                  onClick={() => void onArchiveCurrentDay()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 h-8 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-55 rounded-md transition-colors cursor-pointer"
                >
                  {isArchivingCurrentDay ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Archive className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isArchivingCurrentDay ? 'Salvataggio...' : `Salva ${currentDayKey}`}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onOpenArchiveTab();
                  onClose();
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3 h-8 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Apri Archivio ({archivesCount})</span>
              </button>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  void onSignOut().then(() => onClose());
                }}
                className="inline-flex items-center gap-1.5 px-2.5 h-7 text-[11px] font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Disconnetti</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
