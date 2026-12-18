import React from 'react';
import { Camera, FolderClock, Home, LayoutGrid } from 'lucide-react';
import type { AppView } from '../types/pdf';

interface BottomNavProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  onTriggerCameraScan: () => void;
  pageCount: number;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  activeView,
  onNavigate,
  onTriggerCameraScan,
  pageCount,
}) => {
  return (
    <nav
      aria-label="Mobile Navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 pb-safe bg-white/95 dark:bg-[#131822]/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800/80"
    >
      <div className="grid grid-cols-4 h-14 items-center">
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 transition-colors ${
            activeView === 'home'
              ? 'text-red-600 dark:text-red-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Home className="h-5 w-5" strokeWidth={activeView === 'home' ? 2.25 : 1.75} />
          <span className="text-[11px] font-medium tracking-tight whitespace-nowrap">Start</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('organizer')}
          className={`relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 transition-colors ${
            activeView === 'organizer'
              ? 'text-red-600 dark:text-red-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <div className="relative">
            <LayoutGrid className="h-5 w-5" strokeWidth={activeView === 'organizer' ? 2.25 : 1.75} />
            {pageCount > 0 && (
              <span className="absolute -top-1.5 -right-2.5 text-[10px] font-bold font-mono tabular-nums text-red-600 dark:text-red-400">
                {pageCount}
              </span>
            )}
          </div>
          <span className="text-[11px] font-medium tracking-tight whitespace-nowrap">Seiten</span>
        </button>

        <button
          type="button"
          onClick={onTriggerCameraScan}
          className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-slate-600 hover:text-red-600 dark:text-slate-300 dark:hover:text-red-400 transition-colors"
        >
          <Camera className="h-5 w-5" strokeWidth={1.9} />
          <span className="text-[11px] font-medium tracking-tight whitespace-nowrap">Scan</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('drafts')}
          className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 transition-colors ${
            activeView === 'drafts'
              ? 'text-red-600 dark:text-red-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <FolderClock className="h-5 w-5" strokeWidth={activeView === 'drafts' ? 2.25 : 1.75} />
          <span className="text-[11px] font-medium tracking-tight whitespace-nowrap">Entwürfe</span>
        </button>
      </div>
    </nav>
  );
};
