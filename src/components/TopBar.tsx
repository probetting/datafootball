import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  Loader2,
  Moon,
  RefreshCw,
  Sun,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { isFirebaseUserVerified } from '../lib/firebase';
import type { PreferencesSyncStatus } from '../services/preferencesService';
import type { ViewTab } from '../types/match';
import { PWAInstallButton } from './PWAInstallButton';
import {
  MAX_DAY_OFFSET,
  MIN_DAY_OFFSET,
  buildCalendarMonthGrid,
  formatHeaderDateBadge,
  formatMonthYearItalian,
  getTodayDateKeyRome,
  parseIsoDateParts,
  shiftIsoDateKey,
} from '../utils/dateUtils';

interface TopBarProps {
  activeTab: ViewTab;
  onSelectTab: (tab: ViewTab) => void;
  selectedDateKey: string;
  todayDateKey: string;
  onSelectDateKey: (dateKey: string) => void;
  favoritesCount: number;
  archivesCount: number;
  isLoading: boolean;
  isRefreshing: boolean;
  onRefresh: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  user: User | null;
  prefsSyncStatus: PreferencesSyncStatus;
  onOpenAccountModal: () => void;
  archivedDateKeys?: Set<string>;
}

const WEEKDAY_LABELS = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];

export function TopBar({
  activeTab,
  onSelectTab,
  selectedDateKey,
  todayDateKey,
  onSelectDateKey,
  favoritesCount,
  archivesCount,
  isLoading,
  isRefreshing,
  onRefresh,
  isDark,
  onToggleTheme,
  user,
  prefsSyncStatus,
  onOpenAccountModal,
  archivedDateKeys,
}: TopBarProps) {
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [viewYearMonth, setViewYearMonth] = useState<{ year: number; month: number }>(() => {
    const parsed = parseIsoDateParts(selectedDateKey);
    return parsed
      ? { year: parsed.year, month: parsed.month }
      : { year: 2026, month: 10 };
  });

  const headerRef = useRef<HTMLElement>(null);
  const pickerContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const syncHeight = () => {
      const h = el.getBoundingClientRect().height;
      if (h > 0) {
        document.documentElement.style.setProperty('--topbar-h', `${h}px`);
      }
    };
    syncHeight();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncHeight) : null;
    ro?.observe(el);
    window.addEventListener('resize', syncHeight);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncHeight);
    };
  }, []);

  const badge = useMemo(
    () => formatHeaderDateBadge(selectedDateKey, todayDateKey),
    [selectedDateKey, todayDateKey]
  );

  const canGoPrev = badge.dayOffset > MIN_DAY_OFFSET;
  const canGoNext = badge.dayOffset < MAX_DAY_OFFSET;
  const isToday = selectedDateKey === todayDateKey;

  useEffect(() => {
    const parsed = parseIsoDateParts(selectedDateKey);
    if (parsed) {
      setViewYearMonth({ year: parsed.year, month: parsed.month });
    }
  }, [selectedDateKey]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && calendarOpen) {
        setCalendarOpen(false);
        return;
      }
      if (
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        if (e.key === 'ArrowLeft' && canGoPrev) {
          e.preventDefault();
          onSelectDateKey(shiftIsoDateKey(selectedDateKey, -1));
        } else if (e.key === 'ArrowRight' && canGoNext) {
          e.preventDefault();
          onSelectDateKey(shiftIsoDateKey(selectedDateKey, 1));
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [calendarOpen, canGoPrev, canGoNext, onSelectDateKey, selectedDateKey]);

  useEffect(() => {
    if (!calendarOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        pickerContainerRef.current &&
        !pickerContainerRef.current.contains(e.target as Node)
      ) {
        setCalendarOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [calendarOpen]);

  const calendarCells = useMemo(
    () =>
      buildCalendarMonthGrid({
        year: viewYearMonth.year,
        month: viewYearMonth.month,
        selectedDateKey,
        todayKey: todayDateKey,
      }),
    [viewYearMonth.year, viewYearMonth.month, selectedDateKey, todayDateKey]
  );

  const handleShiftMonth = (deltaMonths: number) => {
    setViewYearMonth((prev) => {
      const dt = new Date(Date.UTC(prev.year, prev.month - 1 + deltaMonths, 15, 12, 0, 0));
      return {
        year: dt.getUTCFullYear(),
        month: dt.getUTCMonth() + 1,
      };
    });
  };

  const handlePickDate = (dateKey: string) => {
    onSelectDateKey(dateKey);
    setCalendarOpen(false);
  };

  const navItems: Array<{ id: 'matches' | 'favorites'; label: string }> = [
    { id: 'matches', label: 'Partite' },
    {
      id: 'favorites',
      label: favoritesCount > 0 ? `Preferiti (${favoritesCount})` : 'Preferiti',
    },
  ];
  const isVerifiedUser = isFirebaseUserVerified(user);

  const threeDaysAgoKey = shiftIsoDateKey(todayDateKey, -3);
  const twoDaysAgoKey = shiftIsoDateKey(todayDateKey, -2);
  const yesterdayKey = shiftIsoDateKey(todayDateKey, -1);
  const tomorrowKey = shiftIsoDateKey(todayDateKey, 1);

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-30 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 transition-colors"
    >
      <div className="max-w-[1640px] mx-auto px-2.5 sm:px-5 py-1 md:py-0 md:h-12 flex flex-col md:flex-row md:items-center md:justify-between gap-y-1 md:gap-x-4">
        {/* Mobile Row 1 / Desktop Zone 1: Brand + Main View Tabs */}
        <div className="flex items-center justify-between md:justify-start gap-2.5 sm:gap-5 min-w-0">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              onSelectTab('matches');
            }}
            className="font-display text-[15px] sm:text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            QuotaPPG
          </a>

          <nav
            aria-label="Viste principali"
            className="flex items-center gap-3 sm:gap-5 overflow-x-auto no-scrollbar text-xs sm:text-[13px] font-medium"
          >
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`h-8 md:h-12 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 ${
                    isActive
                      ? 'border-blue-600 dark:border-blue-400 text-slate-900 dark:text-white font-semibold'
                      : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => onSelectTab('archive')}
              aria-label={archivesCount > 0 ? `Archivio (${archivesCount})` : 'Archivio'}
              title={
                archivesCount > 0
                  ? `Archivio Cloud (${archivesCount} giornate)`
                  : 'Archivio Cloud'
              }
              className={`inline-flex items-center justify-center px-1 h-8 md:h-12 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 ${
                activeTab === 'archive'
                  ? 'border-blue-600 dark:border-blue-400 text-blue-600 dark:text-blue-400 font-semibold'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
            </button>
          </nav>
        </div>

        {/* Mobile Row 2 (Date + Cloud/Theme/Refresh on the same line) / Desktop splits into Zone 2 + Zone 3 */}
        <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800/80 md:contents">
          {/* Zone 2: Day Stepper (< | Date Picker | >) + Quick Today Reset */}
          <div
            ref={pickerContainerRef}
            className="relative flex items-center gap-1 sm:gap-1.5 min-w-0"
          >
            <div className="inline-flex items-center bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md shadow-2xs">
              <button
                type="button"
                disabled={!canGoPrev}
                onClick={() => onSelectDateKey(shiftIsoDateKey(selectedDateKey, -1))}
                aria-label="Giorno precedente"
                title="Giorno precedente (Alt + ←)"
                className="inline-flex items-center justify-center w-7 h-7 sm:w-8 sm:h-8 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 disabled:pointer-events-none rounded-l-md transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                <ChevronLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>

              <button
                type="button"
                aria-expanded={calendarOpen}
                aria-haspopup="dialog"
                onClick={() => setCalendarOpen((prev) => !prev)}
                title="Scegli data dal calendario"
                className="inline-flex items-center justify-center gap-1 sm:gap-1.5 px-1.5 sm:px-3 h-7 sm:h-8 border-x border-slate-200 dark:border-slate-700 text-[11px] sm:text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                {isLoading ? (
                  <Loader2
                    className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 animate-spin shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <Calendar
                    className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0"
                    aria-hidden="true"
                  />
                )}
                {badge.prefix && (
                  <span className="hidden min-[430px]:inline-flex items-center gap-1">
                    <span className="font-semibold text-blue-700 dark:text-blue-400">
                      {badge.prefix}
                    </span>
                    <span
                      className="text-slate-300 dark:text-slate-600"
                      aria-hidden="true"
                    >
                      ·
                    </span>
                  </span>
                )}
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {badge.shortDate}
                </span>
                <ChevronDown
                  className={`w-3 h-3 sm:w-3.5 sm:h-3.5 text-slate-400 dark:text-slate-500 transition-transform duration-150 ${
                    calendarOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              <button
                type="button"
                disabled={!canGoNext}
                onClick={() => onSelectDateKey(shiftIsoDateKey(selectedDateKey, 1))}
                aria-label="Giorno successivo"
                title="Giorno successivo (Alt + →)"
                className="inline-flex items-center justify-center w-7 h-7 sm:w-8 sm:h-8 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 disabled:pointer-events-none rounded-r-md transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>
            </div>

            {!isToday && (
              <button
                type="button"
                onClick={() => onSelectDateKey(getTodayDateKeyRome())}
                title="Torna alle partite di oggi"
                className="inline-flex items-center px-1.5 sm:px-2.5 h-7 sm:h-8 text-[11px] sm:text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                Oggi
              </button>
            )}

            {/* Calendar Picker Modal (Mobile Centered) / Popover (Desktop) */}
            {calendarOpen && (
              <>
                <div
                  className="fixed inset-0 z-40 bg-slate-900/55 dark:bg-black/70 md:hidden"
                  onClick={() => setCalendarOpen(false)}
                  aria-hidden="true"
                />

                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label="Seleziona data palinsesto"
                  className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[calc(100vw-2rem)] max-w-[330px] md:absolute md:top-full md:left-1/2 md:-translate-x-1/2 md:translate-y-0 md:mt-1.5 md:w-[310px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl md:rounded-lg shadow-2xl md:shadow-xl p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                    <span className="font-display text-xs font-bold text-slate-900 dark:text-slate-100">
                      Calendario Partite
                    </span>
                    <button
                      type="button"
                      onClick={() => setCalendarOpen(false)}
                      aria-label="Chiudi calendario"
                      className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 rounded cursor-pointer"
                    >
                      <X className="w-4 h-4 md:w-3.5 md:h-3.5" />
                    </button>
                  </div>

                  {/* Quick Day Shortcuts */}
                  <div className="grid grid-cols-5 gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
                    {[
                      { key: threeDaysAgoKey, label: '-3g', title: '3 giorni fa' },
                      { key: twoDaysAgoKey, label: '-2g', title: '2 giorni fa' },
                      { key: yesterdayKey, label: 'Ieri', title: 'Ieri' },
                      { key: todayDateKey, label: 'Oggi', title: 'Oggi' },
                      { key: tomorrowKey, label: 'Domani', title: 'Domani' },
                    ].map((shortcut) => {
                      const active = selectedDateKey === shortcut.key;
                      return (
                        <button
                          key={shortcut.label}
                          type="button"
                          title={shortcut.title}
                          onClick={() => handlePickDate(shortcut.key)}
                          className={`py-1.5 md:py-1 text-xs rounded transition-colors cursor-pointer ${
                            active
                              ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 font-semibold shadow-2xs'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {shortcut.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Month Switcher */}
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => handleShiftMonth(-1)}
                      aria-label="Mese precedente"
                      className="inline-flex items-center justify-center w-7 h-7 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {formatMonthYearItalian(viewYearMonth.year, viewYearMonth.month)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleShiftMonth(1)}
                      aria-label="Mese successivo"
                      className="inline-flex items-center justify-center w-7 h-7 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Weekday Headers */}
                  <div className="grid grid-cols-7 gap-0.5 text-center text-[10px] font-semibold text-slate-400 dark:text-slate-500">
                    {WEEKDAY_LABELS.map((wd) => (
                      <span key={wd} className="py-0.5">
                        {wd}
                      </span>
                    ))}
                  </div>

                  {/* Calendar Days Grid */}
                  <div className="grid grid-cols-7 gap-0.5 font-mono tabular-nums text-xs">
                    {calendarCells.map((cell) => {
                      let cellStyle = '';
                      if (cell.isDisabled) {
                        cellStyle =
                          'opacity-30 pointer-events-none text-slate-400 dark:text-slate-600';
                      } else if (cell.isSelected) {
                        cellStyle =
                          'bg-blue-600 text-white font-bold shadow-2xs';
                      } else if (cell.isToday) {
                        cellStyle =
                          'border border-blue-500 text-blue-700 dark:text-blue-400 font-bold hover:bg-blue-50 dark:hover:bg-blue-950/60';
                      } else if (cell.inCurrentMonth) {
                        cellStyle = cell.isFullFeedRange
                          ? 'text-slate-900 dark:text-slate-100 font-medium hover:bg-slate-100 dark:hover:bg-slate-800'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800';
                      } else {
                        cellStyle =
                          'text-slate-400 dark:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800';
                      }

                      const isArchivedDay = archivedDateKeys?.has(cell.dateKey) ?? false;

                      return (
                        <button
                          key={cell.dateKey}
                          type="button"
                          disabled={cell.isDisabled}
                          onClick={() => handlePickDate(cell.dateKey)}
                          title={
                            isArchivedDay
                              ? `${cell.dateKey} · Salvata in Archivio Cloud`
                              : cell.dateKey
                          }
                          className={`relative h-8 rounded flex items-center justify-center transition-colors cursor-pointer ${cellStyle}`}
                        >
                          <span>{cell.dayNumber}</span>
                          {isArchivedDay && (
                            <span
                              aria-hidden="true"
                              className={`absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full ${
                                cell.isSelected
                                  ? 'bg-white'
                                  : 'bg-emerald-500 dark:bg-emerald-400'
                              }`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[10px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
                    <span>Feed completo ±7 gg · ±60 gg</span>
                    <span className="font-mono tabular-nums">{selectedDateKey}</span>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Zone 3: Cloud Sync + Install App + Theme Switch + Primary Refresh Action */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenAccountModal}
              aria-label={
                user
                  ? 'Account Cloud e sincronizzazione preferenze'
                  : 'Accedi per salvare preferenze e giornate su Cloud'
              }
              title={
                user
                  ? isVerifiedUser
                    ? `Cloud attivo (${user.email ?? 'Account'})`
                    : 'Verifica email richiesta per il Cloud'
                  : 'Accedi per salvare preferenze, leghe e giornate su Cloud'
              }
              className={`inline-flex items-center justify-center gap-1.5 w-7 h-7 sm:w-8 xl:w-auto xl:px-2.5 sm:h-8 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 ${
                user && isVerifiedUser
                  ? 'bg-emerald-50/80 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/50'
                  : user
                    ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-100'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {prefsSyncStatus === 'syncing' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
              ) : (
                <Cloud
                  className={`w-3.5 h-3.5 shrink-0 ${
                    user && isVerifiedUser
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : user
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-500 dark:text-slate-400'
                  }`}
                  aria-hidden="true"
                />
              )}
              <span className="hidden xl:inline">
                {user ? (isVerifiedUser ? 'Sync' : 'Verifica') : 'Accedi'}
              </span>
            </button>
            <PWAInstallButton />
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Passa alla modalità chiara' : 'Passa alla modalità scura'}
              title={isDark ? 'Passa a tema chiaro' : 'Passa a tema scuro'}
              className="inline-flex items-center justify-center gap-1.5 w-7 h-7 sm:w-8 lg:w-auto lg:px-2.5 sm:h-8 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              {isDark ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                  <span className="hidden lg:inline">Chiaro</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-slate-600 shrink-0" aria-hidden="true" />
                  <span className="hidden lg:inline">Scuro</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              title="Aggiorna risultati e quote (PPG e classifiche dei match conclusi restano bloccati fino a mezzanotte)"
              className="inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 h-7 sm:h-8 text-[11px] sm:text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-md hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span className="hidden min-[350px]:inline">
                {isRefreshing ? 'Aggiorno...' : 'Aggiorna'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
