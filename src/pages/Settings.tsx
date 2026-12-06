import React from 'react';
import {
  ArrowLeft,
  ShieldCheck,
  Info,
  Heart,
  ChevronRight,
  Globe,
  Check,
  Lock,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Lang } from '../data/i18n';
import { TakuMascot } from '../components/TakuMascot';

const LANGUAGE_OPTIONS: Array<{
  code: Lang;
  nativeLabel: string;
  subLabel: string;
}> = [
  { code: 'mr', nativeLabel: 'मराठी', subLabel: 'Marathi' },
  { code: 'hi', nativeLabel: 'हिंदी', subLabel: 'Hindi' },
  { code: 'en', nativeLabel: 'English', subLabel: 'English' },
];

export const Settings: React.FC = () => {
  const { lang, setLang, t, navigate, goBack } = useApp();

  const items = [
    {
      id: 'privacy',
      path: '/privacy',
      icon: ShieldCheck,
      iconBg: 'bg-[var(--teal-soft)] text-[var(--teal)]',
      title: t.menuPrivacyTitle,
      subtitle: t.menuPrivacySub,
      badge: 'DPDP · IT Rules',
    },
    {
      id: 'about',
      path: '/about',
      icon: Info,
      iconBg: 'bg-[var(--blue-soft)] text-[var(--blue)]',
      title: t.menuAboutTitle,
      subtitle: t.menuAboutSub,
    },
    {
      id: 'support',
      path: '/helpers',
      icon: Heart,
      iconBg: 'bg-[var(--pink-soft)] text-[var(--pink)]',
      title: t.menuSupportTitle,
      subtitle: t.menuSupportSub,
    },
  ];

  return (
    <div className="h-full min-h-0 gt-page flex flex-col">
      {/* Full-Screen Settings Header with 1-Step Back */}
      <header className="shrink-0 bg-[var(--white)] border-b border-[var(--line)] px-4 py-3 flex items-center gap-3">
        <button
          type="button"
          onClick={() => goBack('/')}
          aria-label={t.backBtnLabel}
          className="gt-icon-btn"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="text-[18px] font-extrabold text-[var(--ink)] leading-tight truncate m-0">
            {t.menuDrawerTitle}
          </h1>
          <p className="text-[11px] font-semibold text-[var(--muted)] truncate m-0 mt-0.5">
            {t.menuDrawerSub}
          </p>
        </div>
        <span
          aria-hidden="true"
          className="w-9 h-9 rounded-full bg-[var(--pink-soft)] border border-[var(--line)] flex items-center justify-center shrink-0 overflow-hidden"
        >
          <TakuMascot variant="pink-happy" size="xs" className="w-7 h-7" />
        </span>
      </header>

      {/* Full-Screen Body */}
      <div className="gt-scroll-body gt-no-scrollbar px-4 py-4 flex flex-col gap-4 pb-8">
        {/* 1. Language Switcher Card */}
        <section
          aria-label={t.settingsLangHeading}
          className="gt-card p-4 flex flex-col gap-3 shrink-0"
        >
          <div className="flex items-center gap-2.5">
            <span className="w-10 h-10 rounded-[12px] bg-[var(--violet-soft)] text-[var(--violet)] flex items-center justify-center shrink-0">
              <Globe className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-[15px] font-extrabold text-[var(--ink)] leading-snug m-0">
                {t.settingsLangHeading}
              </h2>
              <p className="text-xs font-medium text-[var(--muted)] m-0 mt-0.5">
                {t.settingsLangSub}
              </p>
            </div>
          </div>

          <div
            role="radiogroup"
            aria-label={t.settingsLangHeading}
            className="grid grid-cols-3 gap-2"
          >
            {LANGUAGE_OPTIONS.map((opt) => {
              const active = lang === opt.code;
              return (
                <button
                  key={opt.code}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setLang(opt.code)}
                  className={`min-h-[54px] px-2.5 py-2 rounded-[14px] border flex flex-col items-center justify-center gap-0.5 transition-all active:scale-[0.98] ${
                    active
                      ? 'bg-[var(--ink)] text-[var(--white)] border-[var(--ink)] shadow-[var(--shadow-hard-small)]'
                      : 'bg-[var(--cream)] text-[var(--ink)] border-[var(--line)] hover:bg-[var(--white)]'
                  }`}
                >
                  <span className="text-sm font-extrabold leading-tight flex items-center gap-1">
                    {active && <Check className="w-3.5 h-3.5 text-[var(--yellow)] shrink-0" />}
                    <span>{opt.nativeLabel}</span>
                  </span>
                  <span
                    className={`text-[10px] font-semibold ${
                      active ? 'text-[var(--navy-muted)]' : 'text-[var(--muted)]'
                    }`}
                  >
                    {opt.subLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 2. Privacy & Security, About GharTak, Support Developers */}
        <section
          aria-label={t.menuDrawerTitle}
          className="flex flex-col gap-2.5 shrink-0"
        >
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.path)}
                className="gt-card-compact w-full p-4 flex items-center gap-3.5 text-left hover:bg-[var(--white)] active:scale-[0.99] transition-all"
              >
                <span
                  className={`w-12 h-12 rounded-[14px] flex items-center justify-center shrink-0 ${item.iconBg}`}
                >
                  <Icon className="w-5 h-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[15px] font-extrabold text-[var(--ink)] leading-snug">
                      {item.title}
                    </span>
                    {item.badge && (
                      <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-[8px] bg-[var(--teal-soft)] text-[var(--teal)]">
                        {item.badge}
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-medium text-[var(--muted)] mt-1 leading-snug">
                    {item.subtitle}
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-[var(--muted)] shrink-0" />
              </button>
            );
          })}
        </section>

        {/* 3. Trust & Privacy Summary Footer */}
        <div className="rounded-[16px] bg-[var(--white)] border border-[var(--line)] p-3.5 flex items-start gap-2.5">
          <Lock className="w-4 h-4 text-[var(--teal)] shrink-0 mt-0.5" />
          <p className="text-xs font-semibold text-[var(--muted)] m-0 leading-relaxed">
            {t.menuZeroLoginNote}
          </p>
        </div>
      </div>
    </div>
  );
};
