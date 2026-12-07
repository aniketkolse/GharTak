import React from 'react';
import { Check, ArrowRight } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Lang } from '../data/i18n';
import { TakuMascot } from '../components/TakuMascot';

const ONBOARD_COPY: Record<
  Lang,
  {
    greetPrimary: string;
    greetSecondary: string;
    takuIntro: string;
    stations: string[];
    langTitle: string;
    langSubtitle: string;
    continueBtn: string;
    footerNote: string;
  }
> = {
  mr: {
    greetPrimary: 'नमस्कार!',
    greetSecondary: 'नमस्ते! · Hello!',
    takuIntro: 'मी टाकू आहे. मी तुम्हाला घरापर्यंत नेतो.',
    stations: ['माण', 'हिंजवडी', 'वाकड', 'बालेवाडी', 'शिवाजीनगर'],
    langTitle: 'तुमची भाषा निवडा',
    langSubtitle: 'Pick your language · अपनी भाषा चुनें',
    continueBtn: 'पुढे चला · Continue',
    footerNote: 'लॉगिन नाही · फोन नंबर नाही · कधीही भाषा बदला',
  },
  hi: {
    greetPrimary: 'नमस्ते!',
    greetSecondary: 'नमस्कार! · Hello!',
    takuIntro: 'मैं टाकू हूँ। मैं आपको घर तक पहुँचाऊँगा।',
    stations: ['माण', 'हिंजवडी', 'वाकड', 'बालेवाड़ी', 'शिवाजीनगर'],
    langTitle: 'अपनी भाषा चुनें',
    langSubtitle: 'Pick your language · तुमची भाषा निवडा',
    continueBtn: 'आगे बढ़ें · Continue',
    footerNote: 'कोई साइन-अप नहीं · फ़ोन नंबर नहीं · कभी भी बदलें',
  },
  en: {
    greetPrimary: 'नमस्कार!',
    greetSecondary: 'नमस्ते! · Hello!',
    takuIntro: "I'm Taku. I'll get you home.",
    stations: ['Maan', 'Hinjawadi', 'Wakad', 'Balewadi', 'Shivajinagar'],
    langTitle: 'Pick your language',
    langSubtitle: 'तुमची भाषा निवडा · अपनी भाषा चुनें',
    continueBtn: 'पुढे चला · Continue',
    footerNote: 'No sign-up · No phone number · Change any time',
  },
};

const LANGUAGE_OPTIONS: Array<{
  code: Lang;
  primary: string;
  secondary: string;
  badge: string;
  badgeClass: string;
}> = [
  {
    code: 'mr',
    primary: 'मराठी',
    secondary: 'Marathi',
    badge: 'म',
    badgeClass: 'bg-[var(--pink)] text-[var(--white)]',
  },
  {
    code: 'hi',
    primary: 'हिंदी',
    secondary: 'Hindi',
    badge: 'हि',
    badgeClass: 'bg-[var(--orange-soft)] text-[var(--orange-ink)]',
  },
  {
    code: 'en',
    primary: 'English',
    secondary: 'English',
    badge: 'A',
    badgeClass: 'bg-[var(--blue-soft)] text-[var(--blue)]',
  },
];

