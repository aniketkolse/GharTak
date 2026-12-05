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
  ArrowUp,
  ArrowDown,
  ArrowRight,
  Compass,
  Layers,
  ScanEye,
  Loader2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { blurFacesOnDevice } from '../lib/privacyBlur';
import { speakWithGeminiOrBrowser } from '../lib/audio';

interface SignGuideResult {
  sign_text: string;
  station: string;
  exit: string;
  detected_floor?: string | null;
  vertical_action?: 'GO_UP' | 'GO_DOWN' | 'SKYWALK' | 'STAY_LEVEL' | null;
  target_platform?: string | null;
  platform_side?: string | null;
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

  // Build concise active trip context for spatial floor & platform navigation
  const activeTripSummary = useMemo(() => {
    const plan = activeDoorToDoorPlan;
    if (!plan) return '';
    const parts: string[] = [];
    parts.push(`Trip: ${plan.origin.label} -> ${plan.destination.name}`);
    if (plan.metroLeg) {
      parts.push(
        `Board: ${plan.metroLeg.boardingStation.name} (${plan.metroLeg.boardingFloorLabel || ''}${
          plan.metroLeg.boardingPlatform
            ? `, Platform ${plan.metroLeg.boardingPlatform.platformNumber} towards ${plan.metroLeg.boardingPlatform.towards}, ${plan.metroLeg.boardingPlatform.sideHint}`
            : ''
        })`
      );
      if (plan.metroLeg.interchangeTransfer) {
        const ic = plan.metroLeg.interchangeTransfer;
        parts.push(
          `Interchange at ${ic.hubStationName}: ${ic.fromFloorLabel} -> ${ic.toFloorLabel} (${ic.verticalDirection}, Target Platform ${ic.nextPlatform.platformNumber} towards ${ic.nextPlatform.towards})`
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
    setCameraActive(false);
  }, []);

  const startCamera = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraDenied(true);
      return;
    }
    try {
      setCameraDenied(false);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setCameraActive(true);
    } catch {
      setCameraDenied(true);
      showToast('Camera unavailable — upload a photo, type what you see, or talk to AI.');
    }
  }, [showToast]);

  // Hands-free auto-launch: immediately open rear camera + background Metro AI voice & vision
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

  // Helper to capture & blur current video frame on device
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
            `[AUTO-SCAN] Identify the Pune Metro station & floor level (L0 Street / L+1 Concourse / L+2 Elevated Platform / L-1 Underground Concourse / L-2 Deep Underground Purple -33m) and tell me clearly whether to go UP, DOWN, or across the District Court ~150m Pink Skywalk, and which Platform 1 or 2 to board.${tripNote}`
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

  // One-shot spatial analysis (used by "Scan Around Me", photo upload, or typed sign fallback)
  const runSpatialAnalysis = async (payload: { blob?: Blob; signText?: string }) => {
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
        throw new Error(data.error || 'Could not read scene.');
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
    await runSpatialAnalysis({ blob: captured.blob });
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
      await runSpatialAnalysis({ blob: blurred.blob });
    } catch {
      showToast('Could not read uploaded photo.');
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };

  const activeCaption = metroAiCaption || guideResult?.spoken_guidance || '';
  const isSpeaking = metroAiSpeaking || speakingFallback;

  // Resolve HUD metadata from live spatial scan OR active trip plan
  const hudFloor =
    guideResult?.detected_floor ||
    activeDoorToDoorPlan?.metroLeg?.boardingFloorLabel ||
    null;
  const icDir = activeDoorToDoorPlan?.metroLeg?.interchangeTransfer?.verticalDirection;
  const hudAction: SignGuideResult['vertical_action'] =
    guideResult?.vertical_action ||
    (icDir === 'UP'
      ? 'GO_UP'
      : icDir === 'DOWN'
        ? 'GO_DOWN'
        : icDir === 'SKYWALK_UP' || icDir === 'SKYWALK_DOWN'
          ? 'SKYWALK'
          : icDir === 'SAME_LEVEL'
            ? 'STAY_LEVEL'
            : null);
  const hudPlatform =
    guideResult?.target_platform ||
    (activeDoorToDoorPlan?.metroLeg?.boardingPlatform
      ? `Platform ${activeDoorToDoorPlan.metroLeg.boardingPlatform.platformNumber} · ${activeDoorToDoorPlan.metroLeg.boardingPlatform.towards}`
      : null);
  const hudSide =
    guideResult?.platform_side ||
    activeDoorToDoorPlan?.metroLeg?.boardingPlatform?.sideHint ||
    null;

