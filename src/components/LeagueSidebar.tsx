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
          ? 'bg-blue-600 border-blue-600 text-white'
          : indeterminate
            ? 'bg-blue-50 border-blue-400 text-blue-600'
            : 'bg-white border-slate-300 text-transparent group-hover:border-slate-400'
      }`}
      aria-hidden="true"
    >
      {checked ? (
        <Check className="w-2.5 h-2.5 stroke-[3]" />
      ) : indeterminate ? (
        <span className="w-1.5 h-0.5 bg-blue-600 rounded-xs" />
      ) : null}
    </span>
  );

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 select-none">
      {/* Mobile Header */}
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-slate-200 lg:hidden">
        <span className="font-display text-xs font-bold text-slate-900">
          Campionati
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Chiudi filtro campionati"
          className="p-1 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Compact Top Controls */}
      <div className="p-2.5 border-b border-slate-200 space-y-2">
        <div className="flex items-center justify-between gap-1.5">
          <div>
            <h2 className="font-display text-[11px] font-bold text-slate-900">
              Campionati
            </h2>
            <p className="text-[10px] text-slate-500 font-mono tabular-nums">
              {activeTodayCount} oggi · {selectedLeagueKeys.size} salvati
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOnlyCheckedLeaguesChange(!onlyCheckedLeagues)}
            className={`px-2 py-0.5 text-[10px] font-semibold rounded border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              onlyCheckedLeagues
                ? 'bg-blue-50 border-blue-200 text-blue-700'
                : 'bg-slate-100 border-slate-200 text-slate-600 hover:text-slate-900'
            }`}
          >
            {onlyCheckedLeagues ? 'Filtro ON' : 'Tutti'}
          </button>
        </div>

        {/* Search inside leagues */}
        <div className="relative">
          <Search
            className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={leagueSearch}
            onChange={(e) => setLeagueSearch(e.target.value)}
            placeholder="Cerca campionato..."
            aria-label="Cerca campionato"
            className="w-full h-7 pl-7 pr-6 text-[11px] text-slate-900 placeholder:text-slate-400 bg-slate-50 border border-slate-200 rounded focus:bg-white focus:border-blue-600 focus:outline-none"
          />
          {leagueSearch && (
            <button
              type="button"
              onClick={() => setLeagueSearch('')}
              aria-label="Pulisci ricerca campionato"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* All vs Checked View Switch */}
        <div className="grid grid-cols-2 gap-0.5 p-0.5 bg-slate-100 rounded">
          <button
            type="button"
            onClick={() => setSidebarTab('all')}
            className={`py-0.5 text-[10px] font-medium rounded-xs transition-colors cursor-pointer ${
              sidebarTab === 'all'
                ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Tutti ({totalLeaguesToday})
          </button>
          <button
            type="button"
            onClick={() => setSidebarTab('checked')}
            className={`py-0.5 text-[10px] font-medium rounded-xs transition-colors cursor-pointer ${
              sidebarTab === 'checked'
                ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Spuntati ({activeTodayCount})
          </button>
        </div>

        {/* Preset Quick Actions */}
        <div className="flex items-center justify-between text-[10px] text-slate-500">
          <button
            type="button"
            onClick={onApplyPresetTop}
            className="font-medium text-blue-600 hover:text-blue-800 cursor-pointer"
          >
            Preset Top
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={onSelectAllToday}
            className="hover:text-slate-900 cursor-pointer"
          >
            Tutti oggi
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={onClearAllLeagues}
            className="hover:text-rose-700 cursor-pointer"
          >
            Svuota
          </button>
        </div>
      </div>

      {/* Scrollable Compact Checkbox List */}
      <div className="flex-1 overflow-y-auto py-2 px-2 space-y-3">
        {pinnedLeagues.length > 0 && sidebarTab === 'all' && !leagueSearch && (
          <div>
            <h3 className="px-1.5 mb-1 text-[10px] font-semibold text-slate-400">
              Principali Oggi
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
                        checked ? 'bg-blue-50/60 hover:bg-blue-50' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {renderCheckboxBox(checked)}
                        <span
                          className={`text-[11px] truncate ${
                            checked
                              ? 'font-semibold text-slate-900'
                              : 'font-medium text-slate-700'
                          }`}
                          title={`${lg.country} · ${lg.leagueName}`}
                        >
                          <span className="text-slate-400 font-normal">{lg.country} · </span>
                          {lg.leagueName}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0">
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
          <h3 className="px-1.5 mb-1 text-[10px] font-semibold text-slate-400">
            {sidebarTab === 'checked'
              ? 'Spuntati in Programma'
              : `Nazioni (${countries.length})`}
          </h3>

          {countries.length === 0 ? (
            <div className="px-2 py-4 text-center space-y-1.5">
              <p className="text-[11px] text-slate-400">
                {sidebarTab === 'checked'
                  ? 'Nessun campionato spuntato oggi.'
                  : 'Nessun risultato.'}
              </p>
              {sidebarTab === 'checked' && (
                <button
                  type="button"
                  onClick={() => setSidebarTab('all')}
                  className="text-[11px] font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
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
                    <div className="flex items-center gap-0.5 rounded hover:bg-slate-50 pr-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedCountry(isExpanded ? null : c.country)
                        }
                        aria-label={`Espandi ${c.country}`}
                        className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
                      >
                        <ChevronRight
                          className={`w-3 h-3 transition-transform duration-150 ${
                            isExpanded ? 'rotate-90 text-slate-700' : ''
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
                                ? 'font-semibold text-slate-900'
                                : 'text-slate-700'
                            }`}
                          >
                            {c.country}
                          </span>
                        </div>
                        <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0">
                          {c.count}
                        </span>
                      </button>
                    </div>

                    {isExpanded && (
                      <ul className="ml-5 mt-0.5 mb-1 border-l border-slate-200 pl-1.5 space-y-0.5">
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
                                    ? 'bg-blue-50/70 text-slate-900 font-semibold'
                                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                                }`}
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {renderCheckboxBox(checked)}
                                  <span className="text-[11px] truncate">
                                    {lg.leagueName}
                                  </span>
                                </div>
                                <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0">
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
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-58 shrink-0 min-h-[calc(100vh-2.75rem)]">
        <div className="sticky top-11 h-[calc(100vh-2.75rem)]">{sidebarContent}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 w-72 max-w-[86vw] h-full bg-white shadow-xl">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
}
