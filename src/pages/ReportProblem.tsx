import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CarFront,
  IndianRupee,
  BusFront,
  ArrowUpDown,
  LightbulbOff,
  Droplets,
  Users,
  HelpCircle,
  Mic,
  Camera,
  Keyboard,
  Send,
  MapPin,
  Hourglass,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { useApp } from '../context/AppContext';
import { safeFetchJson } from '../lib/api';
import { formatDistance, haversineKm } from '../lib/distance';
import { getOrCreateDeviceId } from '../lib/deviceId';
import { readTokenColor } from '../lib/tokens';
import type { LiveReport, ProblemType } from '../lib/firebase';

const PROBLEM_TILES: Array<{
  type: ProblemType;
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
}> = [
  { type: 'NO_AUTOS', icon: CarFront, tone: 'bg-[var(--orange-soft)] text-[var(--orange-ink)]' },
  { type: 'BUS_LATE', icon: BusFront, tone: 'bg-[var(--blue-soft)] text-[var(--blue)]' },
  { type: 'LIFT_BROKEN', icon: ArrowUpDown, tone: 'bg-[var(--green-soft)] text-[var(--green)]' },
  { type: 'CROWDED', icon: Users, tone: 'bg-[var(--violet-soft)] text-[var(--violet)]' },
  { type: 'WATER_LOGGING', icon: Droplets, tone: 'bg-[var(--blue-soft)] text-[var(--blue)]' },
  { type: 'OVERCHARGING', icon: IndianRupee, tone: 'bg-[var(--red-soft)] text-[var(--red)]' },
  { type: 'DARK_EXIT', icon: LightbulbOff, tone: 'bg-[var(--track)] text-[var(--ink)]' },
  { type: 'SIGN_UNCLEAR', icon: HelpCircle, tone: 'bg-[var(--pink-soft)] text-[var(--pink)]' },
];

const WAIT_OPTIONS = [5, 10, 20];
const LAST_REPORT_AT_KEY = 'ghartak_last_report_at_v1';
const REPORT_COOLDOWN_MS = 60_000;

