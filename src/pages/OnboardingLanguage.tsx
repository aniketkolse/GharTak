import React from 'react';
import { Check, ArrowRight, TrainFront } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Lang } from '../data/i18n';
import { TakuMascot } from '../components/TakuMascot';

const LANGUAGE_OPTIONS: Array<{
  code: Lang;
  primary: string;
  secondary: string;
  badge: string;
  badgeStyle: string;
}> = [
  {
    code: 'mr',
    primary: 'मराठी',
    secondary: 'Marathi · पुणे मेट्रो आणि बस मार्गदर्शक',
    badge: 'म',
    badgeStyle: 'bg-[var(--pink)] text-[var(--white)]',
  },
  {
    code: 'hi',
    primary: 'हिंदी',
    secondary: 'Hindi · पुणे मेट्रो और बस गाइड',
    badge: 'हि',
    badgeStyle: 'bg-[var(--orange-soft)] text-[var(--orange-ink)]',
  },
  {
    code: 'en',
    primary: 'English',
    secondary: 'English · Pune Metro, PMPML & Auto',
    badge: 'A',
    badgeStyle: 'bg-[var(--blue-soft)] text-[var(--blue)]',
  },
];

const HERO_STOPS = ['PCMC', 'Vanaz', 'District Court', 'Swargate', 'Ramwadi'];

