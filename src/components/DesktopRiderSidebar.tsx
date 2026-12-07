import React from 'react';
import {
  House,
  Map as MapIcon,
  Route,
  Heart,
  Navigation,
  ScanLine,
  Megaphone,
  Settings,
  ArrowRight,
  Sparkles,
  Globe,
  Check,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Lang } from '../data/i18n';
import { TakuMascot } from './TakuMascot';

const LANGUAGES: Array<{ code: Lang; label: string; short: string }> = [
  { code: 'mr', label: 'मराठी', short: 'म' },
  { code: 'hi', label: 'हिंदी', short: 'हिं' },
  { code: 'en', label: 'English', short: 'En' },
];

export const DesktopRiderSidebar: React.FC = () => {
  const {
    t,
    lang,
    setLang,
    routePath,
    navigate,
    activeDoorToDoorPlan,
    isTripNavigating,
    openMetroAiSession,
  } = useApp();

  const primaryNav = [
    { id: 'home', path: '/', label: t.navHome, icon: House },
    { id: 'map', path: '/map', label: t.navLiveMap, icon: MapIcon },
    { id: 'trips', path: '/trips', label: t.navMyTrips, icon: Route },
    { id: 'helpers', path: '/helpers', label: t.navHelpers, icon: Heart },
  ];

  const actionNav = [
    { id: 'guide', path: '/guide', label: t.guideTitle, icon: ScanLine },
    { id: 'report', path: '/report', label: t.reportTitle, icon: Megaphone },
    { id: 'settings', path: '/settings', label: t.menuDrawerTitle, icon: Settings },
  ];

  const isActive = (path: string) => {
    if (path === '/') return routePath === '/' || routePath === '/home';
    if (path === '/map') return routePath === '/map' || routePath === '/trip/arrived';
    if (path === '/guide') return routePath === '/guide';
    return routePath === path;
  };

  const hasActivePlan = activeDoorToDoorPlan?.status === 'ok';

  return (
    <aside
      aria-label="GharTak desktop navigation"
      className="hidden md:flex w-[232px] lg:w-[278px] shrink-0 h-full flex-col bg-[var(--white)] border-r border-[var(--line)] overflow-y-auto gt-no-scrollbar"
    >
      {/* Brand */}
      <div className="px-5 pt-5 pb-4 border-b border-[var(--line)]">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="flex items-center gap-3 text-left w-full group"
        >
          <span className="relative w-12 h-12 rounded-[15px] bg-[var(--pink-soft)] border border-[var(--pink-border-soft)] flex items-center justify-center shrink-0 overflow-hidden shadow-[var(--shadow-hard-small)]">
            <TakuMascot variant="pink-happy" size="xs" className="w-9 h-9" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[19px] font-extrabold leading-tight tracking-tight text-[var(--ink)]">
              GharTak
            </span>
            <span className="block truncate text-[11px] font-bold text-[var(--muted)] leading-tight mt-0.5">
              Pune Metro · Pink Line
            </span>
          </span>
        </button>
      </div>

      {/* Plan CTA */}
      <div className="px-4 pt-4">
        <button
          type="button"
          onClick={() => openMetroAiSession({ autoMic: true, mode: 'plan' })}
          className="w-full min-h-[48px] px-4 rounded-[14px] bg-[var(--pink)] text-[var(--white)] text-sm font-extrabold inline-flex items-center justify-between gap-2 shadow-[var(--shadow-hard-pink)] hover:bg-[var(--pink-deep)] active:scale-[0.99] transition-all"
        >
          <span className="inline-flex items-center gap-2">
            <Sparkles className="w-4 h-4" />
            <span>{t.metroAiBtn}</span>
          </span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* Primary navigation */}
      <nav aria-label="Rider sections" className="px-3 pt-4 flex flex-col gap-1">
        <span className="px-2 pb-1 text-[10px] font-extrabold uppercase tracking-[0.12em] text-[var(--muted)]">
          Ride
        </span>
        {primaryNav.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.path);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate(item.path)}
              aria-current={active ? 'page' : undefined}
              title={item.label}
              className={`min-h-[46px] px-3 rounded-[13px] flex items-center gap-3 text-left text-[13px] font-extrabold transition-colors ${
                active
                  ? 'bg-[var(--pink-soft)] text-[var(--pink-active)]'
                  : 'text-[var(--ink)] hover:bg-[var(--track)]'
              }`}
            >
              <Icon
                className={`w-[18px] h-[18px] shrink-0 ${
                  active ? 'text-[var(--pink)]' : 'text-[var(--muted)]'
                }`}
                strokeWidth={active ? 2.4 : 1.9}
              />
              <span className="truncate">{item.label}</span>
              {active && <span className="ml-auto w-1.5 h-1.5 rounded-full bg-[var(--pink)]" />}
            </button>
          );
        })}

        <span className="px-2 pt-4 pb-1 text-[10px] font-extrabold uppercase tracking-[0.12em] text-[var(--muted)]">
          Quick actions
        </span>
        {actionNav.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.path);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate(item.path)}
              title={item.label}
              className={`min-h-[46px] px-3 rounded-[13px] flex items-center gap-3 text-left text-[13px] font-extrabold transition-colors ${
                active
                  ? 'bg-[var(--track)] text-[var(--ink)]'
                  : 'text-[var(--ink)] hover:bg-[var(--track)]'
              }`}
            >
              <Icon className="w-[18px] h-[18px] text-[var(--muted)] shrink-0" strokeWidth={1.9} />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Active trip shortcut */}
      {hasActivePlan && activeDoorToDoorPlan && (
        <div className="mx-3 mt-4 rounded-[16px] border border-[var(--violet-border-soft)] bg-[var(--violet-soft)]/70 p-3.5">
          <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--violet)]">
            {isTripNavigating && (
              <span
                aria-hidden="true"
                className="w-1.5 h-1.5 rounded-full bg-[var(--violet)] animate-pulse motion-reduce:animate-none"
              />
            )}
            <span className="truncate">
              {t.myTripTitle} · {isTripNavigating ? t.resumeTripTitle : t.planReadyTitle}
            </span>
          </div>
          <div className="mt-1.5 text-[13px] font-extrabold text-[var(--ink)] truncate">
            {activeDoorToDoorPlan.destination.name}
          </div>
          <div className="text-[11px] font-semibold text-[var(--muted)] truncate mt-0.5">
            {activeDoorToDoorPlan.origin?.label || t.fromLabel}
          </div>
          <button
            type="button"
            onClick={() => navigate(isTripNavigating ? '/map' : '/plan/result')}
            className="mt-2.5 w-full min-h-[36px] rounded-[10px] bg-[var(--white)] border border-[var(--violet-border-soft)] text-[11.5px] font-extrabold text-[var(--violet)] inline-flex items-center justify-center gap-1.5 hover:bg-[var(--violet-hover)] transition-colors"
          >
            <span>{isTripNavigating ? t.resumeTripButton : t.planReadyButton}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Language */}
      <div className="mx-3 mt-4 rounded-[16px] border border-[var(--line)] bg-[var(--cream)] p-3">
        <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--muted)]">
          <Globe className="w-3.5 h-3.5" />
          <span>{t.settingsLangHeading}</span>
        </div>
        <div
          role="radiogroup"
          aria-label={t.settingsLangHeading}
          className="mt-2 grid grid-cols-3 gap-1"
        >
          {LANGUAGES.map((option) => {
            const active = lang === option.code;
            return (
              <button
                key={option.code}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setLang(option.code)}
                className={`min-h-[34px] rounded-[9px] border px-1 text-[10px] lg:text-[11px] font-extrabold transition-colors inline-flex items-center justify-center gap-1 ${
                  active
                    ? 'bg-[var(--white)] border-[var(--pink-border-soft)] text-[var(--pink-active)]'
                    : 'bg-transparent border-transparent text-[var(--muted)] hover:bg-[var(--white)]'
                }`}
              >
                {active && <Check className="w-3 h-3 shrink-0 md:hidden lg:block" />}
                <span className="truncate">{option.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Privacy footer note */}
      <div className="mt-auto px-3 py-4 border-t border-[var(--line)]">
        <p className="px-3 text-[10px] font-semibold text-[var(--muted)] leading-snug m-0">
          Zero-login · No rider PII · 3 languages
        </p>
      </div>
    </aside>
  );
};