export const ReportProblem: React.FC = () => {
  const {
    lang,
    t,
    navigate,
    goBack,
    stations,
    nearestStation,
    userLocation,
    addLiveReport,
    prefillReport,
    clearPrefillReport,
    showToast,
    dpdpConsent,
  } = useApp();

  const [stationId, setStationId] = useState<string>(
    prefillReport?.stationId || nearestStation?.id || stations[0]?.id || ''
  );
  const [exitLabel, setExitLabel] = useState<string>(prefillReport?.exit || 'Exit 1');
  const [selectedType, setSelectedType] = useState<ProblemType>(
    prefillReport?.problemType || 'NO_AUTOS'
  );
  const [waitMinutes, setWaitMinutes] = useState<number>(10);
  const [note, setNote] = useState<string>(prefillReport?.note || '');
  const [showChangeStation, setShowChangeStation] = useState(false);
  const [showNoteInput, setShowNoteInput] = useState(Boolean(prefillReport?.note));
  const [submitting, setSubmitting] = useState(false);
  const [listeningNote, setListeningNote] = useState(false);
  const [photoAttached, setPhotoAttached] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeStation = stations.find((s) => s.id === stationId) || nearestStation || stations[0];
  const exitOptions = activeStation?.exits?.length ? activeStation.exits : ['Exit 1', 'Exit 2'];

  const stationDistanceKm =
    userLocation && activeStation
      ? haversineKm(userLocation.lat, userLocation.lng, activeStation.lat, activeStation.lng)
      : null;
  const withinVerificationRadius = stationDistanceKm !== null && stationDistanceKm <= 0.5;

  const [stationManuallyChosen, setStationManuallyChosen] = useState(false);

  useEffect(() => {
    if (!stationManuallyChosen && nearestStation?.id) {
      setStationId(nearestStation.id);
    } else if (!stationId && stations[0]?.id) {
      setStationId(stations[0].id);
    }
  }, [nearestStation, stationId, stations, stationManuallyChosen]);

  useEffect(() => {
    if (prefillReport) {
      if (prefillReport.stationId) {
        setStationManuallyChosen(true);
        setStationId(prefillReport.stationId);
      }
      if (prefillReport.problemType) setSelectedType(prefillReport.problemType);
      if (prefillReport.exit) setExitLabel(prefillReport.exit);
      if (prefillReport.note) {
        setNote(prefillReport.note);
        setShowNoteInput(true);
      }
      clearPrefillReport();
    }
  }, [prefillReport, clearPrefillReport]);

  const handleVoiceNote = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setShowNoteInput(true);
      showToast('Type a quick note below.');
      return;
    }

    try {
      const rec = new SpeechRec() as {
        lang: string;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        start: () => void;
      };
      rec.lang = lang === 'mr' ? 'mr-IN' : lang === 'hi' ? 'hi-IN' : 'en-IN';
      rec.onresult = (ev) => {
        const text = ev.results?.[0]?.[0]?.transcript || '';
        if (text) {
          setNote(text);
          setShowNoteInput(true);
        }
      };
      rec.onend = () => setListeningNote(false);
      setListeningNote(true);
      rec.start();
    } catch {
      setListeningNote(false);
      setShowNoteInput(true);
    }
  };

  const handleSubmit = async () => {
    if (!dpdpConsent.crowdReports) {
      showToast(
        lang === 'mr'
          ? 'गोपनीयता सेटिंग्जमध्ये निनावी अहवाल संमती बंद आहे.'
          : lang === 'hi'
            ? 'गोपनीयता सेटिंग्स में गुमनाम रिपोर्ट सहमति बंद है।'
            : 'Anonymous report sharing is paused in Privacy & Security.'
      );
      return;
    }
    if (submitting || !activeStation) return;
    try {
      const lastAt = Number(window.localStorage.getItem(LAST_REPORT_AT_KEY) || 0);
      if (lastAt && Date.now() - lastAt < REPORT_COOLDOWN_MS) {
        showToast(
          lang === 'mr'
            ? 'पुन्हा अहवाल देण्यापूर्वी एक मिनिट थांबा.'
            : lang === 'hi'
              ? 'फिर से रिपोर्ट करने से पहले एक मिनट रुकें।'
              : 'Please wait a minute before reporting again.'
        );
        return;
      }
    } catch {
      // ignore storage failures
    }
    setSubmitting(true);
    try {
      const { ok, data } = await safeFetchJson<{
        report?: LiveReport;
        error?: string;
      }>('/api/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          station: activeStation.name.en || activeStation.id,
          exit: exitLabel,
          type: selectedType,
          waitMinutes,
          text:
            note.trim() ||
            `${t.problemLabels[selectedType]} at ${activeStation.name.en} (${exitLabel})`,
          lang,
          verifiedProximity: withinVerificationRadius,
          userLat: userLocation?.lat,
          userLng: userLocation?.lng,
          deviceId: getOrCreateDeviceId(),
        }),
      });

      if (!ok || !data.report) {
        throw new Error(data.error || 'Could not submit report.');
      }

      await addLiveReport(data.report, true);
      try {
        window.localStorage.setItem(LAST_REPORT_AT_KEY, String(Date.now()));
      } catch {
        // ignore storage failures
      }
      if (navigator.vibrate) navigator.vibrate(40);
      try {
        confetti({
          particleCount: 50,
          spread: 65,
          origin: { y: 0.7 },
          colors: [
            readTokenColor('--color-metro-pink') || 'currentColor',
            readTokenColor('--color-gold-badge') || 'currentColor',
            readTokenColor('--color-senior-green') || 'currentColor',
          ].filter((c) => c !== 'currentColor'),
        });
      } catch {
        // ignore confetti error
      }
      navigate('/report/thanks');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to send report.');
    } finally {
      setSubmitting(false);
    }
  };

  const aquaStations = stations.filter((s) => s.lineId === 'aqua' || s.lines?.includes('aqua'));
  const purpleStations = stations.filter(
    (s) => (s.lineId === 'purple' || s.lines?.includes('purple')) && !aquaStations.some((a) => a.id === s.id)
  );
  const pinkStations = stations.filter(
    (s) =>
      !aquaStations.some((a) => a.id === s.id) &&
      !purpleStations.some((p) => p.id === s.id)
  );

  return (
    <div className="h-full min-h-0 gt-page flex flex-col">
      {/* Calm Elevated Header */}
      <header className="shrink-0 bg-[var(--white)] border-b border-[var(--line)] px-4 py-2.5 lg:px-8 lg:py-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => goBack('/')}
          aria-label={t.backBtnLabel}
          className="gt-icon-btn"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <h1 className="text-[17px] font-extrabold text-[var(--ink)] leading-tight truncate">
            {t.reportTitle}
          </h1>
          <p className="text-xs font-semibold text-[var(--muted)] leading-tight truncate">
            {t.reportSubtitle}
          </p>
        </div>
      </header>

      {/* Scrollable Workspace */}
      <div className="gt-scroll-body gt-no-scrollbar px-4 py-3 flex flex-col gap-3.5 lg:max-w-[980px] lg:mx-auto lg:w-full lg:px-8 lg:py-6 lg:gap-4">
        {/* Honest GPS / Station Selector Card */}
        <section className="gt-card p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-[10px] bg-[var(--pink-soft)] text-[var(--pink)] flex items-center justify-center shrink-0">
                <MapPin className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-[var(--ink)] truncate">
                  {activeStation?.name[lang] || activeStation?.name.en || 'Select Metro station'} · {exitLabel}
                </div>
                <div
                  className={`text-[11px] font-bold ${
                    withinVerificationRadius
                      ? 'text-[var(--green)]'
                      : stationDistanceKm !== null
                        ? 'text-[var(--orange-ink)]'
                        : 'text-[var(--muted)]'
                  }`}
                >
                  {withinVerificationRadius
                    ? lang === 'mr'
                      ? '✓ स्टेशनवर जीपीएस पडताळले'
                      : lang === 'hi'
                        ? '✓ स्टेशन पर GPS सत्यापित'
                        : '✓ Live GPS verified at this station'
                    : stationDistanceKm !== null
                      ? lang === 'mr'
                        ? `⚠ तुम्ही ${formatDistance(stationDistanceKm, { lang, compact: true })} अंतरावर आहात — अहवाल अपडताळलेला दिसेल`
                        : lang === 'hi'
                          ? `⚠ आप ${formatDistance(stationDistanceKm, { lang, compact: true })} दूर हैं — रिपोर्ट असत्यापित दिखेगी`
                          : `⚠ You're ${formatDistance(stationDistanceKm, { lang, compact: true })} away — marked unverified`
                      : lang === 'mr'
                        ? 'GPS बंद — अहवाल अपडताळलेला म्हणून पाठवला जाईल'
                        : lang === 'hi'
                          ? 'GPS बंद — रिपोर्ट असत्यापित के रूप में भेजी जाएगी'
                          : 'GPS off — report will be marked unverified'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowChangeStation((v) => !v)}
              className="min-h-[36px] px-3 rounded-full bg-[var(--track)] text-[var(--ink)] text-xs font-extrabold shrink-0"
            >
              Change
            </button>
          </div>

          {showChangeStation && (
            <div className="pt-2 border-t border-[var(--line)] flex flex-col gap-2">
              <select
                value={stationId}
                onChange={(e) => {
                  setStationManuallyChosen(true);
                  setStationId(e.target.value);
                }}
                aria-label={t.reportStationLabel}
                className="gt-input !min-h-[42px] text-xs w-full"
              >
                {aquaStations.length > 0 && (
                  <optgroup label={t.mapAquaLine}>
                    {aquaStations.map((s) => (
                      <option key={`aqua-${s.id}`} value={s.id}>
                        {s.name[lang] || s.name.en}
                      </option>
                    ))}
                  </optgroup>
                )}
                {purpleStations.length > 0 && (
                  <optgroup label={t.mapPurpleLine}>
                    {purpleStations.map((s) => (
                      <option key={`purple-${s.id}`} value={s.id}>
                        {s.name[lang] || s.name.en}
                      </option>
                    ))}
                  </optgroup>
                )}
                {pinkStations.length > 0 && (
                  <optgroup label={t.mapPinkLine}>
                    {pinkStations.map((s) => (
                      <option key={`pink-${s.id}`} value={s.id}>
                        {s.name[lang] || s.name.en}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              <div className="flex flex-wrap gap-1.5">
                {exitOptions.map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => {
                      setExitLabel(ex);
                      setShowChangeStation(false);
                    }}
                    className={`min-h-[36px] px-3 rounded-full text-xs font-extrabold border ${
                      exitLabel === ex
                        ? 'bg-[var(--pink-soft)] text-[var(--pink-active)] border-[var(--pink-border-soft)]'
                        : 'bg-[var(--white)] text-[var(--ink)] border-[var(--line)]'
                    }`}
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Problem Grid */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          {PROBLEM_TILES.map((tile) => {
            const Icon = tile.icon;
            const active = selectedType === tile.type;
            return (
              <button
                key={tile.type}
                type="button"
                onClick={() => setSelectedType(tile.type)}
                className={`px-3 py-2.5 min-h-[54px] flex items-center gap-2.5 text-left transition-all ${
                  active ? 'gt-card-selected-orange' : 'gt-card-compact'
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 ${
                    active ? 'bg-[var(--orange)] text-[var(--white)]' : tile.tone
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <span className="text-xs font-extrabold text-[var(--ink)] leading-tight line-clamp-2">
                  {t.problemLabels[tile.type]}
                </span>
              </button>
            );
          })}
        </section>

        {/* Wait Time */}
        <section>
          <div className="text-xs font-extrabold text-[var(--ink)] mb-1.5">
            How long have you waited? <span className="text-[var(--muted)] font-semibold">(optional)</span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {WAIT_OPTIONS.map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => setWaitMinutes(mins)}
                className={`min-h-[40px] rounded-full text-xs font-extrabold border gt-num ${
                  waitMinutes === mins
                    ? 'bg-[var(--pink-soft)] text-[var(--pink-active)] border-[var(--pink-border-soft)]'
                    : 'bg-[var(--white)] text-[var(--ink)] border-[var(--line)]'
                }`}
              >
                {mins >= 20 ? '20+ min' : `${mins} min`}
              </button>
            ))}
          </div>
        </section>

        {/* Optional Details */}
        <section>
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--muted)] mb-1.5">
            Optional Details
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handleVoiceNote}
              className={`min-h-[40px] rounded-[12px] border text-xs font-extrabold inline-flex items-center justify-center gap-1.5 ${
                listeningNote
                  ? 'bg-[var(--red)] text-[var(--white)] border-[var(--red)]'
                  : 'bg-[var(--white)] text-[var(--ink)] border-[var(--line)]'
              }`}
            >
              <Mic className="w-3.5 h-3.5 text-[var(--blue)]" />
              <span>{listeningNote ? 'Listening…' : 'Say it'}</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`min-h-[40px] rounded-[12px] border text-xs font-extrabold inline-flex items-center justify-center gap-1.5 ${
                photoAttached
                  ? 'bg-[var(--green-soft)] text-[var(--green)] border-[var(--green)]/40'
                  : 'bg-[var(--white)] text-[var(--ink)] border-[var(--line)]'
              }`}
            >
              <Camera className="w-3.5 h-3.5 text-[var(--pink)]" />
              <span>{photoAttached ? 'Added' : 'Photo'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowNoteInput((v) => !v)}
              className="min-h-[40px] rounded-[12px] border border-[var(--line)] bg-[var(--white)] text-[var(--ink)] text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
            >
              <Keyboard className="w-3.5 h-3.5" />
              <span>Type</span>
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => {
              if (e.target.files?.[0]) {
                setPhotoAttached(true);
                showToast('Photo context noted — never uploaded to public storage.');
              }
            }}
            className="hidden"
          />

          {showNoteInput && (
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t.reportNotePlaceholder}
              className="gt-input mt-2 w-full text-xs"
            />
          )}
        </section>
      </div>

      {/* Sticky Footer */}
      <footer className="shrink-0 bg-[var(--white)] border-t border-[var(--line)] px-4 py-2.5 lg:px-8 lg:py-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-end lg:gap-5 gap-1.5">
        <button
          type="button"
          onClick={() => void handleSubmit()}
          disabled={submitting || !activeStation}
          className="gt-btn gt-btn-orange w-full lg:w-[320px] text-sm font-extrabold"
        >
          <Send className="w-4 h-4" />
          <span>{submitting ? 'Sending…' : t.reportSubmitBtn}</span>
        </button>
        <div className="inline-flex items-center justify-center gap-1 text-[11px] font-semibold text-[var(--muted)] text-center gt-num lg:order-first">
          <Hourglass className="w-3 h-3 shrink-0" />
          <span>Shows on the map for 30 min · no name kept</span>
        </div>
      </footer>
    </div>
  );
};
