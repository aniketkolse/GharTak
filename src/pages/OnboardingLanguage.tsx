import React from 'react';
import { Check, ArrowRight } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Lang } from '../data/i18n';
import { TakuMascot } from '../components/TakuMascot';

const ONBOARD_COPY: Record<
  Lang,
  {
    brandTitle: string;
    brandSub: string;
    skipBtn: string;
    networkLabel: string;
    hubLabel: string;
    corridors: Array<{
      id: 'aqua' | 'purple' | 'pink';
      name: string;
      from: string;
      to: string;
      colorVar: string;
    }>;
    langTitle: string;
    langSubtitle: string;
    startBtn: string;
    options: Array<{
      code: Lang;
      primary: string;
      secondary: string;
      badge: string;
      badgeStyle: string;
    }>;
  }
> = {
  en: {
    brandTitle: 'GharTak',
    brandSub: 'Metro gets you to the station. GharTak gets you home.',
    skipBtn: 'Skip',
    networkLabel: 'Pune Metro & PMPML Network',
    hubLabel: 'District Court Hub',
    corridors: [
      {
        id: 'aqua',
        name: 'Blue Line (Aqua)',
        from: 'Vanaz',
        to: 'Ramwadi',
        colorVar: 'var(--aqua-line)',
      },
      {
        id: 'purple',
        name: 'Purple Line',
        from: 'PCMC',
        to: 'Swargate',
        colorVar: 'var(--violet)',
      },
      {
        id: 'pink',
        name: 'Pink Line',
        from: 'Hinjawadi (Maan)',
        to: 'District Court',
        colorVar: 'var(--pink-mid)',
      },
    ],
    langTitle: 'Choose your language',
    langSubtitle: 'Voice guidance, metro plans & signs adapt instantly.',
    startBtn: 'Start Journey',
    options: [
      {
        code: 'mr',
        primary: 'मराठी',
        secondary: 'Marathi · Complete app in Marathi',
        badge: 'म',
        badgeStyle: 'bg-[var(--pink)] text-[var(--white)]',
      },
      {
        code: 'hi',
        primary: 'हिंदी',
        secondary: 'Hindi · Complete app in Hindi',
        badge: 'हि',
        badgeStyle: 'bg-[var(--orange-soft)] text-[var(--orange-ink)]',
      },
      {
        code: 'en',
        primary: 'English',
        secondary: 'English · Complete app in English',
        badge: 'A',
        badgeStyle: 'bg-[var(--blue-soft)] text-[var(--blue)]',
      },
    ],
  },
  mr: {
    brandTitle: 'घरतक',
    brandSub: 'मेट्रो तुम्हाला स्थानकापर्यंत नेते. घरतक तुम्हाला घरापर्यंत.',
    skipBtn: 'वगळा',
    networkLabel: 'पुणे मेट्रो आणि पीएमपीएमएल नेटवर्क',
    hubLabel: 'जिल्हा न्यायालय संगम',
    corridors: [
      {
        id: 'aqua',
        name: 'निळी मार्गिका (अ‍ॅक्वा)',
        from: 'वनाझ',
        to: 'रामवाडी',
        colorVar: 'var(--aqua-line)',
      },
      {
        id: 'purple',
        name: 'जांभळी मार्गिका',
        from: 'पिंपरी-चिंचवड (PCMC)',
        to: 'स्वारगेट',
        colorVar: 'var(--violet)',
      },
      {
        id: 'pink',
        name: 'गुलाबी मार्गिका',
        from: 'हिंजवडी (माण)',
        to: 'जिल्हा न्यायालय',
        colorVar: 'var(--pink-mid)',
      },
    ],
    langTitle: 'तुमची भाषा निवडा',
    langSubtitle: 'आवाज मार्गदर्शन, मेट्रो मार्ग आणि फलक पूर्णपणे मराठीत दिसतील.',
    startBtn: 'प्रवास सुरू करा',
    options: [
      {
        code: 'mr',
        primary: 'मराठी',
        secondary: 'संपूर्ण अ‍ॅप आणि मार्गदर्शन मराठीत',
        badge: 'म',
        badgeStyle: 'bg-[var(--pink)] text-[var(--white)]',
      },
      {
        code: 'hi',
        primary: 'हिंदी',
        secondary: 'संपूर्ण अ‍ॅप हिंदी भाषेत',
        badge: 'हि',
        badgeStyle: 'bg-[var(--orange-soft)] text-[var(--orange-ink)]',
      },
      {
        code: 'en',
        primary: 'इंग्रजी (English)',
        secondary: 'संपूर्ण अ‍ॅप इंग्रजी भाषेत',
        badge: 'A',
        badgeStyle: 'bg-[var(--blue-soft)] text-[var(--blue)]',
      },
    ],
  },
  hi: {
    brandTitle: 'घरतक',
    brandSub: 'मेट्रो आपको स्टेशन तक ले जाती है। घरतक आपको घर तक।',
    skipBtn: 'छोड़ें',
    networkLabel: 'पुणे मेट्रो और पीएमपीएमएल नेटवर्क',
    hubLabel: 'जिला न्यायालय संगम',
    corridors: [
      {
        id: 'aqua',
        name: 'नीली लाइन (एक्वा)',
        from: 'वनाज',
        to: 'रामवाड़ी',
        colorVar: 'var(--aqua-line)',
      },
      {
        id: 'purple',
        name: 'बैंगनी लाइन',
        from: 'पीसीएमसी',
        to: 'स्वारगेट',
        colorVar: 'var(--violet)',
      },
      {
        id: 'pink',
        name: 'गुलाबी लाइन',
        from: 'हिंजवडी (माण)',
        to: 'जिला न्यायालय',
        colorVar: 'var(--pink-mid)',
      },
    ],
    langTitle: 'अपनी भाषा चुनें',
    langSubtitle: 'वॉइस गाइड, मेट्रो प्लान और साइनबोर्ड पूरी तरह हिंदी में दिखेंगे।',
    startBtn: 'यात्रा शुरू करें',
    options: [
      {
        code: 'mr',
        primary: 'मराठी',
        secondary: 'पूरा ऐप मराठी भाषा में',
        badge: 'म',
        badgeStyle: 'bg-[var(--pink)] text-[var(--white)]',
      },
      {
        code: 'hi',
        primary: 'हिंदी',
        secondary: 'पूरा ऐप और मार्गदर्शन हिंदी में',
        badge: 'हि',
        badgeStyle: 'bg-[var(--orange-soft)] text-[var(--orange-ink)]',
      },
      {
        code: 'en',
        primary: 'अंग्रेज़ी (English)',
        secondary: 'पूरा ऐप अंग्रेज़ी भाषा में',
        badge: 'A',
        badgeStyle: 'bg-[var(--blue-soft)] text-[var(--blue)]',
      },
    ],
  },
};

