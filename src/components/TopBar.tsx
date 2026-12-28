import { BarChart3, BookOpen, MessageSquare, MessagesSquare, User, Zap } from 'lucide-react';
import type { ActiveView } from '../types';

interface TopBarProps {
  activeView: ActiveView;
  profileName: string;
  onNavigate: (view: ActiveView) => void;
  onOpenProfile: () => void;
}

const DESKTOP_NAV: Array<{ id: ActiveView; label: string }> = [
  { id: 'coach', label: 'Coach' },
  { id: 'rapid-fire', label: 'Rapid Fire' },
  { id: 'scenarios', label: 'Scenarios' },
  { id: 'vocabulary', label: 'Vocabulary' },
  { id: 'progress', label: 'Progress' },
];

const MOBILE_NAV: Array<{ id: ActiveView; label: string; icon: typeof MessageSquare }> = [
  { id: 'coach', label: 'Coach', icon: MessageSquare },
  { id: 'rapid-fire', label: 'Rapid', icon: Zap },
  { id: 'scenarios', label: 'Scenes', icon: MessagesSquare },
  { id: 'vocabulary', label: 'Words', icon: BookOpen },
  { id: 'progress', label: 'Progress', icon: BarChart3 },
];

export function TopBar({ activeView, profileName, onNavigate, onOpenProfile }: TopBarProps) {
  const isProgressGroup = activeView === 'progress' || activeView === 'level-check';

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-[#E5E7EB] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-12 max-w-[1280px] items-center justify-between gap-8 px-4 sm:px-6 md:h-16 lg:px-10">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => onNavigate('coach')}
            className="font-display text-lg font-bold tracking-tight text-[#0F172A] md:text-xl whitespace-nowrap shrink-0 cursor-pointer"
          >
            Cadence
          </button>

          {/* Zone 2: Clean single-line text nav links (Desktop) */}
          <nav aria-label="Primary" className="hidden md:flex items-center gap-7">
            {DESKTOP_NAV.map((item) => {
              const active =
                item.id === 'progress' ? isProgressGroup : activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active ? 'text-[#0F52BA]' : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute right-0 -bottom-[21px] left-0 h-[2px] bg-[#0F52BA]" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action (Personal Profile & App Install) */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onOpenProfile}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#0F172A] transition-colors hover:border-[#0F52BA] hover:text-[#0F52BA] md:h-9 md:px-4 md:text-sm whitespace-nowrap shrink-0 cursor-pointer"
            >
              <User className="h-3.5 w-3.5" />
              <span className="max-w-[90px] truncate">{profileName}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Bottom Tab Bar (Thumb-friendly 56px height, total sticky 104px < 15% viewport) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed right-0 bottom-0 left-0 z-30 grid h-14 grid-cols-5 border-t border-[#E5E7EB] bg-white/95 backdrop-blur-md md:hidden"
      >
        {MOBILE_NAV.map((item) => {
          const Icon = item.icon;
          const active =
            item.id === 'progress' ? isProgressGroup : activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`flex h-14 flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                active ? 'text-[#0F52BA]' : 'text-[#64748B]'
              }`}
            >
              <Icon className="h-[19px] w-[19px]" strokeWidth={active ? 2.25 : 1.75} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
