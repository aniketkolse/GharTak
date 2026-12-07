import React, { useEffect, useState } from 'react';
import { FileEdit, MapPin, Sparkles, Star, Award, CheckCircle2 } from 'lucide-react';
import confetti from 'canvas-confetti';
import { useApp } from '../context/AppContext';
import { TakuMascot } from '../components/TakuMascot';
import { getHelperLevel } from '../lib/helperLevel';
import { safeFetchJson } from '../lib/api';
import { readTokenColor } from '../lib/tokens';

export const ReportThanks: React.FC = () => {
  const {
    lang,
    t,
    navigate,
    lastSubmittedReport,
    nearestStation,
    helperPoints,
    openComplaintDrafter,
    showToast,
  } = useApp();

  const [secondsLeft, setSecondsLeft] = useState<number>(() => {
    if (lastSubmittedReport?.expiresAtMs) {
      return Math.max(60, Math.round((lastSubmittedReport.expiresAtMs - Date.now()) / 1000));
    }
    return 29 * 60 + 58;
  });
  const [drafting, setDrafting] = useState(false);

  useEffect(() => {
    try {
      confetti({
        particleCount: 40,
        spread: 60,
        origin: { y: 0.35 },
        colors: [
          readTokenColor('--color-gold-badge') || 'currentColor',
          readTokenColor('--color-metro-pink') || 'currentColor',
          readTokenColor('--color-card') || 'currentColor',
        ].filter((c) => c !== 'currentColor'),
      });
    } catch {
      // ignore
    }

    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');
  const levelInfo = getHelperLevel(helperPoints, lang);

  const stationName =
    lastSubmittedReport?.stationName ||
    nearestStation?.name[lang] ||
    nearestStation?.name.en ||
    'your Metro station';
  const stationId = lastSubmittedReport?.stationId || nearestStation?.id || '';
  const exitName = lastSubmittedReport?.exit || 'Exit 1';
  const problemType = lastSubmittedReport?.problemType || 'NO_AUTOS';
  const confirmationCount = lastSubmittedReport?.confirmations || 1;

  const handleOpenComplaint = async () => {
    setDrafting(true);
    try {
      await safeFetchJson('/api/complaint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stationId,
          station: stationName,
          exit: exitName,
          problemType,
          count: confirmationCount,
          lang,
        }),
      });
      openComplaintDrafter({
        stationId,
        station: stationName,
        exit: exitName,
        problemType,
        count: confirmationCount,
        summary: lastSubmittedReport?.summary,
      });
    } catch {
      showToast('Opening civic letter editor…');
      openComplaintDrafter({
        stationId,
        station: stationName,
        exit: exitName,
        problemType,
        count: confirmationCount,
      });
    } finally {
      setDrafting(false);
    }
  };

  return (
    <div className="h-full min-h-0 gt-page flex flex-col">
      <div className="gt-scroll-body gt-no-scrollbar px-4 pt-4 pb-3 flex flex-col gap-3.5 lg:max-w-[900px] lg:mx-auto lg:w-full lg:px-8 lg:py-7 lg:gap-4">
        {/* Restrained Celebration Card */}
        <section className="gt-green-hero-surface rounded-[24px] p-5 flex flex-col items-center text-center shadow-[var(--shadow-hard)]">
          <div className="w-24 h-24 rounded-full bg-[var(--white)]/15 border border-[var(--white)]/35 flex items-center justify-center mb-2">
            <TakuMascot variant="pink-happy" size="md" />
          </div>
          <h1 className="text-2xl font-extrabold leading-tight">{t.reportThankYouBanner}</h1>
          <p className="text-xs font-bold opacity-95 mt-1 max-w-[290px] leading-snug">
            {t.reportSuccessMsg}
          </p>
        </section>

        {/* Live Timer Card */}
        <section className="gt-card p-3.5 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-10 h-10 rounded-[12px] bg-[var(--orange-soft)] text-[var(--orange-ink)] flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-[var(--ink)] leading-tight">
                Your report is live
              </div>
              <div className="text-[11px] font-semibold text-[var(--muted)] truncate mt-0.5">
                Riders near {stationName} see it now
              </div>
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-base font-extrabold text-[var(--red)] gt-mono leading-none">
              {mins}:{secs}
            </div>
            <div className="text-[11px] font-bold text-[var(--muted)] mt-0.5">left</div>
          </div>
        </section>

        {/* Real Helper Stats */}
        <section className="grid grid-cols-3 gap-2">
          <div className="gt-card-yellow p-3 flex flex-col justify-between">
            <Star className="w-4 h-4 text-[var(--orange-ink)]" />
            <div className="mt-2">
              <div className="text-lg font-extrabold text-[var(--ink)] gt-num leading-none">+10</div>
              <div className="text-[11px] font-bold text-[var(--ink)] mt-0.5 leading-tight">
                {t.pointsUnit}
              </div>
              <div className="text-[9.5px] font-semibold text-[var(--muted)] mt-0.5 leading-tight">
                {lang === 'mr' ? 'या अहवालासाठी' : lang === 'hi' ? 'इस रिपोर्ट के लिए' : 'for this report'}
              </div>
            </div>
          </div>

          <div className="gt-card-compact p-3 flex flex-col justify-between">
            <CheckCircle2 className="w-4 h-4 text-[var(--green)]" />
            <div className="mt-2">
              <div className="text-lg font-extrabold text-[var(--ink)] gt-num leading-none">
                {helperPoints}
              </div>
              <div className="text-[11px] font-bold text-[var(--muted)] mt-0.5 leading-tight">
                {lang === 'mr' ? 'एकूण गुण' : lang === 'hi' ? 'कुल अंक' : 'total points'}
              </div>
            </div>
          </div>

          <div className="gt-card-compact p-3 flex flex-col justify-between">
            <Award className="w-4 h-4 text-[var(--violet)]" />
            <div className="mt-2">
              <div className="text-xs font-extrabold text-[var(--ink)] leading-tight truncate">
                {levelInfo.level}
              </div>
              <div className="mt-1.5 h-2 rounded-full bg-[var(--track)] overflow-hidden">
                <div
                  className="h-full bg-[var(--violet)] rounded-full transition-[width] duration-500"
                  style={{ width: `${levelInfo.progressPct}%` }}
                />
              </div>
            </div>
          </div>
        </section>

        {/* View all my reports & points */}
        <button
          type="button"
          onClick={() => navigate('/settings')}
          className="gt-btn gt-btn-secondary w-full text-xs font-extrabold"
        >
          <Award className="w-4 h-4 text-[var(--violet)]" />
          <span>
            {lang === 'mr'
              ? 'तुमचे अहवाल आणि गुण पहा'
              : lang === 'hi'
                ? 'अपनी रिपोर्ट्स और अंक देखें'
                : 'See your reports & points'}
          </span>
        </button>

        {/* Escalate Letter Card */}
        <section className="gt-card-dark p-4">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[var(--yellow)]">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Send to Officials</span>
          </div>
          <p className="text-xs font-semibold mt-1.5 leading-snug text-[var(--white)]/90">
            Want to tell Pune Metro &amp; PMPML directly in your own words?
          </p>
          <button
            type="button"
            onClick={() => void handleOpenComplaint()}
            disabled={drafting}
            className="gt-btn gt-btn-secondary w-full mt-3 text-xs font-extrabold"
          >
            <FileEdit className="w-4 h-4 text-[var(--pink)]" />
            <span>{drafting ? 'Drafting…' : t.draftComplaintBtn}</span>
          </button>
        </section>
      </div>

      {/* Sticky Footer */}
      <footer className="shrink-0 bg-[var(--white)] border-t border-[var(--line)] px-4 py-2.5 lg:px-8 lg:py-3.5 grid grid-cols-2 gap-2.5 lg:flex lg:justify-end lg:gap-3">
        <button
          type="button"
          onClick={() => navigate('/map')}
          className="gt-btn gt-btn-secondary text-xs font-extrabold lg:w-[220px]"
        >
          <MapPin className="w-4 h-4 text-[var(--pink)]" />
          <span>{t.navLiveMap}</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="gt-btn gt-btn-pink text-xs font-extrabold lg:w-[220px]"
        >
          <span>Done</span>
        </button>
      </footer>
    </div>
  );
};