export const OnboardingLanguage: React.FC = () => {
  const { lang, setLang, t, navigate, completeOnboarding } = useApp();

  const handleSelectLanguageAndContinue = (selectedLang?: Lang) => {
    if (selectedLang) {
      setLang(selectedLang);
    }
    completeOnboarding();
    navigate('/');
  };

  return (
    <div className="h-full min-h-0 flex flex-col bg-[var(--cream)] overflow-hidden relative">
      {/* Deep Navy Pune Metro Transit Header with Animated Maan -> District Court Corridor */}
      <header className="gt-navy-header relative px-5 pt-4 pb-5 shrink-0 overflow-hidden">
        <div
          aria-hidden="true"
          className="gt-orbit-drift absolute -top-14 -right-12 w-48 h-48 rounded-full bg-[var(--pink)] opacity-20 pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="gt-orbit-drift absolute -bottom-16 -left-12 w-44 h-44 rounded-full bg-[var(--blue)] opacity-20 pointer-events-none"
          style={{ animationDelay: '-2.5s' }}
        />

        <div className="relative z-10 flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--navy-surface)] border border-[var(--navy-line)] text-xs font-extrabold text-[var(--white)]">
            <span className="w-2 h-2 rounded-full bg-[var(--aqua-line)]" />
            <span className="w-2 h-2 rounded-full bg-[var(--violet)]" />
            <span className="w-2 h-2 rounded-full bg-[var(--pink-mid)]" />
            <TrainFront className="w-3.5 h-3.5 text-[var(--yellow)]" />
            <span>Pune Metro · Blue, Purple &amp; Pink</span>
          </div>

          <button
            type="button"
            onClick={() => handleSelectLanguageAndContinue()}
            className="min-h-[38px] px-3.5 rounded-full bg-[var(--white)]/12 hover:bg-[var(--white)]/22 text-[var(--white)] text-xs font-bold transition-colors"
          >
            {t.onboardSkipBtn}
          </button>
        </div>

        <div className="relative z-10 flex items-center gap-3.5 mt-4">
          <div className="gt-float-slow shrink-0">
            <TakuMascot
              variant="pink-happy"
              size="sm"
              className="drop-shadow-[0_10px_22px_rgba(0,0,0,0.35)]"
            />
          </div>

          <div className="min-w-0">
            <h1 className="text-lg font-extrabold text-[var(--white)] leading-snug m-0">
              GharTak · पुणे मेट्रो मार्गदर्शक
            </h1>
            <p className="text-xs font-semibold text-[var(--navy-muted)] leading-snug mt-1 m-0">
              {t.tagline}
            </p>
          </div>
        </div>

        {/* Animated 2-Car Pune Metro Train across Blue, Purple & Pink Corridors */}
        <div className="relative z-10 mt-4 pt-2 border-t border-[var(--navy-line)]">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--navy-muted)] mb-1">
            <span>All Pune · Blue · Purple · Pink</span>
            <span className="text-[var(--yellow)]">PMPML + Ring Roads</span>
          </div>

          <div className="flex justify-end pr-3 mb-1.5 gt-train-glide" aria-hidden="true">
            <svg width="124" height="22" viewBox="0 0 124 22" fill="none">
              <line x1="2" y1="8" x2="10" y2="8" stroke="var(--pink-cheek)" strokeWidth="2.4" strokeLinecap="round" />
              <line x1="5" y1="13" x2="11" y2="13" stroke="var(--pink-cheek)" strokeWidth="2.4" strokeLinecap="round" />
              <rect x="14" y="3" width="44" height="15" rx="5" fill="var(--white)" stroke="var(--ink)" strokeWidth="1.8" />
              <rect x="16" y="14" width="40" height="2.5" rx="1" fill="var(--pink)" />
              <rect x="19" y="6.5" width="6" height="5" rx="1.5" fill="var(--navy)" />
              <rect x="28" y="6.5" width="6" height="5" rx="1.5" fill="var(--navy)" />
              <rect x="37" y="6.5" width="6" height="5" rx="1.5" fill="var(--navy)" />
              <rect x="46" y="6.5" width="6" height="5" rx="1.5" fill="var(--navy)" />
              <line x1="58" y1="11" x2="64" y2="11" stroke="var(--pink-cheek)" strokeWidth="2" />
              <rect x="64" y="3" width="52" height="15" rx="6" fill="var(--white)" stroke="var(--ink)" strokeWidth="1.8" />
              <rect x="66" y="14" width="46" height="2.5" rx="1" fill="var(--pink)" />
              <rect x="69" y="6.5" width="6" height="5" rx="1.5" fill="var(--navy)" />
              <rect x="78" y="6.5" width="6" height="5" rx="1.5" fill="var(--navy)" />
              <rect x="87" y="6.5" width="6" height="5" rx="1.5" fill="var(--navy)" />
              <circle cx="105" cy="10" r="2.8" fill="var(--yellow)" stroke="var(--ink)" strokeWidth="1.2" />
            </svg>
          </div>

          <div className="relative flex items-center justify-between gap-1 px-1">
            <div className="absolute left-3 right-3 top-[6px] h-[2.5px] bg-[var(--pink)] rounded-full" />
            {HERO_STOPS.map((stop, idx) => {
              const isEndpoint = idx === 0 || idx === HERO_STOPS.length - 1;
              return (
                <div key={stop} className="relative z-10 flex flex-col items-center min-w-0">
                  <span
                    className={`w-3 h-3 rounded-full border-2 border-[var(--navy-deep)] ${
                      idx === HERO_STOPS.length - 1
                        ? 'bg-[var(--yellow)] scale-115'
                        : isEndpoint
                          ? 'bg-[var(--pink-cheek)]'
                          : 'bg-[var(--white)]'
                    }`}
                  />
                  <span className="text-[10.5px] font-bold text-[var(--white)] mt-1 text-center leading-tight whitespace-nowrap">
                    {stop}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </header>

      {/* Direct Language Selection Surface — Immediately Visible on Load */}
      <section
        aria-label={t.onboardLangTitle}
        className="flex-1 min-h-0 px-5 pt-4 pb-5 flex flex-col justify-between overflow-y-auto gt-no-scrollbar"
      >
        <div>
          <h2 className="text-xl font-extrabold text-[var(--ink)] leading-tight m-0">
            {t.onboardLangTitle}
          </h2>
          <p className="text-xs font-semibold text-[var(--muted)] mt-1 m-0">
            तुमची भाषा निवडा · अपनी भाषा चुनें · Choose your language
          </p>

          <div
            className="flex flex-col gap-3 mt-4"
            role="radiogroup"
            aria-label={t.onboardLangTitle}
          >
            {LANGUAGE_OPTIONS.map((opt) => {
              const isSelected = lang === opt.code;
              return (
                <button
                  key={opt.code}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => setLang(opt.code)}
                  className={`flex items-center justify-between px-4 min-h-[64px] text-left transition-all ${
                    isSelected
                      ? 'gt-card-selected'
                      : 'gt-card-compact hover:bg-[var(--track)]'
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className={`w-11 h-11 rounded-[13px] flex items-center justify-center text-base font-extrabold shrink-0 ${opt.badgeStyle}`}
                    >
                      {opt.badge}
                    </span>
                    <div className="min-w-0">
                      <div className="text-base font-extrabold text-[var(--ink)] leading-tight">
                        {opt.primary}
                      </div>
                      <div className="text-xs font-semibold text-[var(--muted)] mt-0.5 truncate">
                        {opt.secondary}
                      </div>
                    </div>
                  </div>

                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center border shrink-0 transition-colors ${
                      isSelected
                        ? 'bg-[var(--pink)] border-[var(--pink)] text-[var(--white)]'
                        : 'bg-[var(--white)] border-[var(--line)]'
                    }`}
                  >
                    {isSelected && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-4 shrink-0">
          <button
            type="button"
            onClick={() => handleSelectLanguageAndContinue()}
            className="gt-btn gt-btn-pink w-full text-base min-h-[54px]"
          >
            <span>
              {lang === 'mr' ? 'सुरू करा' : lang === 'hi' ? 'शुरू करें' : t.onboardStartBtn}
            </span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>
    </div>
  );
};
