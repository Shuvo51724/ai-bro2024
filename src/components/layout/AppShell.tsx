import { ReactNode, useEffect } from 'react';
import { NavLink } from 'react-router-dom';
import { MessageCircle, Newspaper } from 'lucide-react';
import { cn } from '@/lib/utils';
import NotificationBell from '@/components/notifications/NotificationBell';
import { unlockNotifySound } from '@/lib/notification-sound';
import { useFeatureFlags } from '@/hooks/useFeatureFlags';

interface AppShellProps {
  children: ReactNode;
  /** When true on mobile, hide the bottom tabs (e.g. when an active chat is open). */
  hideMobileTabs?: boolean;
}

const allTabs = [
  { to: '/', label: 'Chat', icon: MessageCircle, end: true },
  { to: '/feed', label: 'Feed', icon: Newspaper, end: false },
];

/**
 * Lightweight app shell: floating bell (top-right) on every screen, plus a
 * slim bottom tab bar on mobile / left rail on desktop for switching between
 * Chat and Feed. Keeps the existing page content untouched.
 */
const AppShell = ({ children, hideMobileTabs = false }: AppShellProps) => {
  const { feedEnabled } = useFeatureFlags();
  const tabs = allTabs.filter((t) => t.to !== '/feed' || feedEnabled);
  useEffect(() => {
    const unlock = () => {
      unlockNotifySound();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('touchstart', unlock);
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    window.addEventListener('touchstart', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('touchstart', unlock);
    };
  }, []);

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-background">
      {/* Floating bell — top right, always visible */}
      <div className="fixed top-[max(0.5rem,env(safe-area-inset-top))] right-3 z-50 rounded-full bg-card/70 backdrop-blur-md border border-border/40 shadow-sm">
        <NotificationBell />
      </div>

      {/* Desktop left rail */}
      <nav className="hidden md:flex fixed left-0 top-0 bottom-0 z-40 w-14 flex-col items-center gap-2 border-r border-border/60 bg-card/70 backdrop-blur-md py-3">
        {tabs.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              cn(
                'flex h-11 w-11 flex-col items-center justify-center rounded-xl text-[10px] gap-0.5 transition-all',
                isActive
                  ? 'bg-primary/20 text-primary shadow-sm shadow-primary/20'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/60',
              )
            }
            aria-label={label}
          >
            <Icon className="h-5 w-5" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      {/* Page content */}
      <div className="h-full md:pl-14">{children}</div>

      {/* Mobile bottom tabs */}
      {!hideMobileTabs && (
        <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 flex items-stretch border-t border-border/60 bg-card/85 backdrop-blur-md pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_-8px_rgba(99,102,241,0.25)]">
          {tabs.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  'flex flex-1 flex-col items-center justify-center gap-0.5 py-2.5 text-[11px] transition-colors',
                  isActive ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
                )
              }
            >
              <Icon className="h-5 w-5" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  );
};

export default AppShell;