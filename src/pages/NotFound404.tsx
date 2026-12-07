import React from 'react';
import { House, Navigation, TrainFront } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { TakuMascot } from '../components/TakuMascot';

export const NotFound404: React.FC = () => {
  const { lang, navigate } = useApp();

  const title =
    lang === 'mr'
      ? 'हा मार्ग सापडला नाही'
      : lang === 'hi'
        ? 'यह रास्ता नहीं मिला'
        : 'Route Not Found';

  const subtitle =
    lang === 'mr'
      ? 'तुम्ही शोधत असलेले पान किंवा स्थानक सध्या घरतक वर उपलब्ध नाही. होम वर जा किंवा नवीन प्रवास आखा.'
      : lang === 'hi'
        ? 'आप जो पेज या स्टेशन खोज रहे हैं वह GharTak पर नहीं मिला। होम पर जाएं या नई यात्रा प्लान करें।'
        : 'This page or station link is not on the GharTak map. Head back home or plan a fresh Pune Metro + Bus trip.';

  const homeLabel =
    lang === 'mr' ? 'होम वर जा' : lang === 'hi' ? 'होम पर जाएं' : 'Go Home';

  const planLabel =
    lang === 'mr' ? 'प्रवास आखा' : lang === 'hi' ? 'यात्रा प्लान करें' : 'Plan a Trip';

  return (
    <div className="h-full min-h-0 gt-page flex items-center justify-center p-4 lg:p-8">
      <section
        aria-labelledby="gt-404-heading"
        className="gt-card bg-[var(--white)] border border-[var(--line)] overflow-hidden w-full max-w-[360px] lg:max-w-[520px]"
      >
        {/* Soft 3-line Pune Metro corridor accent bar */}
        <div aria-hidden="true" className="grid grid-cols-3 h-1.5 w-full">
          <span className="bg-[var(--violet)]" />
          <span className="bg-[var(--aqua-line)]" />
          <span className="bg-[var(--pink)]" />
        </div>

        <div className="p-5 lg:p-8 flex flex-col items-center text-center gap-3.5">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--cream)] border border-[var(--line)] text-[11px] font-extrabold text-[var(--muted)] uppercase tracking-wider gt-num">
            <TrainFront className="w-3.5 h-3.5 text-[var(--pink)]" aria-hidden="true" />
            <span>404 · Pune Metro</span>
          </div>

          <div className="gt-float-slow my-1">
            <TakuMascot variant="pink-happy" size="md" />
          </div>

          <div className="space-y-1.5">
            <h1
              id="gt-404-heading"
              className="text-[20px] lg:text-[24px] font-extrabold text-[var(--ink)] leading-tight"
            >
              {title}
            </h1>
            <p className="text-xs font-medium text-[var(--muted)] leading-relaxed">
              {subtitle}
            </p>
          </div>

          <div className="w-full flex flex-col lg:flex-row gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="gt-btn gt-btn-pink w-full text-sm font-extrabold"
            >
              <House className="w-4 h-4" aria-hidden="true" />
              <span>{homeLabel}</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/plan')}
              className="gt-btn gt-btn-secondary w-full text-sm font-extrabold"
            >
              <Navigation className="w-4 h-4" aria-hidden="true" />
              <span>{planLabel}</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
