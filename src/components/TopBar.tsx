import React from 'react';
import { Moon, Sun, WifiOff } from 'lucide-react';
import type { AppView } from '../types/pdf';
import type { ThemeMode } from '../utils/storage';

interface TopBarProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  pageCount: number;
  theme: ThemeMode;
  onToggleTheme: () => void;
  isOnline: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  onNavigate,
  pageCount,
  theme,
  onToggleTheme,
  isOnline,
}) => {
  return (
    <header className="sticky top-0 z-30 pt-safe overflow-visible bg-[#F8F9FB]/90 dark:bg-[#0B0E14]/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80">
      <div className="mx-auto flex min-h-[52px] max-w-7xl items-center justify-between gap-4 sm:gap-8 px-4 sm:px-6 overflow-visible">
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 rounded-lg py-1"
        >
          PDF Pro Studio
        </button>

        <nav className="hidden md:flex items-center gap-6" aria-label="Hauptnavigation">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className={`min-h-[44px] px-1 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
              activeView === 'home'
                ? 'border-red-600 text-slate-900 dark:border-red-500 dark:text-white'
                : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            Start
          </button>
          <button
            type="button"
            onClick={() => onNavigate('organizer')}
            className={`min-h-[44px] px-1 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
              activeView === 'organizer'
                ? 'border-red-600 text-slate-900 dark:border-red-500 dark:text-white'
                : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            Organisator{pageCount > 0 ? ` (${pageCount})` : ''}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('drafts')}
            className={`min-h-[44px] px-1 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
              activeView === 'drafts'
                ? 'border-red-600 text-slate-900 dark:border-red-500 dark:text-white'
                : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            Entwürfe &amp; Unterschriften
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {!isOnline && (
            <span
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 mr-1"
              title="Offline-Modus aktiv"
            >
              <WifiOff className="h-3.5 w-3.5" />
              <span>Offline</span>
            </span>
          )}
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Zum Hellmodus wechseln' : 'Zum Dunkelmodus wechseln'}
            title={theme === 'dark' ? 'Hellmodus aktivieren' : 'Dunkelmodus aktivieren'}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-800 dark:bg-[#131822] dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>
        </div>
      </div>
    </header>
  );
};
