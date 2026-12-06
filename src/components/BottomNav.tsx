import React from 'react';
import { House, Map as MapIcon, Route, Heart } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { TakuMascot } from './TakuMascot';

const HIDDEN_BOTTOM_NAV_ROUTES = [
  '/onboarding/language',
  '/plan',
  '/plan/result',
  '/trip/arrived',
  '/guide',
  '/report',
  '/report/thanks',
  '/complaint',
  '/privacy',
  '/about',
  '/settings',
];

export const BottomNav: React.FC = () => {
  const {
    t,
    routePath,
    navigate,
    metroAiOpen,
    setMetroAiOpen,
    metroAiMinimized,
    setMetroAiMinimized,
    metroAiLiveActive,
    metroAiSpeaking,
    activeDoorToDoorPlan,
    isTripNavigating,
    openMetroAiSession,
  } = useApp();

  if (
    HIDDEN_BOTTOM_NAV_ROUTES.includes(routePath) ||
    routePath.startsWith('/desk') ||
    routePath.startsWith('/team')
  ) {
    return null;
  }

  const leftTabs = [
    { id: 'home', path: '/', label: t.navHome, icon: House },
    { id: 'map', path: '/map', label: t.navLiveMap, icon: MapIcon },
  ];

  const rightTabs = [
    { id: 'trips', path: '/trips', label: t.navMyTrips, icon: Route },
    { id: 'helpers', path: '/helpers', label: t.navHelpers, icon: Heart },
  ];

  const renderTab = (tab: {
    id: string;
    path: string;
    label: string;
    icon: React.FC<{ className?: string; strokeWidth?: number }>;
  }) => {
    const Icon = tab.icon;
    const active =
      tab.path === '/' ? routePath === '/' || routePath === '/home' : routePath === tab.path;

    return (
      <button
        key={tab.id}
        type="button"
        onClick={() => navigate(tab.path)}
        aria-current={active ? 'page' : undefined}
        className={`relative min-h-[48px] px-1 py-1 rounded-[12px] flex flex-col items-center justify-center gap-1 transition-colors ${
          active
            ? 'text-[var(--pink)] font-bold'
            : 'text-[var(--muted)] font-medium hover:text-[var(--ink)]'
        }`}
      >
        {active && (
          <span
            aria-hidden="true"
            className="absolute top-0 w-6 h-[2.5px] rounded-full bg-[var(--pink)]"
          />
        )}
        <Icon className="w-[20px] h-[20px]" strokeWidth={active ? 2.4 : 1.8} />
        <span className="text-[11px] leading-none whitespace-nowrap truncate max-w-full">
          {tab.label}
        </span>
      </button>
    );
  };

  const hasPlanStarted =
    isTripNavigating || Boolean(activeDoorToDoorPlan && activeDoorToDoorPlan.status === 'ok');
  const isBackgroundListening =
    hasPlanStarted && (metroAiLiveActive || metroAiSpeaking);

  const handleToggleMetroAi = () => {
    if (metroAiOpen) {
      if (metroAiMinimized) {
        setMetroAiMinimized(false);
      } else {
        setMetroAiOpen(false);
      }
    } else {
      openMetroAiSession({
        autoMic: true,
        mode: routePath === '/guide' ? 'guide' : 'plan',
      });
    }
  };

  return (
    <nav
      aria-label="Rider primary navigation"
      className="bottom-nav relative shrink-0 z-40 h-[66px] px-2 bg-[var(--white)]/92 backdrop-blur-md border-t border-[var(--line)] grid grid-cols-5 items-center"
    >
      {leftTabs.map(renderTab)}

      {/* Centered Elevated Circular Metro AI Emblem (Animates ONLY when listening in background after a plan starts) */}
      <div className="flex flex-col items-center justify-center -mt-3.5">
        <button
          type="button"
          onClick={handleToggleMetroAi}
          aria-label={t.metroAiBtn}
          aria-pressed={metroAiOpen && !metroAiMinimized}
          className={`relative w-[52px] h-[52px] rounded-full border-2 border-[var(--white)] flex items-center justify-center transition-transform active:scale-95 ${
            isBackgroundListening
              ? 'bg-[var(--pink)] shadow-[var(--shadow-hard-pink)] ring-3 ring-[var(--pink-soft)]'
              : 'bg-gradient-to-br from-[var(--pink)] to-[var(--pink-mid)] shadow-[var(--shadow-hard-pink)] hover:scale-[1.03]'
          }`}
        >
          {isBackgroundListening && (
            <span
              aria-hidden="true"
              className="absolute inset-0 rounded-full border-2 border-[var(--pink-mid)] gt-pulse-ring pointer-events-none"
            />
          )}
          <TakuMascot
            variant={isBackgroundListening ? 'listening' : 'mini-orb'}
            size="xs"
            className="w-7 h-7"
          />
        </button>
        <span
          className={`text-[11px] font-bold leading-none mt-1 whitespace-nowrap ${
            isBackgroundListening ? 'text-[var(--pink)]' : 'text-[var(--ink)]'
          }`}
        >
          {t.metroAiBtn}
        </span>
      </div>

      {rightTabs.map(renderTab)}
    </nav>
  );
};