export const OnboardingLanguage: React.FC = () => {
  const { lang, setLang, navigate, completeOnboarding } = useApp();
  const copy = ONBOARD_COPY[lang];

  const handleContinue = () => {
    completeOnboarding();
    navigate('/');
  };

  return (
    <div className="h-full min-h-0 flex flex-col bg-[var(--cream)] overflow-hidden relative lg:grid lg:grid-cols-[46%_54%]">
      {/* Top Pink Hero — Mockup Layout Harmonized with GharTak Luxury Civic UI */}
      <header className="gt-pink-hero-surface relative pt-6 pb-5 lg:pt-12 lg:pb-10 shrink-0 overflow-hidden select-none lg:h-full lg:flex lg:flex-col lg:justify-center">
        {/* Soft Ambient Circular Accents (matching Home & Luxury Design Language) */}
        <div
          aria-hidden="true"
          className="absolute -left-14 top-2 w-[224px] h-[224px] rounded-full bg-[var(--white)]/12 pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute -right-14 -bottom-16 w-[230px] h-[230px] rounded-full bg-[var(--white)]/14 pointer-events-none"
        />

        {/* Greeting Card + Floating Tilted White Taku Mascot + Gliding Metro */}
        <div className="relative z-10 px-5 lg:px-10 xl:px-12">
          {/* Sleek Elevated White Greeting Card (soft luxury shadow & hairline border) */}
          <div className="ml-auto w-[64%] max-w-[262px] lg:max-w-[340px] bg-[var(--white)] rounded-[20px] border border-[var(--white)]/80 shadow-[var(--shadow-hard)] px-4 py-3 lg:px-5 lg:py-4">
            <div className="flex items-center gap-1.5 text-[21px] font-extrabold text-[var(--ink)] leading-tight tracking-tight">
              <span>{copy.greetPrimary}</span>
              <span role="img" aria-label="Namaste" className="text-[19px] leading-none">
                🙏
              </span>
            </div>
            <div className="text-[13px] font-bold text-[var(--pink)] mt-1 leading-snug">
              {copy.greetSecondary}
            </div>
            <p className="text-[12px] font-semibold text-[var(--muted)] mt-1 mb-0 leading-snug">
              {copy.takuIntro}
            </p>
          </div>

          {/* Left Floating White Taku Mascot + Gliding 2-Car Pune Metro Train */}
          <div className="-mt-9 pl-2 flex items-end justify-between">
            <div className="gt-float-slow shrink-0">
              <TakuMascot
                variant="white"
                size="lg"
                className="w-[106px] h-[110px] -rotate-6 drop-shadow-[0_10px_18px_rgba(22,22,34,0.18)]"
              />
            </div>

            <div className="gt-train-glide flex items-end pb-0.5 pr-0.5 shrink-0" aria-hidden="true">
              <svg
                width="192"
                height="42"
                viewBox="0 0 212 46"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                {/* Crisp Motion Streaks Behind Train */}
                <rect x="6" y="18" width="16" height="3" rx="1.5" fill="var(--white)" fillOpacity="0.8" />
                <rect x="11" y="25" width="12" height="3" rx="1.5" fill="var(--white)" fillOpacity="0.72" />
                <rect x="6" y="32" width="16" height="3" rx="1.5" fill="var(--white)" fillOpacity="0.8" />

                {/* Rear Metro Coach */}
                <rect
                  x="29"
                  y="14"
                  width="76"
                  height="25"
                  rx="8"
                  fill="var(--white)"
                  stroke="var(--ink)"
                  strokeWidth="2.2"
                />
                <path
                  d="M30.2 31.2H103.8V33C103.8 35.8 101.5 37.8 98.7 37.8H35.3C32.5 37.8 30.2 35.8 30.2 33V31.2Z"
                  fill="var(--pink)"
                />
                <rect x="36" y="19" width="12" height="8.5" rx="2.5" fill="var(--pink-soft)" stroke="var(--ink)" strokeWidth="1.5" />
                <rect x="52" y="19" width="12" height="8.5" rx="2.5" fill="var(--pink-soft)" stroke="var(--ink)" strokeWidth="1.5" />
                <rect x="68" y="19" width="12" height="8.5" rx="2.5" fill="var(--pink-soft)" stroke="var(--ink)" strokeWidth="1.5" />
                <rect x="84" y="19" width="12" height="8.5" rx="2.5" fill="var(--pink-soft)" stroke="var(--ink)" strokeWidth="1.5" />

                {/* Coupler */}
                <rect x="105" y="24" width="8" height="6.5" rx="1.5" fill="var(--slate)" />

                {/* Lead Aerodynamic Nose Coach */}
                <path
                  d="M113 14H186C196 14 205 21 205 30V31C205 35.4 201.4 39 197 39H121C116.6 39 113 35.4 113 31V14Z"
                  fill="var(--white)"
                  stroke="var(--ink)"
                  strokeWidth="2.2"
                />
                <path
                  d="M114.2 31.2H203.7V31.6C203.7 35.1 200.7 37.8 197 37.8H121C117.3 37.8 114.2 35.1 114.2 31.6V31.2Z"
                  fill="var(--pink)"
                />
                <rect x="120" y="19" width="13" height="8.5" rx="2.5" fill="var(--pink-soft)" stroke="var(--ink)" strokeWidth="1.5" />
                <rect x="137" y="19" width="13" height="8.5" rx="2.5" fill="var(--pink-soft)" stroke="var(--ink)" strokeWidth="1.5" />
                <rect x="154" y="19" width="13" height="8.5" rx="2.5" fill="var(--pink-soft)" stroke="var(--ink)" strokeWidth="1.5" />
                <path
                  d="M172 19H187C192 19 196.5 22.5 198 27.5H172V19Z"
                  fill="var(--aqua-line-soft)"
                  stroke="var(--ink)"
                  strokeWidth="1.5"
                />
                <circle cx="195" cy="31" r="2.8" fill="var(--yellow)" stroke="var(--ink)" strokeWidth="1.4" />

                {/* Wheels Resting on Track */}
                <circle cx="44" cy="41.5" r="3" fill="var(--ink)" />
                <circle cx="90" cy="41.5" r="3" fill="var(--ink)" />
                <circle cx="129" cy="41.5" r="3" fill="var(--ink)" />
                <circle cx="184" cy="41.5" r="3" fill="var(--ink)" />
              </svg>
            </div>
          </div>
        </div>

        {/* Sleek Straight Metro Track Line + Crisp White Station Dots & Labels */}
        <div className="relative z-10 -mt-1.5">
          <div className="relative w-full h-[4px] bg-[var(--ink)]/75">
            <div className="grid grid-cols-5 px-3 absolute inset-x-0 -top-[2.5px]">
              {copy.stations.map((station) => (
                <div key={station} className="flex justify-center">
                  <span className="w-[9px] h-[9px] rounded-full bg-[var(--white)] border border-[var(--ink)]/60 shadow-sm" />
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-5 px-3 pt-2.5 text-center">
            {copy.stations.map((station) => (
              <span
                key={station}
                className="text-[11px] font-bold text-[var(--white)] leading-tight truncate px-0.5 tracking-wide"
              >
                {station}
              </span>
            ))}
          </div>
        </div>

        {/* Signature Pune 3-Corridor Precision Strip (consistent with Home header) */}
        <div
          aria-hidden="true"
          className="absolute bottom-0 inset-x-0 h-[3px] grid grid-cols-3 pointer-events-none"
        >
          <span className="bg-[var(--violet)]" />
          <span className="bg-[var(--pink-deep)]" />
          <span className="bg-[var(--aqua-line)]" />
        </div>
      </header>

      {/* Bottom Luxury Cream Sheet (Unified with GharTak App Surfaces) */}
      <section
        aria-label={copy.langTitle}
        className="flex-1 min-h-0 px-5 pt-5 pb-4 flex flex-col justify-between overflow-y-auto gt-no-scrollbar lg:px-12 lg:py-10 xl:px-16"
      >
        <div className="lg:mx-auto lg:w-full lg:max-w-[640px]">
          <h1 className="text-[24px] lg:text-[30px] font-extrabold text-[var(--ink)] leading-tight tracking-tight m-0">
            {copy.langTitle}
          </h1>
          <p className="text-[13px] font-semibold text-[var(--muted)] mt-1 mb-0 leading-snug">
            {copy.langSubtitle}
          </p>

          <div
            className="flex flex-col gap-2.5 mt-4"
            role="radiogroup"
            aria-label={copy.langTitle}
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
                  className={`w-full min-h-[64px] px-4 py-2.5 flex items-center justify-between text-left transition-all active:scale-[0.99] ${
                    isSelected
                      ? 'gt-card-selected'
                      : 'gt-card-compact hover:bg-[var(--track)]/55'
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className={`w-11 h-11 rounded-[12px] flex items-center justify-center text-[17px] font-extrabold shrink-0 ${opt.badgeClass}`}
                    >
                      {opt.badge}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[16px] font-extrabold text-[var(--ink)] leading-tight">
                        {opt.primary}
                      </div>
                      <div className="text-[12px] font-semibold text-[var(--muted)] mt-0.5 leading-tight">
                        {opt.secondary}
                      </div>
                    </div>
                  </div>

                  <span
                    className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-all ${
                      isSelected
                        ? 'bg-[var(--pink)] text-[var(--white)] shadow-sm'
                        : 'bg-[var(--white)] border border-[var(--line)]'
                    }`}
                  >
                    {isSelected && <Check className="w-4 h-4" strokeWidth={3} />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-4 shrink-0 lg:mx-auto lg:w-full lg:max-w-[640px]">
          <button
            type="button"
            onClick={handleContinue}
            className="gt-btn gt-btn-pink w-full lg:max-w-[520px] min-h-[54px] rounded-[16px] text-[16px] font-extrabold"
          >
            <span>{copy.continueBtn}</span>
            <ArrowRight className="w-5 h-5" strokeWidth={2.5} />
          </button>

          <p className="text-[11.5px] font-semibold text-[var(--muted)] text-center mt-3 mb-0 leading-snug">
            {copy.footerNote}
          </p>
        </div>
      </section>
    </div>
  );
};
