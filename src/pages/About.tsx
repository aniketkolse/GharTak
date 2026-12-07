import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Heart,
  ShieldCheck,
  TrainFront,
  Bus,
  ScanLine,
  Megaphone,
  IndianRupee,
  Compass,
  PhoneCall,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Lang } from '../data/i18n';
import { ABOUT_OVERVIEW } from '../data/legalAndAbout';

const LANG_OPTIONS: Array<{ code: Lang; label: string }> = [
  { code: 'mr', label: 'मराठी' },
  { code: 'hi', label: 'हिंदी' },
  { code: 'en', label: 'ENG' },
];

const FEATURE_ICONS = [Compass, TrainFront, ScanLine, IndianRupee, Megaphone, Bus];

export const About: React.FC = () => {
  const { lang, setLang, t, navigate, goBack } = useApp();

  return (
    <div className="h-full min-h-0 gt-page flex flex-col">
      {/* Sticky Header */}
      <header className="shrink-0 bg-[var(--white)] border-b border-[var(--line)] px-4 py-3 lg:px-8 lg:py-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => goBack('/')}
            aria-label={t.backBtnLabel}
            className="gt-icon-btn"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-[18px] font-extrabold text-[var(--ink)] leading-tight truncate m-0">
              {t.aboutPageTitle}
            </h1>
            <p className="text-[11px] font-semibold text-[var(--muted)] truncate m-0 mt-0.5">
              {t.aboutPageSubtitle}
            </p>
          </div>
        </div>

        <div
          role="group"
          aria-label={t.onboardLangTitle}
          className="flex items-center gap-1 bg-[var(--track)] p-1 rounded-[12px] border border-[var(--line)] shrink-0"
        >
          {LANG_OPTIONS.map((opt) => {
            const active = lang === opt.code;
            return (
              <button
                key={opt.code}
                type="button"
                onClick={() => setLang(opt.code)}
                aria-pressed={active}
                className={`min-h-[32px] px-2 rounded-[8px] text-[11px] font-extrabold transition-colors ${
                  active
                    ? 'bg-[var(--pink-soft)] text-[var(--pink-active)] border border-[var(--pink-border-soft)]'
                    : 'text-[var(--ink)] hover:bg-[var(--white)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Scrollable Body */}
      <div className="gt-scroll-body gt-no-scrollbar px-4 py-4 flex flex-col gap-4 pb-8 lg:max-w-[1040px] lg:mx-auto lg:w-full lg:px-8 lg:py-7 lg:gap-5">
        {/* 1. Mission Hero Card */}
        <section className="gt-navy-header rounded-[22px] p-5 relative overflow-hidden shrink-0">
          <div
            aria-hidden="true"
            className="absolute -right-8 -top-8 w-28 h-28 rounded-full bg-[var(--violet)] opacity-25 pointer-events-none"
          />
          <div
            aria-hidden="true"
            className="absolute right-6 -bottom-10 w-24 h-24 rounded-full bg-[var(--pink)] opacity-20 pointer-events-none"
          />
          <div className="relative z-10">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--yellow)]">
              {t.brandName} · Pune
            </div>
            <h2 className="text-[19px] font-extrabold text-[var(--white)] leading-snug mt-1 m-0">
              {t.aboutHeroTagline}
            </h2>
            <p className="text-[13px] font-medium text-[var(--navy-muted)] mt-2.5 mb-0 leading-relaxed">
              {ABOUT_OVERVIEW.mission[lang]}
            </p>
          </div>
          <div
            aria-hidden="true"
            className="absolute bottom-0 inset-x-0 h-[3px] grid grid-cols-3 pointer-events-none"
          >
            <span className="bg-[var(--violet)]" />
            <span className="bg-[var(--pink)]" />
            <span className="bg-[var(--aqua-line)]" />
          </div>
        </section>

        {/* 2. Prominent Support Developers Redirect Card */}
        <section
          aria-label={t.aboutSupportCtaTitle}
          className="gt-card p-4 border border-[var(--pink)]/30 bg-[var(--pink-soft)]/35 flex flex-col gap-3 shrink-0"
        >
          <div className="flex items-start gap-3">
            <span className="w-11 h-11 rounded-[13px] bg-[var(--pink)] text-[var(--white)] flex items-center justify-center shrink-0">
              <Heart className="w-5 h-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[16px] font-extrabold text-[var(--ink)] leading-snug m-0">
                {t.aboutSupportCtaTitle}
              </h2>
              <p className="text-xs font-medium text-[var(--slate)] mt-1 mb-0 leading-relaxed">
                {t.aboutSupportCtaDesc}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate('/helpers')}
            className="gt-btn gt-btn-pink w-full text-sm"
          >
            <Heart className="w-4 h-4 shrink-0" />
            <span>{t.aboutSupportCtaBtn}</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </section>

        {/* 3. Pune Metro Corridors Covered */}
        <section className="gt-card p-4 flex flex-col gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[var(--muted)]">
            <TrainFront className="w-4 h-4 text-[var(--ink)]" />
            <span>{t.lineSubtitle}</span>
          </div>
          <div className="flex flex-col gap-2.5 lg:grid lg:grid-cols-3 lg:gap-3">
            {ABOUT_OVERVIEW.corridors.map((corridor, idx) => {
              const dotClass =
                idx === 0
                  ? 'bg-[var(--pink)]'
                  : idx === 1
                    ? 'bg-[var(--violet)]'
                    : 'bg-[var(--aqua-line)]';
              return (
                <div
                  key={corridor.name.en}
                  className="rounded-[14px] bg-[var(--cream)] border border-[var(--line)] p-3 flex items-start gap-3"
                >
                  <span
                    aria-hidden="true"
                    className={`w-3 h-3 rounded-full ${dotClass} shrink-0 mt-1`}
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-[var(--ink)] leading-snug">
                      {corridor.name[lang]}
                    </div>
                    <div className="text-xs font-medium text-[var(--muted)] mt-0.5 leading-snug">
                      {corridor.route[lang]}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 4. Complete App Capabilities */}
        <section className="flex flex-col gap-2.5 shrink-0 lg:grid lg:grid-cols-2 lg:items-start lg:gap-3">
          {ABOUT_OVERVIEW.features.map((feat, idx) => {
            const Icon = FEATURE_ICONS[idx % FEATURE_ICONS.length];
            return (
              <div key={feat.id} className="gt-card-compact p-4 flex items-start gap-3">
                <span className="w-10 h-10 rounded-[12px] bg-[var(--track)] text-[var(--ink)] flex items-center justify-center shrink-0 mt-0.5">
                  <Icon className="w-5 h-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-extrabold text-[var(--ink)] leading-snug m-0">
                    {feat.title[lang]}
                  </h3>
                  <p className="text-xs font-medium text-[var(--muted)] mt-1 mb-0 leading-relaxed">
                    {feat.detail[lang]}
                  </p>
                </div>
              </div>
            );
          })}
        </section>

        {/* 5. Emergency 112 & Independent Civic Disclaimer */}
        <div
          role="note"
          className="rounded-[16px] bg-[var(--yellow-soft)] border border-[var(--yellow)] p-3.5 flex items-start gap-2.5"
        >
          <PhoneCall className="w-4 h-4 text-[var(--ink)] shrink-0 mt-0.5" />
          <p className="text-xs font-semibold text-[var(--ink)] m-0 leading-relaxed">
            {t.safetyDisclaimer} Independent community app — not officially affiliated with Maha Metro, PITCMRL, PMPML, PMC, or Pune RTA.
          </p>
        </div>

        {/* 6. Legal Hub & Back Home Actions */}
        <div className="flex flex-col gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => navigate('/privacy')}
            className="gt-btn gt-btn-surface w-full text-xs"
          >
            <ShieldCheck className="w-4 h-4 text-[var(--pink)] shrink-0" />
            <span>{t.aboutPrivacyLinkBtn}</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="gt-btn gt-btn-pink w-full text-xs"
          >
            <span>{t.aboutOpenAppBtn}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
