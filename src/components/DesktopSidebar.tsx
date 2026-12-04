import React from 'react';
import {
  LayoutDashboard,
  MapPin,
  Bus,
  Accessibility,
  MessageSquareReply,
  ShieldCheck,
  Smartphone,
  LogIn,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { TakuMascot } from './TakuMascot';

interface DesktopSidebarProps {
  portal: 'desk' | 'team';
}

export const DesktopSidebar: React.FC<DesktopSidebarProps> = ({ portal }) => {
  const { routePath, navigate, user, demoOfficialSignedIn, handleSignOut } = useApp();

  const deskNav = [
    { path: '/desk', label: 'Weekly report card', icon: LayoutDashboard },
    { path: '/desk/exits/hinjawadi-ph1-exit-2', label: 'Problem exits', icon: MapPin },
    { path: '/desk/feeders', label: 'Feeder buses', icon: Bus },
    { path: '/desk/lifts', label: 'Lifts & access', icon: Accessibility },
    { path: '/desk/replies', label: 'Reply to riders', icon: MessageSquareReply },
  ];

  const isTeam = portal === 'team';

  return (
    <aside className="w-[240px] shrink-0 bg-[var(--ink)] text-[var(--white)] min-h-screen flex flex-col justify-between p-4 border-r-[3px] border-[var(--ink)] print:hidden">
      <div>
        {/* Brand Header */}
        <div className="flex items-center gap-2.5 pb-4 border-b-2 border-[var(--night-card)]">
          <div
            className={`w-11 h-11 rounded-[14px] border-2 border-[var(--white)] flex items-center justify-center shrink-0 ${
              isTeam ? 'bg-[var(--violet)]' : 'bg-[var(--pink)]'
            }`}
          >
            <TakuMascot variant="white" size="xs" />
          </div>
          <div>
            <div className="text-base font-extrabold leading-tight">GharTak</div>
            <span
              className={`inline-block mt-0.5 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider ${
                isTeam
                  ? 'bg-[var(--violet)] text-[var(--white)]'
                  : 'bg-[var(--pink)] text-[var(--white)]'
              }`}
            >
              {isTeam ? 'Team Console' : 'City Desk'}
            </span>
          </div>
        </div>

        {/* Navigation Links */}
        <nav aria-label="Portal navigation" className="mt-4 flex flex-col gap-1.5">
          {deskNav.map((item) => {
            const Icon = item.icon;
            const active =
              item.path === '/desk'
                ? routePath === '/desk'
                : routePath.startsWith(item.path) || (item.path.includes('/exits/') && routePath.startsWith('/desk/exits/'));
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => navigate(item.path)}
                className={`min-h-[44px] px-3 rounded-[14px] flex items-center gap-2.5 text-xs font-extrabold text-left transition-colors ${
                  active && !isTeam
                    ? 'bg-[var(--pink)] text-[var(--white)]'
                    : 'text-[var(--white)]/85 hover:bg-[var(--night-card)]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}

          <div className="my-2 border-t-2 border-[var(--night-card)]" />

          <button
            type="button"
            onClick={() => navigate('/team')}
            className={`min-h-[44px] px-3 rounded-[14px] flex items-center gap-2.5 text-xs font-extrabold text-left transition-colors ${
              isTeam
                ? 'bg-[var(--violet)] text-[var(--white)]'
                : 'text-[var(--white)]/85 hover:bg-[var(--night-card)]'
            }`}
          >
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Team Console</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/')}
            className="min-h-[44px] px-3 rounded-[14px] flex items-center gap-2.5 text-xs font-extrabold text-left text-[var(--yellow)] hover:bg-[var(--night-card)]"
          >
            <Smartphone className="w-4 h-4 shrink-0" />
            <span>Rider Mobile App</span>
          </button>
        </nav>
      </div>

      {/* Bottom Privacy First / Team Only Footer */}
      <div className="flex flex-col gap-2.5">
        <div className="rounded-[16px] bg-[var(--night-card-deep)] border-2 border-[var(--white)]/15 p-3 text-[11px] leading-snug">
          <div className="inline-flex items-center gap-1.5 font-extrabold text-[var(--green-soft)]">
            <ShieldCheck className="w-4 h-4 text-[var(--green-soft)] shrink-0" />
            <span>{isTeam ? 'Team only' : 'Privacy First'}</span>
          </div>
          <div className="font-bold text-[var(--yellow)] mt-1 truncate">
            {user?.email || (demoOfficialSignedIn ? 'Demo Official Access' : 'Official Preview')}
          </div>
          <div className="text-[var(--white)]/80 mt-0.5">
            Zero rider PII stored. Weekly aggregates &amp; 30-min reports only.
          </div>
          {!user && !demoOfficialSignedIn ? (
            <button
              type="button"
              onClick={() => navigate('/desk/login')}
              className="mt-2 inline-flex items-center gap-1 text-xs font-extrabold text-[var(--pink-soft)] underline"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign in</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="mt-2 text-xs font-bold text-[var(--white)]/85 underline"
            >
              Sign out
            </button>
          )}
        </div>
      </div>
    </aside>
  );
};