export const OnboardingLanguage: React.FC = () => {
  const { lang, setLang, navigate, completeOnboarding } = useApp();
  const copy = ONBOARD_COPY[lang];

  const handleContinue = () => {
    completeOnboarding();
    navigate('/');
  };

  return (
    <div className="h-full min-h-0 flex flex-col bg-[var(--cream)] overflow-hidden relative">
      {/* Clean Minimal Dark Transit Header with 3-Line Pune Metro Schematic */}
      <header className="gt-navy-header relative px-5 pt-4 pb-5 shrink-0 overflow-hidden">
        {/* Subtle minimal ambient circles inspired by Purple, Pink & Blue Aqua */}
        <div
          aria-hidden="true"
          className="absolute -top-12 -right-10 w-36 h-36 rounded-full bg-[var(--violet)] opacity-16 pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute -bottom-14 -left-10 w-36 h-36 rounded-full bg-[var(--aqua-line)] opacity-14 pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute top-12 right-16 w-20 h-20 rounded-full bg-[var(--pink-mid)] opacity-12 pointer-events-none"
        />

        {/* Top Row: Brand Identity & Localized Skip */}
        <div className="relative z-10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="gt-float-slow shrink-0">
              <TakuMascot
                variant="pink-happy"
                size="xs"
                className="w-9 h-9 drop-shadow-sm"
              />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-extrabold text-[var(--white)] leading-tight m-0 truncate">
                {copy.brandTitle}
              </h1>
              <p className="text-[11px] font-semibold text-[var(--navy-muted)] leading-snug m-0 truncate">
                {copy.networkLabel}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleContinue}
            className="min-h-[38px] px-3.5 rounded-full bg-[var(--white)]/12 hover:bg-[var(--white)]/22 text-[var(--white)] text-xs font-bold transition-colors shrink-0"
          >
            {copy.skipBtn}
          </button>
        </div>

        <p className="relative z-10 text-xs font-semibold text-[var(--navy-muted)] leading-snug mt-3 m-0">
          {copy.brandSub}
        </p>

        {/* Clean 3-Line Pune Metro Network Diagram */}
        <div className="relative z-10 mt-3.5 rounded-[16px] bg-[var(--navy-surface)]/85 border border-[var(--navy-line)] px-3.5 py-3">
          {/* Sleek Pune Metro Train Illustration */}
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[var(--navy-muted)]">
              {copy.hubLabel}
            </span>
            <div className="gt-train-glide shrink-0" aria-hidden="true">
              <svg width="108" height="20" viewBox="0 0 108 20" fill="none">
                <rect x="2" y="3" width="46" height="13" rx="4.5" fill="var(--white)" stroke="var(--ink)" strokeWidth="1.4" />
                <rect x="4" y="13" width="42" height="2" rx="1" fill="var(--aqua-line)" />
                <rect x="7" y="6" width="6.5" height="4.5" rx="1.2" fill="var(--navy)" />
                <rect x="16.5" y="6" width="6.5" height="4.5" rx="1.2" fill="var(--navy)" />
                <rect x="26" y="6" width="6.5" height="4.5" rx="1.2" fill="var(--navy)" />
                <rect x="35.5" y="6" width="6.5" height="4.5" rx="1.2" fill="var(--navy)" />
                <line x1="48" y1="10" x2="53" y2="10" stroke="var(--navy-muted)" strokeWidth="2" />
                <rect x="53" y="3" width="51" height="13" rx="5.5" fill="var(--white)" stroke="var(--ink)" strokeWidth="1.4" />
                <rect x="55" y="13" width="46" height="2" rx="1" fill="var(--pink-mid)" />
                <rect x="58" y="6" width="6.5" height="4.5" rx="1.2" fill="var(--navy)" />
                <rect x="67.5" y="6" width="6.5" height="4.5" rx="1.2" fill="var(--navy)" />
                <rect x="77" y="6" width="6.5" height="4.5" rx="1.2" fill="var(--navy)" />
                <path d="M89 6 H96 C99 6 101 8 101 10.5 H89 Z" fill="var(--navy)" />
                <circle cx="99" cy="12" r="1.6" fill="var(--yellow)" />
              </svg>
            </div>
          </div>

          {/* 3-Corridor Schematic Rows */}
          <div className="flex flex-col gap-2">
            {copy.corridors.map((line) => (
              <div key={line.id} className="flex items-center gap-2.5 text-[11px]">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: line.colorVar }}
                />
                <span className="font-extrabold text-[var(--white)] shrink-0 min-w-[102px]">
                  {line.name}
                </span>
                <div className="flex-1 flex items-center gap-1.5 min-w-0">
                  <span className="text-[10.5px] font-bold text-[var(--navy-muted)] truncate">
                    {line.from}
                  </span>
                  <span
                    className="flex-1 h-[2.5px] rounded-full min-w-[14px]"
                    style={{ backgroundColor: line.colorVar }}
                  />
                  <span className="text-[10.5px] font-bold text-[var(--white)] truncate">
                    {line.to}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </header>

      {/* Direct Language Selection Surface — 100% Localized on Selection */}
      <section
        aria-label={copy.langTitle}
        className="flex-1 min-h-0 px-5 pt-4 pb-5 flex flex-col justify-between overflow-y-auto gt-no-scrollbar"
      >
        <div>
          <h2 className="text-xl font-extrabold text-[var(--ink)] leading-tight m-0">
            {copy.langTitle}
          </h2>
          <p className="text-xs font-semibold text-[var(--muted)] mt-1 m-0 leading-snug">
            {copy.langSubtitle}
          </p>

          <div
            className="flex flex-col gap-2.5 mt-4"
            role="radiogroup"
            aria-label={copy.langTitle}
          >
            {copy.options.map((opt) => {
              const isSelected = lang === opt.code;
              return (
                <button
                  key={opt.code}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => setLang(opt.code)}
                  className={`flex items-center justify-between px-4 min-h-[62px] text-left transition-all ${
                    isSelected
                      ? 'gt-card-selected'
                      : 'gt-card-compact hover:bg-[var(--track)]'
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className={`w-10 h-10 rounded-[12px] flex items-center justify-center text-base font-extrabold shrink-0 ${opt.badgeStyle}`}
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
            onClick={handleContinue}
            className="gt-btn gt-btn-pink w-full text-base min-h-[54px]"
          >
            <span>{copy.startBtn}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>
    </div>
  );
};
