import React from 'react';
import { House, Map as MapIcon, Route, Heart, Mic, Pause } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { stopActiveSpeech } from '../lib/audio';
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
    lang,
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
    showToast,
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

  const isTripActive =
    isTripNavigating && Boolean(activeDoorToDoorPlan && activeDoorToDoorPlan.status === 'ok');
  const isBackgroundActive = isTripActive && metroAiOpen;
  const isBackgroundPaused = isTripActive && !metroAiOpen;
  const isBackgroundListening =
    isBackgroundActive && (metroAiLiveActive || metroAiSpeaking);

  const handleToggleMetroAi = () => {
    if (isTripActive) {
      if (metroAiOpen) {
        stopActiveSpeech();
        setMetroAiOpen(false);
        setMetroAiMinimized(false);
        showToast(
          lang === 'mr'
            ? 'मेट्रो AI आवाज थांबवला — पुन्हा सुरू करण्यासाठी टॅप करा'
            : lang === 'hi'
              ? 'मेट्रो AI आवाज़ रुकी — फिर से शुरू करने के लिए टैप करें'
              : 'Metro AI voice paused — tap to resume'
        );
      } else {
        openMetroAiSession({
          autoMic: true,
          mode: 'plan',
          minimized: true,
        });
        showToast(
          lang === 'mr'
            ? 'मेट्रो AI पार्श्वभूमीत सुरू झाला'
            : lang === 'hi'
              ? 'मेट्रो AI बैकग्राउंड में शुरू हुआ'
              : 'Metro AI voice active in background'
        );
      }
      return;
    }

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

  const buttonAriaLabel = isBackgroundActive
    ? lang === 'mr'
      ? 'मेट्रो AI आवाज थांबवा'
      : lang === 'hi'
        ? 'मेट्रो AI आवाज़ रोकें'
        : 'Pause Metro AI background voice'
    : isBackgroundPaused
      ? lang === 'mr'
        ? 'मेट्रो AI आवाज सुरू करा'
        : lang === 'hi'
          ? 'मेट्रो AI आवाज़ शुरू करें'
          : 'Resume Metro AI background voice'
      : t.metroAiBtn;

  const bottomLabel = isBackgroundPaused
    ? lang === 'mr'
      ? 'AI थांबले'
      : lang === 'hi'
        ? 'AI रुका'
        : 'AI Paused'
    : t.metroAiBtn;

  return (
    <nav
      aria-label="Rider primary navigation"
      className="bottom-nav relative shrink-0 z-40 h-[66px] px-2 bg-[var(--white)]/92 backdrop-blur-md border-t border-[var(--line)] grid grid-cols-5 items-center lg:hidden"
    >
      {leftTabs.map(renderTab)}

      {/* Centered Elevated Circular Metro AI Emblem: toggles background pause/resume during active trip, opens chat normally otherwise */}
      <div className="flex flex-col items-center justify-center -mt-3.5">
        <button
          type="button"
          onClick={handleToggleMetroAi}
          aria-label={buttonAriaLabel}
          aria-pressed={isTripActive ? isBackgroundActive : metroAiOpen && !metroAiMinimized}
          className={`relative w-[52px] h-[52px] rounded-full border-2 flex items-center justify-center transition-all active:scale-95 ${
            isBackgroundActive
              ? 'bg-[var(--pink-soft)] border-[var(--pink-border-soft)] shadow-[var(--shadow-hard)] ring-3 ring-[var(--pink-soft)]'
              : isBackgroundPaused
                ? 'bg-[var(--cream)] border-[var(--line)] shadow-[var(--shadow-sm)] hover:border-[var(--pink-border-soft)]'
                : 'bg-gradient-to-br from-[var(--white)] to-[var(--pink-soft)] border-[var(--pink-border-soft)] shadow-[var(--shadow-hard)] hover:scale-[1.03]'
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
            className={`w-7 h-7 ${isBackgroundPaused ? 'opacity-70' : ''}`}
          />
          {isTripActive && (
            <span
              aria-hidden="true"
              className={`absolute -bottom-0.5 -right-0.5 w-[18px] h-[18px] rounded-full border shadow-sm flex items-center justify-center ${
                isBackgroundActive
                  ? 'bg-[var(--pink)] text-[var(--white)] border-[var(--white)]'
                  : 'bg-[var(--white)] text-[var(--muted)] border-[var(--line)]'
              }`}
            >
              {isBackgroundActive ? (
                <Mic className="w-2.5 h-2.5" strokeWidth={2.5} />
              ) : (
                <Pause className="w-2.5 h-2.5" strokeWidth={2.5} />
              )}
            </span>
          )}
        </button>
        <span
          className={`text-[11px] font-bold leading-none mt-1 whitespace-nowrap ${
            isBackgroundActive
              ? 'text-[var(--pink)]'
              : isBackgroundPaused
                ? 'text-[var(--muted)]'
                : 'text-[var(--ink)]'
          }`}
        >
          {bottomLabel}
        </span>
      </div>

      {rightTabs.map(renderTab)}
    </nav>
  );
};
