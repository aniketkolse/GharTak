import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  X,
  Camera,
  Upload,
  ShieldCheck,
  Volume2,
  AlertTriangle,
  Keyboard,
  Mic,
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
const AUTO_SCAN_CUE_MS = 4500; // Proactive brief scene scan cue every ~4.5s when AI is idle

export const GuideCamera: React.FC = () => {
  const {
    lang,
    t,
    navigate,
    nearestStation,
    liveReports,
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

  // Live background vision loop: blurs faces on-device, streams <= 1 FPS JPEG to Metro AI,
  // and issues a quiet [AUTO-SCAN] prompt every ~4.5s while idle. Never saves frames.
  useEffect(() => {
    if (!cameraActive) return;

    const timer = window.setInterval(async () => {
      const vid = videoRef.current;
      if (!vid || vid.readyState < 2 || processingFrameRef.current) return;
      processingFrameRef.current = true;
      try {
        if (!canvasRef.current) {
          canvasRef.current = document.createElement('canvas');
        }
        const canvas = canvasRef.current;
        const w = Math.min(640, vid.videoWidth || 640);
        const h = Math.round((w * (vid.videoHeight || 480)) / Math.max(1, vid.videoWidth || 640));
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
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

        if (!base64Jpeg) return;

        const now = Date.now();
        const shouldAutoScan =
          metroAiLiveActive &&
          !metroAiSpeaking &&
          now - lastAutoScanMsRef.current >= AUTO_SCAN_CUE_MS;

        if (shouldAutoScan) {
          lastAutoScanMsRef.current = now;
          sendLiveVisionFrame(
            base64Jpeg,
            '[AUTO-SCAN] Briefly guide me on any stair, escalator, lift, sign, ticket counter, platform, or District Court up/down level change visible now.'
          );
        } else if (metroAiLiveActive) {
          sendLiveVisionFrame(base64Jpeg);
        }
      } catch {
        // Ignore single dropped frame
      } finally {
        processingFrameRef.current = false;
      }
    }, FRAME_STREAM_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [cameraActive, metroAiLiveActive, metroAiSpeaking, sendLiveVisionFrame]);

  // Fallback one-shot analysis (when camera permission denied and user uploads or types)
  const runFallbackAnalysis = async (payload: { blob?: Blob; signText?: string }) => {
    if (!payload.blob && !payload.signText?.trim()) return;
    setAnalyzing(true);
    try {
      const fd = new FormData();
      fd.append('lang', lang);
      fd.append('mode', 'sign');
      if (nearestStation?.id) {
        fd.append('stationId', nearestStation.id);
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
      if (data.guide.spoken_guidance) {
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
      await runFallbackAnalysis({ blob: blurred.blob });
    } catch {
      showToast('Could not read uploaded photo.');
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };

  const activeCaption = metroAiCaption || guideResult?.spoken_guidance || '';
  const isSpeaking = metroAiSpeaking || speakingFallback;

  // HANDS-FREE LIVE CAMERA MODE: Hide all Start Camera / Metro AI / Type / mode buttons on screen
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

        {/* Minimal Floating Header: Exit X + Background AI Waveform Status + Privacy Shield */}
        <div className="relative z-10 px-4 pt-3.5 flex items-center justify-between gap-2">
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
            className="px-3.5 py-2 rounded-full bg-[var(--navy)]/82 text-[var(--white)] border border-[var(--white)]/18 backdrop-blur-md inline-flex items-center gap-2 shadow-[var(--shadow-hard-small)]"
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
              {isSpeaking
                ? 'Speaking…'
                : metroAiLiveActive
                  ? 'Hands-free AI · Speak anytime'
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

        {/* Subtle Center Framing Reticle */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-10 top-1/2 -translate-y-1/2 h-48"
        >
          <span className="absolute top-0 left-0 w-7 h-7 border-t-[3px] border-l-[3px] border-[var(--pink-cheek)]/80 rounded-tl-lg" />
          <span className="absolute top-0 right-0 w-7 h-7 border-t-[3px] border-r-[3px] border-[var(--pink-cheek)]/80 rounded-tr-lg" />
          <span className="absolute bottom-0 left-0 w-7 h-7 border-b-[3px] border-l-[3px] border-[var(--pink-cheek)]/80 rounded-bl-lg" />
          <span className="absolute bottom-0 right-0 w-7 h-7 border-b-[3px] border-r-[3px] border-[var(--pink-cheek)]/80 rounded-br-lg" />
        </div>

        {/* Unobtrusive Transient Live Caption Strip at Bottom (No Dialog, No Control Clutter) */}
        {(metroAiUserTranscript || activeCaption) && (
          <div
            aria-live="polite"
            className="absolute left-3.5 right-3.5 bottom-4 z-10 rounded-[20px] bg-[var(--navy-deep)]/85 backdrop-blur-md border border-[var(--white)]/15 px-4 py-3 text-[var(--white)] shadow-[var(--shadow-hard)]"
          >
            {metroAiUserTranscript && (
              <div className="text-[11px] font-semibold text-[var(--pink-cheek)] truncate mb-0.5">
                &ldquo;{metroAiUserTranscript}&rdquo;
              </div>
            )}
            {activeCaption && (
              <p className="text-sm font-bold leading-snug text-[var(--white)] m-0 line-clamp-3">
                {activeCaption}
              </p>
            )}
          </div>
        )}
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
          <span>{metroAiLiveActive ? 'Background AI Live' : t.guideTitle}</span>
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
            {cameraDenied ? 'Camera permission needed' : 'Starting hands-free camera guide…'}
          </h1>
          <p className="text-xs font-medium text-[var(--navy-muted)] mt-1.5 max-w-[280px] mx-auto leading-relaxed">
            {cameraDenied
              ? 'Upload a photo, type what you see, or just speak — background Metro AI is listening.'
              : 'Point at stairs, lifts, ticket counters, signs, or District Court boards.'}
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
                void runFallbackAnalysis({ signText: manualText.trim() });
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
          <div className="w-full max-w-[340px] rounded-[16px] bg-[var(--white)] text-[var(--ink)] p-3.5 text-left space-y-1.5">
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
  );
};
