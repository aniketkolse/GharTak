import React, { useState } from 'react';
import {
  ArrowLeft,
  ThumbsUp,
  X,
  Volume2,
  Share2,
  Bus,
  ArrowRight,
  MessageSquareText,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { speakWithGeminiOrBrowser } from '../lib/audio';
import { TakuMascot } from '../components/TakuMascot';

export const TripArrived: React.FC = () => {
  const {
    lang,
    t,
    navigate,
    nearestStation,
    latestTripResult,
    liveReports,
    resolveReport,
    setMapFilter,
    setSelectedStationId,
    showToast,
    dispatchAppActions,
  } = useApp();
  const [driverModalOpen, setDriverModalOpen] = useState(false);

  const plan = latestTripResult?.plan;
  const structured = latestTripResult?.structuredPlan;
  const alightingId =
    structured?.metroLeg?.alightingStation?.id ||
    plan?.destination_station?.id ||
    nearestStation?.id ||
    '';
  const stationName =
    structured?.metroLeg?.alightingStation?.name ||
    plan?.destination_station?.name ||
    nearestStation?.name[lang] ||
    nearestStation?.name.en ||
    'your Metro station';
  const exitLabel =
    structured?.metroLeg?.recommendedExit?.label ||
    plan?.destination_station?.recommended_exit ||
    nearestStation?.exits[0] ||
    'Exit 1';
  const exitNumMatch = exitLabel.match(/\d+/);
  const exitNumber = exitNumMatch ? exitNumMatch[0] : '1';
  const destLabel = structured?.destination?.name || 'your destination';
  const fareInr =
    structured?.autoOption?.finalFareInr ?? plan?.fair_fare?.estimated_inr ?? 30;
  const distanceKm =
    structured?.autoOption?.distanceKm ?? plan?.fair_fare?.distance_km ?? 1.5;
  const topBus = structured?.pmpmlOption?.matches?.[0] ?? null;

  const marathiProofPhrase = `नमस्कार भाऊ! अधिकृत पुणे RTA मीटर प्रमाणे ${distanceKm} किमी साठी योग्य भाडे ₹${fareInr} आहे. कृपया मीटरने चला.`;

  const handleShareEta = async () => {
    const shareMsg = `GharTak Trip Update: Reached ${stationName} (${exitLabel}). Taking ${
      topBus ? `PMPML ${topBus.routeNumber}` : `auto (Fair RTA meter ₹${fareInr})`
    } to ${destLabel}.`;
    try {
      if (navigator.share) {
        await navigator.share({ text: shareMsg });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareMsg);
      }
      showToast('Trip update ready to share!');
    } catch {
      showToast('Copied trip ETA summary.');
    }
  };

  const handleAutosHereYes = () => {
    const activeNoAuto =
      liveReports.find((r) => alightingId && r.stationId === alightingId && r.problemType === 'NO_AUTOS') ||
      liveReports.find((r) => r.problemType === 'NO_AUTOS');
    if (activeNoAuto) {
      void resolveReport(activeNoAuto);
    }
    showToast(t.autosAvailableToast);
    navigate('/');
  };

  return (
    <div className="h-full min-h-0 gt-page flex flex-col">
      {/* Scrollable Arrival Content */}
      <div className="gt-scroll-body gt-no-scrollbar px-4 pt-3 pb-3 flex flex-col gap-3">
        <div className="flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider text-[var(--pink)]">
          <button
            type="button"
            onClick={() => navigate('/plan/result')}
            className="min-h-[36px] inline-flex items-center gap-1.5 text-[var(--ink)]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Trip Done</span>
          </button>
          <span className="text-[var(--ink)]">Arrived</span>
        </div>

        <div className="h-1.5 rounded-full bg-[var(--track)] overflow-hidden">
          <div className="h-full w-full bg-[var(--pink)]" />
        </div>

        {/* Pink Arrival Hero Card */}
        <section className="gt-pink-hero-surface rounded-[22px] shadow-[var(--shadow-hard-pink)] p-4">
          <h1 className="text-xl font-extrabold leading-tight">
            {lang === 'mr' ? 'तुम्ही पोहोचलात!' : lang === 'hi' ? 'आप पहुँच गए!' : "You've arrived!"}
          </h1>
          <div className="text-xs font-bold opacity-95 mt-0.5">{stationName}</div>

          <button
            type="button"
            onClick={() => showToast(`Take ${exitLabel} toward ${destLabel} (${distanceKm} km)`)}
            className="mt-3 w-full min-h-[48px] rounded-[14px] bg-[var(--white)] text-[var(--ink)] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left shadow-[var(--shadow-hard-small)]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-[10px] bg-[var(--orange-soft)] text-[var(--orange-ink)] text-sm font-extrabold flex items-center justify-center shrink-0 gt-num">
                {exitNumber}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-extrabold leading-tight">Take {exitLabel}</div>
                <div className="text-[11px] font-semibold text-[var(--muted)] truncate gt-num">
                  {destLabel} · {distanceKm} km
                </div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </section>

        {/* Fair Auto Fare Card */}
        <section className="gt-card p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--green)]">
              ₹ {t.fairFareHeading}
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-[var(--green-soft)] text-[var(--green)] text-[11px] font-extrabold">
              By meter
            </span>
          </div>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-extrabold text-[var(--ink)] gt-num">~₹{fareInr}</span>
            <span className="text-xs font-extrabold text-[var(--ink)] gt-num">
              for {distanceKm} km · don&apos;t pay more
            </span>
          </div>
          <p className="text-[11px] font-semibold text-[var(--muted)] mt-1 leading-snug gt-num">
            ₹30 first 1.5 km, then ₹20 per km. Night extra only 12–5 AM.
          </p>
        </section>

        {/* 2 Action Cards */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setDriverModalOpen(true)}
            className="gt-card-compact min-h-[76px] p-3 flex flex-col items-start justify-center text-left"
          >
            <MessageSquareText className="w-4 h-4 text-[var(--pink)] mb-1.5" />
            <div className="text-xs font-extrabold text-[var(--ink)] leading-tight">
              Show driver the fare
            </div>
            <div className="text-[11px] font-semibold text-[var(--muted)] mt-0.5">
              Big text, in मराठी
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleShareEta()}
            className="gt-card-compact min-h-[76px] p-3 flex flex-col items-start justify-center text-left"
          >
            <Share2 className="w-4 h-4 text-[var(--blue)] mb-1.5" />
            <div className="text-xs font-extrabold text-[var(--ink)] leading-tight">
              Share trip with family
            </div>
            <div className="text-[11px] font-semibold text-[var(--muted)] mt-0.5">
              WhatsApp / Share
            </div>
          </button>
        </div>

        {/* Feeder Bus Link Row */}
        <button
          type="button"
          onClick={() => {
            setMapFilter('live-buses');
            if (alightingId) setSelectedStationId(alightingId);
            navigate('/map');
          }}
          className="min-h-[46px] rounded-[14px] bg-[var(--white)] border border-[var(--line)] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left"
        >
          <span className="inline-flex items-center gap-2 text-xs font-extrabold text-[var(--ink)] truncate">
            <Bus className="w-4 h-4 text-[var(--pink)] shrink-0" />
            <span className="truncate">
              {topBus
                ? `No auto? PMPML ${topBus.routeNumber} at ${topBus.boardingStopName}`
                : 'No auto? View live PMPML buses on map'}
            </span>
          </span>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </button>
      </div>

      {/* Docked White Bottom Sheet: 3-Sec Crowd Check */}
      <section className="gt-sheet px-4 pt-3 pb-3 flex flex-col gap-2.5 shrink-0">
        <div className="flex items-center gap-2.5">
          <TakuMascot variant="orange" size="xs" />
          <div className="min-w-0">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--orange-ink)]">
              Quick Question · 3 Sec
            </div>
            <div className="text-xs font-extrabold text-[var(--ink)] leading-snug">
              {t.autosHereQuestion} ({exitLabel})
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleAutosHereYes}
            className="gt-btn gt-btn-green text-xs font-extrabold"
          >
            <ThumbsUp className="w-4 h-4" />
            <span>हो · {t.yesLabel}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              dispatchAppActions([
                {
                  type: 'PREFILL_REPORT',
                  stationId: alightingId || undefined,
                  problemType: 'NO_AUTOS',
                  exit: exitLabel,
                },
              ]);
            }}
            className="gt-btn gt-btn-danger text-xs font-extrabold"
          >
            <X className="w-4 h-4" />
            <span>नाही · {t.noLabel}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => navigate('/')}
          className="min-h-[34px] text-xs font-bold text-[var(--muted)] text-center hover:underline"
        >
          Not sure · skip
        </button>
      </section>

      {/* High-Contrast Driver Proof Modal */}
      {driverModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Fair RTA Fare Proof for Auto Driver"
          className="fixed inset-0 z-50 bg-[var(--ink)] text-[var(--white)] flex flex-col justify-between p-6"
        >
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setDriverModalOpen(false)}
              aria-label="Close fare card"
              className="gt-icon-btn"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="text-center flex flex-col items-center gap-4">
            <div className="px-4 py-1.5 rounded-full bg-[var(--yellow)] text-[var(--ink)] text-sm font-extrabold">
              PUNE RTA OFFICIAL METER
            </div>
            <div className="text-6xl font-extrabold text-[var(--yellow)] gt-num">
              ₹{fareInr}
            </div>
            <p className="text-xl font-extrabold leading-snug max-w-[320px]">
              {marathiProofPhrase}
            </p>
            <p className="text-xs font-semibold opacity-80 gt-num">
              {distanceKm} km · ₹30 first 1.5 km + ₹20/km
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              void speakWithGeminiOrBrowser({ text: marathiProofPhrase, lang: 'mr' });
            }}
            className="gt-btn gt-btn-yellow w-full text-lg"
          >
            <Volume2 className="w-5 h-5" />
            <span>मराठीत ऐका · Hear Fare</span>
          </button>
        </div>
      )}
    </div>
  );
};