  const renderVerticalBadge = (action: SignGuideResult['vertical_action']) => {
    if (!action) return null;
    if (action === 'GO_UP') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--yellow)] text-[var(--ink)] text-[11px] font-extrabold">
          <ArrowUp className="w-3.5 h-3.5" />
          <span>{lang === 'mr' ? 'वर जा' : lang === 'hi' ? 'ऊपर जाएं' : 'Go Up'}</span>
        </span>
      );
    }
    if (action === 'GO_DOWN') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--violet)] text-[var(--white)] text-[11px] font-extrabold">
          <ArrowDown className="w-3.5 h-3.5" />
          <span>{lang === 'mr' ? 'खाली जा' : lang === 'hi' ? 'नीचे जाएं' : 'Go Down'}</span>
        </span>
      );
    }
    if (action === 'SKYWALK') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--pink)] text-[var(--white)] text-[11px] font-extrabold">
          <ArrowRight className="w-3.5 h-3.5" />
          <span>{lang === 'mr' ? 'स्कायवॉक' : lang === 'hi' ? 'स्काईवॉक' : 'Skywalk'}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--green)] text-[var(--white)] text-[11px] font-extrabold">
        <Compass className="w-3.5 h-3.5" />
        <span>{lang === 'mr' ? 'याच मजल्यावर' : lang === 'hi' ? 'इसी फ्लोर पर' : 'Same Floor'}</span>
      </span>
    );
  };

  // HANDS-FREE LIVE CAMERA MODE with Floating Spatial Floor & Platform HUD
  if (cameraActive) {
    return (
      <div className="h-full min-h-0 relative bg-[var(--slate)] overflow-hidden">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="absolute inset-0 w-full h-full object-cover"
        />

        {/* Minimal Floating Header: Exit X + Background AI Status + Privacy Shield */}
        <div className="relative z-10 px-3.5 pt-3.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              stopCameraTracks();
              setMetroAiOpen(false);
              navigate('/');
            }}
            aria-label={t.navHome}
            className="gt-icon-btn !bg-[var(--ink)]/75 !text-[var(--white)] !border-[var(--white)]/20 backdrop-blur-md"
          >
            <X className="w-5 h-5" />
          </button>

          <div
            role="status"
            aria-live="polite"
            className="px-3.5 py-2 rounded-full bg-[var(--navy)]/85 text-[var(--white)] border border-[var(--white)]/18 backdrop-blur-md inline-flex items-center gap-2 shadow-[var(--shadow-hard-small)]"
          >
            <div className="flex items-center gap-[2.5px] h-3.5" aria-hidden="true">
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
            <span className="text-xs font-extrabold whitespace-nowrap">
              {analyzing
                ? lang === 'mr'
                  ? 'मजला तपासत आहे…'
                  : lang === 'hi'
                    ? 'फ्लोर स्कैन हो रहा है…'
                    : 'Scanning floor…'
                : isSpeaking
                  ? lang === 'mr'
                    ? 'बोलत आहे…'
                    : lang === 'hi'
                      ? 'बोल रहा है…'
                      : 'Speaking…'
                  : metroAiLiveActive
                    ? lang === 'mr'
                      ? 'हँड्स-फ्री AI · बोला'
                      : lang === 'hi'
                        ? 'हैंड्स-फ्री AI · बोलें'
                        : 'Spatial AI · Speak anytime'
                    : 'Starting AI…'}
            </span>
          </div>

          <div
            title={t.guidePrivacyBadge}
            className="min-h-[40px] px-2.5 rounded-full bg-[var(--ink)]/75 text-[var(--white)] border border-[var(--white)]/20 backdrop-blur-md inline-flex items-center gap-1 text-[11px] font-bold gt-num"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--green-halo)] shrink-0" />
            {facesBlurredCount > 0 && <span>{facesBlurredCount}</span>}
          </div>
        </div>

        {/* Floating Spatial Floor & Platform HUD Card */}
        {(hudFloor || hudPlatform || guideResult?.station) && (
          <div
            aria-live="polite"
            className="relative z-10 mx-3.5 mt-2.5 rounded-[18px] bg-[var(--ink)]/82 backdrop-blur-md border border-[var(--white)]/20 px-3.5 py-2.5 text-[var(--white)] shadow-[var(--shadow-hard-small)] flex flex-col gap-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Layers className="w-3.5 h-3.5 text-[var(--aqua-line)] shrink-0" />
                <span className="text-xs font-extrabold truncate">
                  {hudFloor || guideResult?.station || nearestStation?.name[lang] || 'Pune Metro'}
                </span>
              </div>
              {renderVerticalBadge(hudAction)}
            </div>

            {hudPlatform && (
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-[var(--yellow)]">
                <span className="truncate">{hudPlatform}</span>
                {hudSide && (
                  <span className="text-[var(--white)]/80 font-semibold shrink-0">{hudSide}</span>
                )}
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

        {/* Subtle Center Framing Reticle */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-10 top-1/2 -translate-y-1/2 h-44"
        >
          <span className="absolute top-0 left-0 w-7 h-7 border-t-[3px] border-l-[3px] border-[var(--pink-cheek)]/80 rounded-tl-lg" />
          <span className="absolute top-0 right-0 w-7 h-7 border-t-[3px] border-r-[3px] border-[var(--pink-cheek)]/80 rounded-tr-lg" />
          <span className="absolute bottom-0 left-0 w-7 h-7 border-b-[3px] border-l-[3px] border-[var(--pink-cheek)]/80 rounded-bl-lg" />
          <span className="absolute bottom-0 right-0 w-7 h-7 border-b-[3px] border-r-[3px] border-[var(--pink-cheek)]/80 rounded-br-lg" />
        </div>

        {/* Bottom Dock: Live Caption + 1-Tap "Scan Around Me" Spatial Button */}
        <div className="absolute left-3.5 right-3.5 bottom-4 z-10 flex flex-col gap-2">
          {(metroAiUserTranscript || activeCaption) && (
            <div
              aria-live="polite"
              className="rounded-[18px] bg-[var(--navy-deep)]/88 backdrop-blur-md border border-[var(--white)]/15 px-4 py-3 text-[var(--white)] shadow-[var(--shadow-hard)]"
            >
              {metroAiUserTranscript && (
                <div className="text-[11px] font-semibold text-[var(--pink-cheek)] truncate mb-0.5">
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
            </div>
          )}

          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => void handleScanAroundMe()}
              disabled={analyzing}
              className="min-h-[48px] px-5 rounded-full bg-[var(--pink)] text-[var(--white)] border border-[var(--white)]/25 text-xs font-extrabold inline-flex items-center gap-2 shadow-[var(--shadow-hard-pink)] active:scale-95 transition-transform"
            >
              {analyzing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ScanEye className="w-4 h-4" />
              )}
              <span>
                {lang === 'mr'
                  ? 'आजूबाजूचा मजला व प्लॅटफॉर्म स्कॅन करा'
                  : lang === 'hi'
                    ? 'आसपास का फ्लोर व प्लेटफॉर्म स्कैन करें'
                    : 'Scan Around Me (Floor & Platform)'}
              </span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // FALLBACK VIEW (only shown briefly before camera starts OR if camera permission denied)
  return (
    <div className="h-full min-h-0 gt-slate-camera-surface flex flex-col justify-between overflow-hidden px-4 py-4">
      <header className="flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            stopCameraTracks();
            setMetroAiOpen(false);
            navigate('/');
          }}
          aria-label={t.navHome}
          className="gt-icon-btn"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[var(--pink)] text-[var(--white)] text-xs font-extrabold">
          <Mic className="w-3.5 h-3.5" />
          <span>{metroAiLiveActive ? 'Spatial AI Live' : t.guideTitle}</span>
        </div>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          aria-label={t.guideUploadBtn}
          className="gt-icon-btn"
        >
          <Upload className="w-4 h-4" />
        </button>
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
                ? 'स्टेशन फ्लोर व प्लॅटफॉर्म गाईड सुरू होत आहे…'
                : lang === 'hi'
                  ? 'स्टेशन फ्लोर व प्लेटफॉर्म गाइड शुरू हो रहा है…'
                  : 'Starting Spatial Station Guide…'}
          </h1>
          <p className="text-xs font-medium text-[var(--navy-muted)] mt-1.5 max-w-[290px] mx-auto leading-relaxed">
            {cameraDenied
              ? 'Upload a station photo, type a sign, or speak — AI will tell you your exact floor, UP/DOWN escalator, and Platform 1 or 2.'
              : 'Pan across escalators, ceilings, boards, or District Court levels to find your exact floor & platform.'}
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
        </div>

        {typeModalOpen && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (manualText.trim()) {
                void runSpatialAnalysis({ signText: manualText.trim() });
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

        {(activeCaption || hudFloor || hudPlatform) && (
          <div className="w-full max-w-[340px] rounded-[16px] bg-[var(--white)] text-[var(--ink)] p-3.5 text-left space-y-2">
            {(hudFloor || hudAction) && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-[var(--ink)] truncate">
                  {hudFloor || guideResult?.station}
                </span>
                {renderVerticalBadge(hudAction)}
              </div>
            )}
            {hudPlatform && (
              <div className="text-xs font-extrabold text-[var(--pink)]">
                {hudPlatform}
                {hudSide ? ` · ${hudSide}` : ''}
              </div>
            )}
            {activeCaption && <p className="text-xs font-bold leading-snug m-0">{activeCaption}</p>}
            {guideResult?.active_warning && (
              <div className="text-xs font-extrabold text-[var(--red)] flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{guideResult.active_warning}</span>
              </div>
            )}
            {activeCaption && (
              <button
                type="button"
                onClick={() => void speakWithGeminiOrBrowser({ text: activeCaption, lang })}
                className="text-xs font-extrabold text-[var(--pink)] inline-flex items-center gap-1"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>{t.speakAloudBtn}</span>
              </button>
            )}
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
  );
};
