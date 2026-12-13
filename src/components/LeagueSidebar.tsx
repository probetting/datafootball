import { useMemo, useState } from 'react';
import { Check, ChevronRight, Search, X } from 'lucide-react';
import type { MatchItem } from '../types/match';
import { normalizeSearchText } from '../utils/analytics';

export interface LeagueCheckboxOption {
  leagueKey: string;
  country: string;
  countryRaw: string;
  leagueName: string;
  count: number;
  isPinned: boolean;
  priority: number;
}

interface LeagueSidebarProps {
  allDayMatches: MatchItem[];
  selectedLeagueKeys: Set<string>;
  onToggleLeagueKey: (leagueKey: string) => void;
  onToggleMultipleLeagueKeys: (keys: string[], checked: boolean) => void;
  onApplyPresetTop: () => void;
  onSelectAllToday: () => void;
  onClearAllLeagues: () => void;
  onlyCheckedLeagues: boolean;
  onOnlyCheckedLeaguesChange: (val: boolean) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  isCloudSynced?: boolean;
}

export function LeagueSidebar({
  allDayMatches,
  selectedLeagueKeys,
  onToggleLeagueKey,
  onToggleMultipleLeagueKeys,
  onApplyPresetTop,
  onSelectAllToday,
  onClearAllLeagues,
  onlyCheckedLeagues,
  onOnlyCheckedLeaguesChange,
  mobileOpen,
  onCloseMobile,
  isCloudSynced = false,
}: LeagueSidebarProps) {
  const [leagueSearch, setLeagueSearch] = useState('');
  const [sidebarTab, setSidebarTab] = useState<'all' | 'checked'>('all');
  const [expandedCountry, setExpandedCountry] = useState<string | null>(null);

  const { pinnedLeagues, countries, activeTodayCount, totalLeaguesToday } = useMemo(() => {
    const map = new Map<string, LeagueCheckboxOption>();

    for (const m of allDayMatches) {
      const existing = map.get(m.leagueKey);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(m.leagueKey, {
          leagueKey: m.leagueKey,
          country: m.country,
          countryRaw: m.countryRaw,
          leagueName: m.leagueName,
          count: 1,
          isPinned: m.isPinnedLeague,
          priority: m.leaguePriority,
        });
      }
    }

    const allLeagues = Array.from(map.values());
    const activeToday = allLeagues.filter((l) => selectedLeagueKeys.has(l.leagueKey)).length;

    const q = normalizeSearchText(leagueSearch);
    const filteredLeagues = allLeagues.filter((l) => {
      if (sidebarTab === 'checked' && !selectedLeagueKeys.has(l.leagueKey)) {
        return false;
      }
      if (!q) return true;
      const hay = normalizeSearchText(`${l.country} ${l.countryRaw} ${l.leagueName}`);
      return hay.includes(q);
    });

    const pinned = filteredLeagues
      .filter((l) => l.isPinned || l.priority === 1)
      .sort((a, b) =>
        a.priority !== b.priority
          ? a.priority - b.priority
          : a.country.localeCompare(b.country, 'it') ||
            a.leagueName.localeCompare(b.leagueName, 'it')
      );

    const countryMap = new Map<
      string,
      {
        country: string;
        count: number;
        priority: number;
        leagues: LeagueCheckboxOption[];
      }
    >();

    for (const lg of filteredLeagues) {
      const entry = countryMap.get(lg.country);
      if (entry) {
        entry.count += lg.count;
        entry.priority = Math.min(entry.priority, lg.priority);
        entry.leagues.push(lg);
      } else {
        countryMap.set(lg.country, {
          country: lg.country,
          count: lg.count,
          priority: lg.priority,
          leagues: [lg],
        });
      }
    }

    const sortedCountries = Array.from(countryMap.values()).sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      return a.country.localeCompare(b.country, 'it');
    });

    for (const c of sortedCountries) {
      c.leagues.sort((a, b) =>
        a.priority !== b.priority
          ? a.priority - b.priority
          : a.leagueName.localeCompare(b.leagueName, 'it')
      );
    }

    return {
      pinnedLeagues: pinned,
      countries: sortedCountries,
      activeTodayCount: activeToday,
      totalLeaguesToday: allLeagues.length,
    };
  }, [allDayMatches, selectedLeagueKeys, leagueSearch, sidebarTab]);

  const renderCheckboxBox = (checked: boolean, indeterminate = false) => (
    <span
      className={`w-3.5 h-3.5 rounded-xs flex items-center justify-center border transition-colors shrink-0 ${
        checked
          ? 'bg-blue-600 dark:bg-blue-500 border-blue-600 dark:border-blue-500 text-white'
          : indeterminate
            ? 'bg-blue-50 dark:bg-blue-950 border-blue-400 dark:border-blue-500 text-blue-600 dark:text-blue-400'
            : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-transparent group-hover:border-slate-400 dark:group-hover:border-slate-500'
      }`}
      aria-hidden="true"
    >
      {checked ? (
        <Check className="w-2.5 h-2.5 stroke-[3]" />
      ) : indeterminate ? (
        <span className="w-1.5 h-0.5 bg-blue-600 dark:bg-blue-400 rounded-xs" />
      ) : null}
    </span>
  );

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 select-none transition-colors">
      {/* Mobile Header */}
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 lg:hidden">
        <span className="font-display text-xs font-bold text-slate-900 dark:text-slate-100">
          Campionati
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Chiudi filtro campionati"
          className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Compact Top Controls */}
      <div className="p-2.5 border-b border-slate-200 dark:border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-1.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="font-display text-[11px] font-bold text-slate-900 dark:text-slate-100">
                Campionati
              </h2>
              <span
                title={
                  isCloudSynced
                    ? 'Selezione memorizzata automaticamente in locale e su Cloud'
                    : 'Selezione memorizzata automaticamente in questo browser'
                }
                className={`text-[9px] font-semibold px-1 py-0.2 rounded-xs ${
                  isCloudSynced
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                }`}
              >
                {isCloudSynced ? 'Cloud' : 'Locale'}
              </span>
            </div>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {activeTodayCount} nel giorno · {selectedLeagueKeys.size} salvati
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOnlyCheckedLeaguesChange(!onlyCheckedLeagues)}
            className={`px-2 py-0.5 text-[10px] font-semibold rounded border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              onlyCheckedLeagues
                ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300'
                : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {onlyCheckedLeagues ? 'Filtro ON' : 'Tutti'}
          </button>
        </div>

        {/* Search inside leagues */}
        <div className="relative">
          <Search
            className="w-3 h-3 text-slate-400 dark:text-slate-500 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={leagueSearch}
            onChange={(e) => setLeagueSearch(e.target.value)}
            placeholder="Cerca campionato..."
            aria-label="Cerca campionato"
            className="w-full h-7 pl-7 pr-6 text-[11px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 dark:focus:border-blue-500 focus:outline-none"
          />
          {leagueSearch && (
            <button
              type="button"
              onClick={() => setLeagueSearch('')}
              aria-label="Pulisci ricerca campionato"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* All vs Checked View Switch */}
        <div className="grid grid-cols-2 gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded">
          <button
            type="button"
            onClick={() => setSidebarTab('all')}
            className={`py-0.5 text-[10px] font-medium rounded-xs transition-colors cursor-pointer ${
              sidebarTab === 'all'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Tutti ({totalLeaguesToday})
          </button>
          <button
            type="button"
            onClick={() => setSidebarTab('checked')}
            className={`py-0.5 text-[10px] font-medium rounded-xs transition-colors cursor-pointer ${
              sidebarTab === 'checked'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Spuntati ({activeTodayCount})
          </button>
        </div>

        {/* Preset Quick Actions */}
        <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
          <button
            type="button"
            onClick={onApplyPresetTop}
            className="font-medium text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 cursor-pointer"
          >
            Preset Top
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={onSelectAllToday}
            className="hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
          >
            Tutti del giorno
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={onClearAllLeagues}
            className="hover:text-rose-700 dark:hover:text-rose-400 cursor-pointer"
          >
            Svuota
          </button>
        </div>
      </div>

      {/* Scrollable Compact Checkbox List */}
      <div className="flex-1 overflow-y-auto py-2 px-2 space-y-3">
        {pinnedLeagues.length > 0 && sidebarTab === 'all' && !leagueSearch && (
          <div>
            <h3 className="px-1.5 mb-1 text-[10px] font-semibold text-slate-400 dark:text-slate-500">
              Principali del Giorno
            </h3>
            <ul className="space-y-0.5">
              {pinnedLeagues.map((lg) => {
                const checked = selectedLeagueKeys.has(lg.leagueKey);
                return (
                  <li key={lg.leagueKey}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      onClick={() => onToggleLeagueKey(lg.leagueKey)}
                      className={`group w-full flex items-center justify-between gap-2 px-1.5 py-1 text-left rounded transition-colors cursor-pointer ${
                        checked
                          ? 'bg-blue-50/60 dark:bg-blue-950/40 hover:bg-blue-50 dark:hover:bg-blue-950/60'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {renderCheckboxBox(checked)}
                        <span
                          className={`text-[11px] truncate ${
                            checked
                              ? 'font-semibold text-slate-900 dark:text-slate-100'
                              : 'font-medium text-slate-700 dark:text-slate-300'
                          }`}
                          title={`${lg.country} · ${lg.leagueName}`}
                        >
                          <span className="text-slate-400 dark:text-slate-500 font-normal">
                            {lg.country} ·{' '}
                          </span>
                          {lg.leagueName}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums text-[10px] text-slate-400 dark:text-slate-500 shrink-0">
                        {lg.count}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div>
          <h3 className="px-1.5 mb-1 text-[10px] font-semibold text-slate-400 dark:text-slate-500">
            {sidebarTab === 'checked'
              ? 'Spuntati in Programma'
              : `Nazioni (${countries.length})`}
          </h3>

          {countries.length === 0 ? (
            <div className="px-2 py-4 text-center space-y-1.5">
              <p className="text-[11px] text-slate-400 dark:text-slate-500">
                {sidebarTab === 'checked'
                  ? 'Nessun campionato spuntato in questa giornata.'
                  : 'Nessun risultato.'}
              </p>
              {sidebarTab === 'checked' && (
                <button
                  type="button"
                  onClick={() => setSidebarTab('all')}
                  className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 cursor-pointer"
                >
                  Mostra tutti
                </button>
              )}
            </div>
          ) : (
            <ul className="space-y-0.5">
              {countries.map((c) => {
                const keysInCountry = c.leagues.map((l) => l.leagueKey);
                const checkedInCountry = keysInCountry.filter((k) =>
                  selectedLeagueKeys.has(k)
                ).length;
                const allCountryChecked =
                  keysInCountry.length > 0 && checkedInCountry === keysInCountry.length;
                const someCountryChecked =
                  checkedInCountry > 0 && checkedInCountry < keysInCountry.length;

                const isExpanded =
                  sidebarTab === 'checked' ||
                  Boolean(leagueSearch.trim()) ||
                  expandedCountry === c.country ||
                  someCountryChecked;

                return (
                  <li key={c.country}>
                    <div className="flex items-center gap-0.5 rounded hover:bg-slate-50 dark:hover:bg-slate-800/60 pr-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedCountry(isExpanded ? null : c.country)
                        }
                        aria-label={`Espandi ${c.country}`}
                        className="p-1 text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
                      >
                        <ChevronRight
                          className={`w-3 h-3 transition-transform duration-150 ${
                            isExpanded ? 'rotate-90 text-slate-700 dark:text-slate-200' : ''
                          }`}
                        />
                      </button>

                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={allCountryChecked}
                        onClick={() =>
                          onToggleMultipleLeagueKeys(keysInCountry, !allCountryChecked)
                        }
                        className="group flex-1 flex items-center justify-between gap-1.5 py-1 text-left min-w-0 cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          {renderCheckboxBox(allCountryChecked, someCountryChecked)}
                          <span
                            className={`text-[11px] truncate ${
                              checkedInCountry > 0
                                ? 'font-semibold text-slate-900 dark:text-slate-100'
                                : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {c.country}
                          </span>
                        </div>
                        <span className="font-mono tabular-nums text-[10px] text-slate-400 dark:text-slate-500 shrink-0">
                          {c.count}
                        </span>
                      </button>
                    </div>

                    {isExpanded && (
                      <ul className="ml-5 mt-0.5 mb-1 border-l border-slate-200 dark:border-slate-800 pl-1.5 space-y-0.5">
                        {c.leagues.map((lg) => {
                          const checked = selectedLeagueKeys.has(lg.leagueKey);
                          return (
                            <li key={lg.leagueKey}>
                              <button
                                type="button"
                                role="checkbox"
                                aria-checked={checked}
                                onClick={() => onToggleLeagueKey(lg.leagueKey)}
                                className={`group w-full flex items-center justify-between gap-1.5 px-1.5 py-0.5 text-left rounded transition-colors cursor-pointer ${
                                  checked
                                    ? 'bg-blue-50/70 dark:bg-blue-950/45 text-slate-900 dark:text-slate-100 font-semibold'
                                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-200'
                                }`}
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {renderCheckboxBox(checked)}
                                  <span className="text-[11px] truncate">
                                    {lg.leagueName}
                                  </span>
                                </div>
                                <span className="font-mono tabular-nums text-[10px] text-slate-400 dark:text-slate-500 shrink-0">
                                  {lg.count}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
      <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 lg:hidden">
        <button
          type="button"
          onClick={onCloseMobile}
          className="w-full h-9 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors cursor-pointer"
        >
          Conferma Campionati ({activeTodayCount})
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-58 shrink-0 min-h-[calc(100vh-var(--topbar-h,49px))]">
        <div className="sticky top-[var(--topbar-h,49px)] h-[calc(100vh-var(--topbar-h,49px))]">
          {sidebarContent}
        </div>
      </aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Filtro campionati"
        >
          <div
            className="fixed inset-0 bg-slate-900/55 dark:bg-black/70"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-[400px] h-[min(84dvh,640px)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden [&>div]:border-r-0">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
}
