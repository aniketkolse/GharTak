import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Upload,
  ShieldCheck,
  Volume2,
  AlertTriangle,
  Play,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { TakuMascot } from '../components/TakuMascot';
import { blurFacesOnDevice } from '../lib/privacyBlur';
import { speakWithGeminiOrBrowser, stopActiveSpeech } from '../lib/audio';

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
    goBack,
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
    metroAiThinking,
    metroAiCaption,
    metroAiUserTranscript,
    metroAiHistory,
    appendMetroAiMessage,
    sendLiveVisionFrame,
    showToast,
    dpdpConsent,
  } = useApp();

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraDenied, setCameraDenied] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [speakingFallback, setSpeakingFallback] = useState(false);
  const [aiPaused, setAiPaused] = useState(false);
  const [guideResult, setGuideResult] = useState<SignGuideResult | null>(null);
  const [facesBlurredCount, setFacesBlurredCount] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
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
    stopActiveSpeech();
    stopCameraTracks();
    setMetroAiOpen(false);
    goBack('/');
  }, [goBack, setMetroAiOpen, stopCameraTracks]);

  const handleToggleAiPause = useCallback(() => {
    if (aiPaused) {
      setAiPaused(false);
      openMetroAiSession({ autoMic: true, mode: 'guide' });
    } else {
      setAiPaused(true);
      setSpeakingFallback(false);
      stopActiveSpeech();
      setMetroAiOpen(false);
    }
  }, [aiPaused, openMetroAiSession, setMetroAiOpen]);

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
      showToast('Camera unavailable — upload a sign photo or speak to Metro AI.');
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
    if (!dpdpConsent.cameraVoiceAi) {
      setAiPaused(true);
      showToast(
        lang === 'mr'
          ? 'गोपनीयता सेटिंग्जमध्ये कॅमेरा आणि AI संमती बंद आहे.'
          : lang === 'hi'
            ? 'गोपनीयता सेटिंग्स में कैमरा और AI सहमति बंद है।'
            : 'Camera & Voice AI consent is paused in Privacy & Security.'
      );
      return;
    }
    void startCamera();
    openMetroAiSession({ autoMic: true, mode: 'guide' });

    return () => {
      stopCameraTracks();
      setMetroAiOpen(false);
    };
    // Run once when entering Camera Guide
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-scroll floating Metro AI chat window to latest reply (deferred via rAF)
  const isThinking = analyzing || metroAiThinking;
  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      const el = chatScrollRef.current;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [metroAiHistory.length, metroAiCaption, metroAiUserTranscript, guideResult, isThinking]);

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

  // Live background vision loop: blurs faces on-device, streams <= 1 FPS JPEG to Metro AI (halted while paused)
  useEffect(() => {
    if (!cameraActive || aiPaused) return;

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
    aiPaused,
    metroAiLiveActive,
    metroAiSpeaking,
    sendLiveVisionFrame,
    captureBlurredFrame,
    activeTripSummary,
  ]);

  // One-shot sign analysis via Metro AI (/api/sign) for uploaded photos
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
      if (data.guide.spoken_guidance) {
        appendMetroAiMessage('assistant', data.guide.spoken_guidance);
        if (!metroAiSpeaking) {
          setSpeakingFallback(true);
          void speakWithGeminiOrBrowser({
            text: data.guide.spoken_guidance,
            lang,
          }).finally(() => setSpeakingFallback(false));
        }
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not guide right now.');
    } finally {
      setAnalyzing(false);
    }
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

  const isSpeaking = !aiPaused && (metroAiSpeaking || speakingFallback);
  const recentMessages = metroAiHistory.slice(-2);
  const takuVariant = isSpeaking
    ? 'pink-happy'
    : !aiPaused && metroAiLiveActive
      ? 'listening'
      : 'pink-happy';

  const endTripLabel =
    lang === 'mr' ? 'प्रवास संपवा' : lang === 'hi' ? 'यात्रा समाप्त' : 'End Trip';

  const topStatusText = aiPaused
    ? lang === 'mr'
      ? 'थांबवले · सुरू करा'
      : lang === 'hi'
        ? 'रुका हुआ · शुरू करें'
        : 'Paused · Tap to talk'
    : isThinking
      ? lang === 'mr'
        ? 'विचार करत आहे'
        : lang === 'hi'
          ? 'सोच रहा है'
          : 'Thinking'
      : isSpeaking
        ? lang === 'mr'
          ? 'बोलत आहे · थांबवा'
          : lang === 'hi'
            ? 'बोल रहा है · रोकें'
            : 'Speaking · Tap to pause'
        : metroAiLiveActive
          ? lang === 'mr'
            ? 'ऐकत आहे · थांबवा'
            : lang === 'hi'
              ? 'सुन रहा है · रोकें'
              : 'Hearing · Tap to pause'
          : lang === 'mr'
            ? 'सुरू होत आहे…'
            : lang === 'hi'
              ? 'शुरू हो रहा है…'
              : 'Connecting…';

  // Top Metro AI Hearing Pill (Tap to Pause / Tap Again to Resume Talking)
  const renderMetroAiTopPill = () => (
    <button
      type="button"
      onClick={handleToggleAiPause}
      aria-pressed={!aiPaused}
      aria-live="polite"
      aria-label={`${t.metroAiBtn} — ${topStatusText}`}
      className="pl-1.5 pr-3.5 py-1.5 rounded-full bg-[var(--white)]/92 text-[var(--ink)] border border-[var(--pink-border-soft)] backdrop-blur-md inline-flex items-center gap-2.5 shadow-[var(--shadow-hard)] min-w-0 text-left active:scale-95 transition-transform [contain:layout_style]"
    >
      {/* Animated Metro AI Logo with Speaking/Hearing Pulse Halo */}
      <div className="relative w-8 h-8 flex items-center justify-center shrink-0">
        {!aiPaused && (isSpeaking || metroAiLiveActive) && (
          <span
            aria-hidden="true"
            className={`absolute inset-0 rounded-full gt-pulse-ring pointer-events-none ${
              isSpeaking ? 'bg-[var(--pink-mid)]/40' : 'bg-[var(--green-halo)]/35'
            }`}
          />
        )}
        <span className="relative z-10 w-8 h-8 rounded-full bg-gradient-to-b from-[var(--white)] to-[var(--pink-soft)] border-[1.5px] border-[var(--pink-mid)]/80 flex items-center justify-center shadow-sm overflow-hidden">
          <TakuMascot variant={takuVariant} size="xs" className="w-6 h-6" />
        </span>
      </div>

      {/* Label + Live Status */}
      <div className="min-w-0 leading-tight">
        <div className="text-[11.5px] font-extrabold text-[var(--ink)] truncate">
          {t.metroAiBtn}
        </div>
        <div className="text-[10px] font-bold text-[var(--pink)] truncate">
          {topStatusText}
        </div>
      </div>

      {/* Paused Play Indicator OR Speaking/Hearing Wave Bars OR 3-Dot Floating Thinking Wave */}
      <div className="flex items-center shrink-0 pl-0.5" aria-hidden="true">
        {aiPaused ? (
          <span className="w-5 h-5 rounded-full bg-[var(--pink)] text-[var(--white)] inline-flex items-center justify-center">
            <Play className="w-2.5 h-2.5 fill-current ml-0.5" />
          </span>
        ) : isThinking ? (
          <div className="inline-flex items-center gap-1">
            {[0, 1, 2].map((dotIdx) => (
              <span
                key={dotIdx}
                className="w-1.5 h-1.5 rounded-full bg-[var(--pink-cheek)] gt-dot-wave"
                style={{ animationDelay: `${dotIdx * 160}ms` }}
              />
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-[2.5px] h-4">
            {[0, 1, 2, 3].map((i) => (
              <span
                key={i}
                className={`w-[2.5px] rounded-full ${
                  isSpeaking
                    ? 'bg-[var(--pink-cheek)] gt-eq-bar h-4'
                    : metroAiLiveActive
                      ? 'bg-[var(--green-halo)] gt-eq-bar h-3'
                      : 'bg-[var(--yellow)] h-1.5'
                }`}
                style={{ animationDelay: `${i * 95}ms` }}
              />
            ))}
          </div>
        )}
      </div>
    </button>
  );

  // Small Auto-Sizing Floating Metro AI Chat Window (Zero Mic/Text Controls — Pure Live AI Chat UI)
  const renderFloatingAiChatWindow = () => {
    const hasConversation =
      recentMessages.length > 0 ||
      Boolean(metroAiUserTranscript.trim()) ||
      Boolean(metroAiCaption.trim()) ||
      Boolean(guideResult?.active_warning) ||
      isThinking;

    return (
      <section
        aria-label="Metro AI Live Camera Replies"
        className="relative z-20 mx-3 mb-3 shrink-0 rounded-[18px] bg-[var(--cream)]/92 backdrop-blur-md border border-[var(--line)] shadow-[0_10px_26px_rgba(22,22,34,0.22)] overflow-hidden transition-all duration-200 [contain:layout_style] lg:mx-auto lg:max-w-[860px] lg:mb-5 lg:w-[calc(100%-2rem)]"
      >
        <div
          ref={chatScrollRef}
          aria-live="polite"
          className="max-h-[126px] overflow-y-auto gt-no-scrollbar px-2.5 py-2 flex flex-col gap-1.5"
        >
          {!hasConversation ? (
            <div className="flex items-end justify-start">
              <div className="rounded-[14px] rounded-bl-[5px] bg-[var(--white)] border border-[var(--line)] px-3 py-1.5 text-[11.5px] font-medium text-[var(--muted)] leading-snug">
                {lang === 'mr'
                  ? 'पाटीकडे कॅमेरा धरा — Metro AI पाहून आणि ऐकून इथे उत्तर देईल.'
                  : lang === 'hi'
                    ? 'साइन की ओर कैमरा दिखाएं — Metro AI देखकर और सुनकर यहाँ जवाब देगा।'
                    : 'Point at any sign — Metro AI watches, listens, and replies here.'}
              </div>
            </div>
          ) : (
            <>
              {recentMessages.map((item) => (
                <div
                  key={item.id}
                  className={`flex items-end gap-1.5 ${
                    item.role === 'user' ? 'justify-end' : 'justify-start'
                  }`}
                >
                  <div
                    className={`max-w-[88%] rounded-[15px] px-3 py-1.5 text-[12px] leading-snug ${
                      item.role === 'user'
                        ? 'bg-[var(--pink)] text-[var(--white)] font-semibold rounded-br-[5px]'
                        : 'bg-[var(--white)] text-[var(--ink)] border border-[var(--line)] font-medium rounded-bl-[5px]'
                    }`}
                  >
                    <div className="flex items-start gap-1.5">
                      <span className="break-words">{item.text}</span>
                      {item.role === 'assistant' && (
                        <button
                          type="button"
                          onClick={() => void speakWithGeminiOrBrowser({ text: item.text, lang })}
                          aria-label={t.speakAloudBtn}
                          className="w-5 h-5 rounded-full bg-[var(--cream)] text-[var(--muted)] hover:bg-[var(--pink-soft)] hover:text-[var(--pink)] flex items-center justify-center shrink-0 mt-0.5 transition-colors"
                        >
                          <Volume2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}

              {/* Live Streaming User Voice Bubble */}
              {metroAiUserTranscript.trim() && (
                <div className="flex items-end justify-end">
                  <div className="max-w-[88%] rounded-[15px] rounded-br-[5px] px-3 py-1.5 text-[12px] leading-snug bg-[var(--pink)] text-[var(--white)] font-semibold flex items-start gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--yellow)] animate-pulse shrink-0 mt-1.5" />
                    <span className="break-words">{metroAiUserTranscript.trim()}</span>
                  </div>
                </div>
              )}

              {/* Live Streaming Metro AI Vision & Voice Reply Bubble */}
              {metroAiCaption.trim() && (
                <div className="flex items-end justify-start">
                  <div className="max-w-[88%] rounded-[15px] rounded-bl-[5px] px-3 py-1.5 text-[12px] leading-snug bg-[var(--white)] text-[var(--ink)] border border-[var(--pink)]/35 font-medium flex items-start gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--pink)] animate-pulse shrink-0 mt-1.5" />
                    <span className="break-words">{metroAiCaption.trim()}</span>
                  </div>
                </div>
              )}

              {/* Active Exit Warning Strip if Sign Read Found One */}
              {guideResult?.active_warning && (
                <div className="rounded-[10px] bg-[var(--yellow-soft)] border border-[var(--orange)]/35 px-2.5 py-1 text-[11px] font-bold text-[var(--ink)] flex items-center gap-1.5">
                  <AlertTriangle className="w-3 h-3 text-[var(--orange-ink)] shrink-0" />
                  <span className="truncate">{guideResult.active_warning}</span>
                </div>
              )}

              {/* Right-Side 3-Dot Floating Wave Thinking Indicator */}
              {isThinking && (
                <div className="flex items-center justify-end" role="status" aria-live="polite">
                  <div className="rounded-[15px] rounded-br-[5px] bg-[var(--white)] border border-[var(--pink)]/25 shadow-[var(--shadow-hard-small)] px-3 py-1.5 inline-flex items-center gap-2 text-[11px] font-semibold text-[var(--muted)]">
                    <span>
                      {analyzing
                        ? lang === 'mr'
                          ? 'पाटी वाचत आहे'
                          : lang === 'hi'
                            ? 'साइन पढ़ रहा है'
                            : 'Reading sign'
                        : lang === 'mr'
                          ? 'विचार करत आहे'
                          : lang === 'hi'
                            ? 'सोच रहा है'
                            : 'Thinking'}
                    </span>
                    <span className="inline-flex items-center gap-1 pt-0.5" aria-hidden="true">
                      {[0, 1, 2].map((dotIdx) => (
                        <span
                          key={dotIdx}
                          className="w-1.5 h-1.5 rounded-full bg-[var(--pink)] gt-dot-wave"
                          style={{ animationDelay: `${dotIdx * 160}ms` }}
                        />
                      ))}
                    </span>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    );
  };

  return (
    <div className="h-full min-h-0 relative bg-[var(--slate)] overflow-hidden flex flex-col justify-between">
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
          {/* Minimal Floating Top Bar: 1-Step Back + Animated Metro AI Hearing Pill + Luxury End Trip */}
          <div className="relative z-10 px-3 pt-3 lg:px-6 lg:pt-5 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCutCamera}
              aria-label={t.backBtnLabel}
              className="gt-icon-btn !w-10 !h-10 !bg-[var(--white)]/92 !text-[var(--ink)] !border-[var(--line)] backdrop-blur-md"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            {renderMetroAiTopPill()}

            <div className="flex items-center gap-1.5 shrink-0">
              {hasActiveTrip && (
                <button
                  type="button"
                  onClick={() => endActiveTrip()}
                  className="gt-btn-end-trip-glass min-h-[38px] px-3 rounded-[12px] text-[11px] inline-flex items-center justify-center"
                >
                  {endTripLabel}
                </button>
              )}
              <div
                title={t.guidePrivacyBadge}
                className="min-h-[38px] px-2.5 rounded-full bg-[var(--white)]/92 text-[var(--green)] border border-[var(--green-border-soft)] backdrop-blur-md inline-flex items-center gap-1 text-[11px] font-bold gt-num"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--green-halo)] shrink-0" />
                {facesBlurredCount > 0 && <span>{facesBlurredCount}</span>}
              </div>
            </div>
          </div>

          {/* Open Live Rear Camera Viewfinder Center Spacer */}
          <div className="flex-1 min-h-0 pointer-events-none" />

          {/* Auto-Adjusting Floating Metro AI Reply Window */}
          {renderFloatingAiChatWindow()}
        </>
      ) : (
        /* FALLBACK VIEW (briefly while camera opens OR if camera permission denied) */
        <div className="h-full min-h-0 gt-slate-camera-surface flex flex-col justify-between overflow-hidden">
          <header className="flex items-center justify-between gap-2 px-3 pt-3 lg:px-6 lg:pt-5 shrink-0">
            <button
              type="button"
              onClick={handleCutCamera}
              aria-label={t.backBtnLabel}
              className="gt-icon-btn !w-10 !h-10"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            {renderMetroAiTopPill()}

            <div className="flex items-center gap-1.5 shrink-0">
              {hasActiveTrip && (
                <button
                  type="button"
                  onClick={() => endActiveTrip()}
                  className="gt-btn-end-trip-glass min-h-[38px] px-3 rounded-[12px] text-[11px] inline-flex items-center justify-center"
                >
                  {endTripLabel}
                </button>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label={t.guideUploadBtn}
                className="gt-icon-btn !w-10 !h-10"
              >
                <Upload className="w-4 h-4" />
              </button>
            </div>
          </header>

          <div className="flex-1 min-h-0 flex flex-col items-center justify-center text-center gap-3.5 px-5">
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
                  ? 'Upload a station sign photo or speak — Metro AI will guide your next step.'
                  : 'Point at any station board or exit sign — Metro AI watches and guides you by voice.'}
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
            </div>

            <div className="flex items-center justify-center gap-1.5 text-[11px] font-bold text-[var(--navy-muted)]">
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--green-halo)]" />
              <span>{t.guidePrivacyBadge}</span>
            </div>
          </div>

          {/* Same Floating Auto-Sizing Metro AI Reply Window in Fallback View */}
          {renderFloatingAiChatWindow()}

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
