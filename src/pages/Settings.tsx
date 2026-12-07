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
  RotateCcw,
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

const START_SCREEN_LINK_LABEL: Record<Lang, string> = {
  en: 'Open Welcome & Language Start Screen',
  mr: 'सुरुवातीची स्वागत व भाषा निवड स्क्रीन उघडा',
  hi: 'शुरुआती स्वागत और भाषा चयन स्क्रीन खोलें',
};

export const Settings: React.FC = () => {
  const { lang, setLang, t, navigate, goBack } = useApp();

  const items = [
    {
      id: 'privacy',
      path: '/privacy',
      icon: ShieldCheck,
      iconBg: 'bg-[var(--green-soft)] text-[var(--green-halo)] border border-[var(--green-halo)]/25',
      title: t.menuPrivacyTitle,
      subtitle: t.menuPrivacySub,
      badge: 'DPDP · IT Rules',
    },
    {
      id: 'about',
      path: '/about',
      icon: Info,
      iconBg: 'bg-[var(--violet-soft)] text-[var(--violet)]',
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
    <div className="h-full min-h-0 gt-page flex flex-col overflow-hidden">
      {/* Compact Full-Screen Settings Header with 1-Step Back */}
      <header className="shrink-0 bg-[var(--white)] border-b border-[var(--line)] px-3.5 py-2.5 lg:px-8 lg:py-4 flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => goBack('/')}
          aria-label={t.backBtnLabel}
          className="gt-icon-btn !w-10 !h-10"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="text-[16px] font-extrabold text-[var(--ink)] leading-tight truncate m-0">
            {t.menuDrawerTitle}
          </h1>
          <p className="text-[10.5px] font-semibold text-[var(--muted)] truncate m-0 mt-0.5">
            {t.menuDrawerSub}
          </p>
        </div>
        <span
          aria-hidden="true"
          className="w-8 h-8 rounded-full bg-[var(--pink-soft)] border border-[var(--pink)]/25 flex items-center justify-center shrink-0 overflow-hidden"
        >
          <TakuMascot variant="pink-happy" size="xs" className="w-6 h-6" />
        </span>
      </header>

      {/* Zero-Scroll Compact Full-Screen Body */}
      <div className="flex-1 min-h-0 overflow-y-auto gt-no-scrollbar px-3.5 py-2.5 flex flex-col justify-between gap-2.5 lg:max-w-[980px] lg:mx-auto lg:w-full lg:px-8 lg:py-7">
        <div className="flex flex-col gap-2.5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-4">
          {/* 1. Luxury Pink & White Language Switcher Card */}
          <section
            aria-label={t.settingsLangHeading}
            className="gt-card p-3 border-t-[3px] border-t-[var(--pink)] flex flex-col gap-2 shrink-0"
          >
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-[10px] bg-[var(--pink-soft)] text-[var(--pink)] flex items-center justify-center shrink-0">
                <Globe className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h2 className="text-[13.5px] font-extrabold text-[var(--ink)] leading-tight m-0">
                  {t.settingsLangHeading}
                </h2>
                <p className="text-[10.5px] font-medium text-[var(--muted)] m-0 mt-0.5 truncate">
                  {t.settingsLangSub}
                </p>
              </div>
            </div>

            <div
              role="radiogroup"
              aria-label={t.settingsLangHeading}
              className="grid grid-cols-3 gap-1.5"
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
                    className={`min-h-[44px] px-2 py-1.5 rounded-[12px] border flex flex-col items-center justify-center gap-0.5 transition-all active:scale-[0.98] ${
                      active
                        ? 'bg-[var(--pink-soft)] text-[var(--pink-active)] border-[var(--pink-border-soft)] shadow-[var(--shadow-hard-small)]'
                        : 'bg-[var(--white)] text-[var(--ink)] border-[var(--line)] hover:bg-[var(--pink-soft)]/50 hover:border-[var(--pink-border-soft)]'
                    }`}
                  >
                    <span className="text-[13px] font-extrabold leading-tight flex items-center gap-1">
                      {active && <Check className="w-3 h-3 text-[var(--pink)] shrink-0" />}
                      <span>{opt.nativeLabel}</span>
                    </span>
                    <span
                      className={`text-[9.5px] font-semibold leading-none ${
                        active ? 'text-[var(--pink)]' : 'text-[var(--muted)]'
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
            className="flex flex-col gap-2 shrink-0"
          >
            {items.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.path)}
                  className="gt-card-compact w-full px-3 py-2.5 flex items-center gap-3 text-left hover:bg-[var(--pink-soft)]/30 active:scale-[0.99] transition-all"
                >
                  <span
                    className={`w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0 ${item.iconBg}`}
                  >
                    <Icon className="w-4.5 h-4.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[13.5px] font-extrabold text-[var(--ink)] leading-snug">
                        {item.title}
                      </span>
                      {item.badge && (
                        <span className="text-[9.5px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded-[7px] bg-[var(--green-soft)] text-[var(--green)] border border-[var(--green-halo)]/25">
                          {item.badge}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-medium text-[var(--muted)] mt-0.5 leading-snug line-clamp-1">
                      {item.subtitle}
                    </div>
                  </div>
                  <ChevronRight className="w-4.5 h-4.5 text-[var(--pink)] shrink-0" />
                </button>
              );
            })}
          </section>

          {/* 3. Compact Trust & Privacy Summary Footer */}
          <div className="rounded-[12px] bg-[var(--white)] border border-[var(--pink)]/20 px-3 py-2 flex items-center gap-2 shrink-0 lg:col-span-2">
            <Lock className="w-3.5 h-3.5 text-[var(--pink)] shrink-0" />
            <p className="text-[11px] font-semibold text-[var(--muted)] m-0 leading-snug">
              {t.menuZeroLoginNote}
            </p>
          </div>
        </div>

        {/* 4. Bottom Link to Return to Total Start (3-Language Welcome Screen) */}
        <button
          type="button"
          onClick={() => navigate('/onboarding/language')}
          className="w-full min-h-[40px] px-3 py-2 rounded-[12px] bg-[var(--pink-soft)]/60 border border-[var(--pink)]/25 text-[11.5px] font-extrabold text-[var(--pink)] hover:bg-[var(--pink-soft)] active:scale-[0.99] transition-all flex items-center justify-between gap-2 shrink-0 lg:max-w-[520px]"
        >
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate underline underline-offset-2">
              {START_SCREEN_LINK_LABEL[lang]}
            </span>
          </span>
          <ChevronRight className="w-4 h-4 shrink-0" />
        </button>
      </div>
    </div>
  );
};
