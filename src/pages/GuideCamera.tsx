import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Camera,
  Upload,
  ShieldCheck,
  Volume2,
  AlertTriangle,
  Keyboard,
  Mic,
  ScanEye,
  Loader2,
  PhoneOff,
  CircleStop,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { blurFacesOnDevice } from '../lib/privacyBlur';
import { speakWithGeminiOrBrowser } from '../lib/audio';

interface SignGuideResult {
  sign_text: string;
  station: string;
  exit: string;
  active_warning: string | null;
  reroute_advice: string;
  spoken_guidance: string;
  safety_note: string | null;
}

const FRAME_STREAM_INTERVAL_MS = 1800; // <= 1 FPS live vision feed
const AUTO_SCAN_CUE_MS = 5000; // Proactive brief scene scan cue every ~5s when AI is idle

export const GuideCamera: React.FC = () => {
  const {
    lang,
    t,
    navigate,
    nearestStation,
    liveReports,
    activeDoorToDoorPlan,
    latestTripResult,
    endActiveTrip,
    cameraIntent,
    clearCameraIntent,
    openMetroAiSession,
    setMetroAiOpen,
    metroAiLiveActive,
    metroAiSpeaking,
    metroAiCaption,
    metroAiUserTranscript,
    sendLiveVisionFrame,
    showToast,
  } = useApp();

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraDenied, setCameraDenied] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [speakingFallback, setSpeakingFallback] = useState(false);
  const [typeModalOpen, setTypeModalOpen] = useState(false);
  const [manualText, setManualText] = useState('');
  const [guideResult, setGuideResult] = useState<SignGuideResult | null>(null);
  const [facesBlurredCount, setFacesBlurredCount] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastAutoScanMsRef = useRef<number>(0);
  const processingFrameRef = useRef<boolean>(false);

  const hasActiveTrip = Boolean(activeDoorToDoorPlan || latestTripResult?.plan);

  // Build concise active trip context for Metro AI voice & camera sign reading
  const activeTripSummary = useMemo(() => {
    const plan = activeDoorToDoorPlan;
    if (!plan) return '';
    const parts: string[] = [];
    parts.push(`Trip: ${plan.origin.label} -> ${plan.destination.name}`);
    if (plan.metroLeg) {
      parts.push(
        `Board: ${plan.metroLeg.boardingStation.name} (${plan.metroLeg.boardingFloorLabel || ''}${
          plan.metroLeg.boardingPlatform
            ? `, Platform ${plan.metroLeg.boardingPlatform.platformNumber} towards ${plan.metroLeg.boardingPlatform.towards}`
            : ''
        })`
      );
      if (plan.metroLeg.interchangeTransfer) {
        const ic = plan.metroLeg.interchangeTransfer;
        parts.push(
          `Interchange at ${ic.hubStationName}: ${ic.fromFloorLabel} -> ${ic.toFloorLabel} (Platform ${ic.nextPlatform.platformNumber} towards ${ic.nextPlatform.towards})`
        );
      }
      parts.push(
        `Alight: ${plan.metroLeg.alightingStation.name} (${plan.metroLeg.recommendedExit.label})`
      );
    }
    return parts.join(' | ');
  }, [activeDoorToDoorPlan]);

  useEffect(() => {
    if (cameraIntent?.mode) {
      clearCameraIntent();
    }
  }, [cameraIntent, clearCameraIntent]);

  const stopCameraTracks = useCallback(() => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const handleCutCamera = useCallback(() => {
    stopCameraTracks();
    setMetroAiOpen(false);
    navigate('/');
  }, [navigate, setMetroAiOpen, stopCameraTracks]);

  const startCamera = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraDenied(true);
      return;
    }
    try {
      setCameraDenied(false);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        void videoRef.current.play().catch(() => undefined);
      }
      setCameraActive(true);
    } catch {
      setCameraDenied(true);
      showToast('Camera unavailable — upload a photo, type what you see, or talk to Metro AI.');
    }
  }, [showToast]);

  // Attach stream reliably whenever video element activates
  useEffect(() => {
    if (cameraActive && videoRef.current && streamRef.current) {
      if (videoRef.current.srcObject !== streamRef.current) {
        videoRef.current.srcObject = streamRef.current;
      }
      void videoRef.current.play().catch(() => undefined);
    }
  }, [cameraActive]);

  // Fast auto-launch: immediately open rear camera + background Metro AI voice & vision
  useEffect(() => {
    void startCamera();
    openMetroAiSession({ autoMic: true, mode: 'guide' });

    return () => {
      stopCameraTracks();
      setMetroAiOpen(false);
    };
    // Run once when entering Camera Guide
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Capture & blur faces on-device before transmitting frame
  const captureBlurredFrame = useCallback(async (): Promise<{
    blob: Blob;
    base64Jpeg: string;
    facesBlurred: number;
  } | null> => {
    const vid = videoRef.current;
    if (!vid || vid.readyState < 2) return null;
    if (!canvasRef.current) {
      canvasRef.current = document.createElement('canvas');
    }
    const canvas = canvasRef.current;
    const w = Math.min(640, vid.videoWidth || 640);
    const h = Math.round((w * (vid.videoHeight || 480)) / Math.max(1, vid.videoWidth || 640));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(vid, 0, 0, w, h);

    const blurred = await blurFacesOnDevice(canvas);
    setFacesBlurredCount(blurred.facesBlurred);

    const base64Jpeg = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const raw = String(reader.result || '');
        resolve(raw.includes(',') ? raw.split(',')[1] : raw);
      };
      reader.readAsDataURL(blurred.blob);
    });

    return { blob: blurred.blob, base64Jpeg, facesBlurred: blurred.facesBlurred };
  }, []);

  // Live background vision loop: blurs faces on-device, streams <= 1 FPS JPEG to Metro AI
  useEffect(() => {
    if (!cameraActive) return;

    const timer = window.setInterval(async () => {
      if (processingFrameRef.current) return;
      processingFrameRef.current = true;
      try {
        const captured = await captureBlurredFrame();
        if (!captured || !captured.base64Jpeg) return;

        const now = Date.now();
        const shouldAutoScan =
          metroAiLiveActive &&
          !metroAiSpeaking &&
          now - lastAutoScanMsRef.current >= AUTO_SCAN_CUE_MS;

        if (shouldAutoScan) {
          lastAutoScanMsRef.current = now;
          const tripNote = activeTripSummary ? ` Active rider trip: ${activeTripSummary}.` : '';
          sendLiveVisionFrame(
            captured.base64Jpeg,
            `[METRO-AI-CAMERA] Read this station sign or corridor view clearly for the rider in 1–2 brief sentences and guide them to the right exit, floor, or platform.${tripNote}`
          );
        } else if (metroAiLiveActive) {
          sendLiveVisionFrame(captured.base64Jpeg);
        }
      } catch {
        // Ignore single dropped frame
      } finally {
        processingFrameRef.current = false;
      }
    }, FRAME_STREAM_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [
    cameraActive,
    metroAiLiveActive,
    metroAiSpeaking,
    sendLiveVisionFrame,
    captureBlurredFrame,
    activeTripSummary,
  ]);

  // One-shot sign/scene analysis via Metro AI (/api/sign)
  const runMetroAiSignRead = async (payload: { blob?: Blob; signText?: string }) => {
    if (!payload.blob && !payload.signText?.trim()) return;
    setAnalyzing(true);
    try {
      const fd = new FormData();
      fd.append('lang', lang);
      fd.append('mode', 'sign');
      if (nearestStation?.id) {
        fd.append('stationId', nearestStation.id);
      }
      if (activeTripSummary) {
        fd.append('activeTripSummary', activeTripSummary);
      }
      fd.append('activeAlerts', JSON.stringify(liveReports));
      if (payload.signText) fd.append('signText', payload.signText);
      if (payload.blob) fd.append('image', payload.blob, 'guide-blurred.jpg');

      const resp = await fetch('/api/sign', { method: 'POST', body: fd });
      const data = (await resp.json()) as { guide?: SignGuideResult; error?: string };
      if (!resp.ok || !data.guide) {
        throw new Error(data.error || 'Could not read sign right now.');
      }
      setGuideResult(data.guide);
      if (data.guide.spoken_guidance && !metroAiSpeaking) {
        setSpeakingFallback(true);
        void speakWithGeminiOrBrowser({
          text: data.guide.spoken_guidance,
          lang,
        }).finally(() => setSpeakingFallback(false));
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not guide right now.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleScanAroundMe = async () => {
    if (analyzing) return;
    const captured = await captureBlurredFrame();
    if (!captured) {
      showToast(
        lang === 'mr'
          ? 'कॅमेरा तयार होत आहे… पुन्हा प्रयत्न करा'
          : lang === 'hi'
            ? 'कैमरा तैयार हो रहा है… फिर कोशिश करें'
            : 'Camera warming up — tap again in a second'
      );
      return;
    }
    await runMetroAiSignRead({ blob: captured.blob });
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not load uploaded image.'));
        el.src = objectUrl;
      });
      const blurred = await blurFacesOnDevice(img);
      setFacesBlurredCount(blurred.facesBlurred);
      await runMetroAiSignRead({ blob: blurred.blob });
    } catch {
      showToast('Could not read uploaded photo.');
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };

  const activeCaption = metroAiCaption || guideResult?.spoken_guidance || '';
  const isSpeaking = metroAiSpeaking || speakingFallback;

  const endTripLabel =
    lang === 'mr' ? 'प्रवास संपवा' : lang === 'hi' ? 'यात्रा समाप्त' : 'End Trip';
  const cutLabel = lang === 'mr' ? 'कट करा' : lang === 'hi' ? 'कट करें' : 'Cut';

  return (
    <div className="h-full min-h-0 relative bg-[var(--slate)] overflow-hidden">
      {/* Always-mounted video element so rear camera stream renders instantly without re-mount delay */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={cameraActive ? 'absolute inset-0 w-full h-full object-cover' : 'hidden'}
      />

      {cameraActive ? (
        <>
          {/* Minimal Floating Header: Close X + Metro AI Live Pill + End Trip & Privacy */}
          <div className="relative z-10 px-3.5 pt-3.5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleCutCamera}
              aria-label={t.navHome}
              className="gt-icon-btn !bg-[var(--ink)]/75 !text-[var(--white)] !border-[var(--white)]/20 backdrop-blur-md"
            >
              <X className="w-5 h-5" />
            </button>

            <div
              role="status"
              aria-live="polite"
              className="px-3.5 py-2 rounded-full bg-[var(--navy)]/85 text-[var(--white)] border border-[var(--white)]/18 backdrop-blur-md inline-flex items-center gap-2 shadow-[var(--shadow-hard-small)] min-w-0"
            >
              <div className="flex items-center gap-[2.5px] h-3.5 shrink-0" aria-hidden="true">
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className={`w-[2.5px] rounded-full ${
                      isSpeaking
                        ? 'bg-[var(--pink-cheek)] gt-eq-bar h-3.5'
                        : metroAiLiveActive
                          ? 'bg-[var(--green-halo)] gt-eq-bar h-3'
                          : 'bg-[var(--yellow)] h-2'
                    }`}
                    style={{ animationDelay: `${i * 80}ms` }}
                  />
                ))}
              </div>
              <span className="text-xs font-extrabold whitespace-nowrap truncate">
                {analyzing
                  ? lang === 'mr'
                    ? 'पाटी वाचत आहे…'
                    : lang === 'hi'
                      ? 'साइन पढ़ रहा है…'
                      : 'Reading sign…'
                  : isSpeaking
                    ? lang === 'mr'
                      ? 'Metro AI बोलत आहे…'
                      : lang === 'hi'
                        ? 'Metro AI बोल रहा है…'
                        : 'Metro AI speaking…'
                    : metroAiLiveActive
                      ? lang === 'mr'
                        ? 'Metro AI · बोला'
                        : lang === 'hi'
                          ? 'Metro AI · बोलें'
                          : 'Metro AI · Speak anytime'
                      : 'Starting Metro AI…'}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {hasActiveTrip && (
                <button
                  type="button"
                  onClick={() => endActiveTrip()}
                  className="min-h-[38px] px-3 rounded-full bg-[var(--red)] text-[var(--white)] border border-[var(--white)]/25 text-xs font-extrabold inline-flex items-center gap-1 shadow-[var(--shadow-hard-small)]"
                >
                  <CircleStop className="w-3.5 h-3.5" />
                  <span>{endTripLabel}</span>
                </button>
              )}
              <div
                title={t.guidePrivacyBadge}
                className="min-h-[38px] px-2.5 rounded-full bg-[var(--ink)]/75 text-[var(--white)] border border-[var(--white)]/20 backdrop-blur-md inline-flex items-center gap-1 text-[11px] font-bold gt-num"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--green-halo)] shrink-0" />
                {facesBlurredCount > 0 && <span>{facesBlurredCount}</span>}
              </div>
            </div>
          </div>

          {/* Bottom Dock: Live Metro AI Caption + Read Sign & Red Cut Controls */}
          <div className="absolute left-3.5 right-3.5 bottom-4 z-10 flex flex-col gap-2">
            {(metroAiUserTranscript || activeCaption || guideResult?.active_warning) && (
              <div
                aria-live="polite"
                className="rounded-[18px] bg-[var(--navy-deep)]/90 backdrop-blur-md border border-[var(--white)]/15 px-4 py-3 text-[var(--white)] shadow-[var(--shadow-hard)] space-y-1.5"
              >
                {metroAiUserTranscript && (
                  <div className="text-[11px] font-semibold text-[var(--pink-cheek)] truncate">
                    &ldquo;{metroAiUserTranscript}&rdquo;
                  </div>
                )}
                {activeCaption && (
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-bold leading-snug text-[var(--white)] m-0 line-clamp-3">
                      {activeCaption}
                    </p>
                    <button
                      type="button"
                      onClick={() => void speakWithGeminiOrBrowser({ text: activeCaption, lang })}
                      aria-label={t.speakAloudBtn}
                      className="w-9 h-9 rounded-full bg-[var(--white)]/15 text-[var(--white)] inline-flex items-center justify-center shrink-0"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
                {guideResult?.active_warning && (
                  <div className="text-[11px] font-extrabold text-[var(--yellow)] flex items-center gap-1.5 pt-0.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{guideResult.active_warning}</span>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => void handleScanAroundMe()}
                disabled={analyzing}
                className="min-h-[48px] px-4 rounded-full bg-[var(--pink)] text-[var(--white)] border border-[var(--white)]/25 text-xs font-extrabold inline-flex items-center gap-2 shadow-[var(--shadow-hard-pink)] active:scale-95 transition-transform"
              >
                {analyzing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ScanEye className="w-4 h-4" />
                )}
                <span>
                  {lang === 'mr'
                    ? 'Metro AI पाटी वाचा'
                    : lang === 'hi'
                      ? 'Metro AI साइन पढ़ें'
                      : 'Ask Metro AI to Read Sign'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleCutCamera}
                aria-label={cutLabel}
                className="min-h-[48px] px-4 rounded-full bg-[var(--red)] text-[var(--white)] border border-[var(--white)]/25 text-xs font-extrabold inline-flex items-center gap-1.5 shadow-[var(--shadow-hard-small)] active:scale-95 transition-transform shrink-0"
              >
                <PhoneOff className="w-4 h-4" />
                <span>{cutLabel}</span>
              </button>
            </div>
          </div>
        </>
      ) : (
        /* FALLBACK VIEW (briefly while camera opens OR if camera permission denied) */
        <div className="h-full min-h-0 gt-slate-camera-surface flex flex-col justify-between overflow-hidden px-4 py-4">
          <header className="flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCutCamera}
              aria-label={t.navHome}
              className="gt-icon-btn"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[var(--pink)] text-[var(--white)] text-xs font-extrabold">
              <Mic className="w-3.5 h-3.5" />
              <span>{metroAiLiveActive ? 'Metro AI Live' : t.guideTitle}</span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {hasActiveTrip && (
                <button
                  type="button"
                  onClick={() => endActiveTrip()}
                  className="min-h-[38px] px-2.5 rounded-full bg-[var(--red)] text-[var(--white)] text-xs font-extrabold inline-flex items-center gap-1"
                >
                  <CircleStop className="w-3.5 h-3.5" />
                  <span>{endTripLabel}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label={t.guideUploadBtn}
                className="gt-icon-btn"
              >
                <Upload className="w-4 h-4" />
              </button>
            </div>
          </header>

          <div className="flex-1 min-h-0 flex flex-col items-center justify-center text-center gap-4 px-3">
            <div className="w-16 h-16 rounded-full bg-[var(--navy-surface)] border border-[var(--white)]/20 flex items-center justify-center text-[var(--pink-cheek)]">
              <Camera className="w-7 h-7" />
            </div>
            <div>
              <h1 className="text-base font-extrabold text-[var(--white)] m-0">
                {cameraDenied
                  ? lang === 'mr'
                    ? 'कॅमेरा परवानगी आवश्यक आहे'
                    : lang === 'hi'
                      ? 'कैमरा अनुमति आवश्यक है'
                      : 'Camera permission needed'
                  : lang === 'mr'
                    ? 'Metro AI कॅमेरा सुरू होत आहे…'
                    : lang === 'hi'
                      ? 'Metro AI कैमरा शुरू हो रहा है…'
                      : 'Starting Metro AI Camera…'}
              </h1>
              <p className="text-xs font-medium text-[var(--navy-muted)] mt-1.5 max-w-[290px] mx-auto leading-relaxed">
                {cameraDenied
                  ? 'Upload a station sign photo, type text, or speak — Metro AI will read it aloud and guide your next step.'
                  : 'Point at any station board or exit sign — Metro AI guides you by voice.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => void startCamera()}
                className="gt-btn gt-btn-pink text-xs"
              >
                <Camera className="w-4 h-4" />
                <span>Retry Camera</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="gt-btn gt-btn-secondary text-xs"
              >
                <Upload className="w-4 h-4" />
                <span>{t.guideUploadBtn}</span>
              </button>
              <button
                type="button"
                onClick={() => setTypeModalOpen((v) => !v)}
                className="gt-btn gt-btn-secondary text-xs"
              >
                <Keyboard className="w-4 h-4" />
                <span>Type</span>
              </button>
              <button
                type="button"
                onClick={handleCutCamera}
                className="gt-btn gt-btn-danger text-xs"
              >
                <PhoneOff className="w-4 h-4" />
                <span>{cutLabel}</span>
              </button>
            </div>

            {typeModalOpen && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (manualText.trim()) {
                    void runMetroAiSignRead({ signText: manualText.trim() });
                    setTypeModalOpen(false);
                  }
                }}
                className="w-full max-w-[340px] flex gap-2"
              >
                <input
                  type="text"
                  value={manualText}
                  onChange={(e) => setManualText(e.target.value)}
                  placeholder={t.guideTextPlaceholder}
                  autoFocus
                  className="gt-input flex-1 !min-h-[44px] text-xs"
                />
                <button
                  type="submit"
                  disabled={analyzing}
                  className="min-h-[44px] px-4 rounded-[14px] bg-[var(--pink)] text-[var(--white)] text-xs font-extrabold"
                >
                  {analyzing ? '…' : t.guideReadBtn}
                </button>
              </form>
            )}

            {activeCaption && (
              <div className="w-full max-w-[340px] rounded-[16px] bg-[var(--white)] text-[var(--ink)] p-3.5 text-left space-y-2">
                <p className="text-xs font-bold leading-snug m-0">{activeCaption}</p>
                {guideResult?.active_warning && (
                  <div className="text-xs font-extrabold text-[var(--red)] flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{guideResult.active_warning}</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => void speakWithGeminiOrBrowser({ text: activeCaption, lang })}
                  className="text-xs font-extrabold text-[var(--pink)] inline-flex items-center gap-1"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>{t.speakAloudBtn}</span>
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center justify-center gap-1.5 text-[11px] font-bold text-[var(--navy-muted)] shrink-0">
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--green-halo)]" />
            <span>{t.guidePrivacyBadge}</span>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => void handleUploadFile(e)}
            className="hidden"
          />
        </div>
      )}
    </div>
  );
};
