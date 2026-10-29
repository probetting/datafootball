import { RefreshCw } from 'lucide-react';
import type { ViewTab } from '../types/match';

interface TopBarProps {
  activeTab: ViewTab;
  onSelectTab: (tab: ViewTab) => void;
  favoritesCount: number;
  archivesCount: number;
  isRefreshing: boolean;
  onRefresh: () => void;
}

export function TopBar({
  activeTab,
  onSelectTab,
  favoritesCount,
  archivesCount,
  isRefreshing,
  onRefresh,
}: TopBarProps) {
  const navItems: Array<{ id: ViewTab; label: string }> = [
    { id: 'today', label: 'Oggi' },
    { id: 'tomorrow', label: 'Domani' },
    { id: 'yesterday', label: 'Ieri' },
    {
      id: 'favorites',
      label: favoritesCount > 0 ? `Preferiti (${favoritesCount})` : 'Preferiti',
    },
    {
      id: 'archive',
      label: archivesCount > 0 ? `Archivio (${archivesCount})` : 'Archivio',
    },
  ];

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between gap-8 px-3 sm:px-5 h-11 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 transition-colors">
      {/* Zone 1: Single text element wordmark */}
      <a
        href="#top"
        onClick={(e) => {
          e.preventDefault();
          onSelectTab('today');
        }}
        className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        QuotaPPG
      </a>

      {/* Zone 2: 5 concise single-line text navigation links */}
      <nav
        aria-label="Viste principali"
        className="flex items-center gap-4 sm:gap-5 overflow-x-auto no-scrollbar text-xs sm:text-[13px] font-medium"
      >
        {navItems.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`h-11 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 ${
                isActive
                  ? 'border-blue-600 dark:border-blue-400 text-slate-900 dark:text-white font-semibold'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: 1 primary action */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-md hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          <RefreshCw
            className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{isRefreshing ? 'Aggiorno...' : 'Aggiorna'}</span>
        </button>
      </div>
    </header>
  );
}
