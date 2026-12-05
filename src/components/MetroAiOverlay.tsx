import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, Send, Square, Volume2, X, Keyboard } from 'lucide-react';
import {
  useApp,
  type AssistantAction,
  type TripPlanResponsePayload,
} from '../context/AppContext';
import { TakuMascot } from './TakuMascot';
import { safeFetchJson } from '../lib/api';
import {
  createSafeAudioContext,
  decodePcm24kToBuffer,
  float32ToPcm16Base64,
  speakWithGeminiOrBrowser,
  stopActiveSpeech,
} from '../lib/audio';
import type { DoorToDoorPlan } from '../types/doorToDoor';

const INACTIVITY_TIMEOUT_MS = 60_000;
const MIC_ACTIVITY_RMS_THRESHOLD = 0.025;

export const MetroAiOverlay: React.FC = () => {
  const {
    lang,
    t,
    routePath,
    activeView,
    userLocation,
    nearestStation,
    nearestStreet,
    selectedStationId,
    targetStationId,
    liveReports,
    metroAiOpen,
    setMetroAiOpen,
    setMetroAiLiveActive,
    metroAiSpeaking,
    setMetroAiSpeaking,
    setMetroAiCaption,
    setMetroAiUserTranscript,
    metroAiAutoStartMode,
    consumeMetroAiAutoStart,
    registerLiveVisionSender,
    dispatchAppActions,
    applyVoicePlanPayload,
    showToast,
  } = useApp();

  const [promptText, setPromptText] = useState('');
  const [busy, setBusy] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const [liveConnecting, setLiveConnecting] = useState(false);
  const [inputTranscript, setInputTranscript] = useState('');
  const [assistantReply, setAssistantReply] = useState('');
  const [mapInputOpen, setMapInputOpen] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const captureCtxRef = useRef<AudioContext | null>(null);
  const playCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const lastActivityMsRef = useRef<number>(Date.now());
  const sessionModeRef = useRef<'plan' | 'guide'>('plan');
  const autoStartedOnOpenRef = useRef<boolean>(false);
  const routePathRef = useRef<string>(routePath);
  routePathRef.current = routePath;

  const hideOnScreen =
    routePath.startsWith('/onboarding') ||
    routePath.startsWith('/desk') ||
    routePath.startsWith('/team');

  const touchActivity = useCallback(() => {
    lastActivityMsRef.current = Date.now();
  }, []);

  const clearPlaybackQueue = useCallback(() => {
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {
        // ignore stopped nodes
      }
    });
    activeSourcesRef.current.clear();
    setMetroAiSpeaking(false);
    if (playCtxRef.current) {
      nextStartTimeRef.current = playCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  }, [setMetroAiSpeaking]);

  const stopLiveVoice = useCallback(() => {
    setLiveConnected(false);
    setLiveConnecting(false);
    setMetroAiLiveActive(false);
    setMetroAiSpeaking(false);
    clearPlaybackQueue();
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    if (captureCtxRef.current) {
      void captureCtxRef.current.close().catch(() => undefined);
      captureCtxRef.current = null;
    }
    if (playCtxRef.current) {
      void playCtxRef.current.close().catch(() => undefined);
      playCtxRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
  }, [clearPlaybackQueue, setMetroAiLiveActive, setMetroAiSpeaking]);

  useEffect(() => {
    const t = setTimeout(() => {
      setMetroAiLiveActive(liveConnected);
    }, 0);
    return () => clearTimeout(t);
  }, [liveConnected, setMetroAiLiveActive]);

  useEffect(() => {
    setMetroAiCaption(assistantReply);
  }, [assistantReply, setMetroAiCaption]);

  // Register headless JPEG vision frame sender for hands-free Camera Guide
  useEffect(() => {
    const sender = (base64Jpeg: string, cueText?: string): boolean => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return false;
      try {
        ws.send(JSON.stringify({ video: base64Jpeg, mimeType: 'image/jpeg' }));
        if (cueText) {
          ws.send(JSON.stringify({ text: cueText }));
        }
        return true;
      } catch {
        return false;
      }
    };
    registerLiveVisionSender(sender);
    return () => {
      registerLiveVisionSender(null);
    };
  }, [registerLiveVisionSender]);

  useEffect(() => {
    const handlePageHide = () => {
      stopLiveVoice();
    };
    window.addEventListener('beforeunload', handlePageHide);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('beforeunload', handlePageHide);
      window.removeEventListener('pagehide', handlePageHide);
      stopLiveVoice();
    };
  }, [stopLiveVoice]);

  const schedulePcm24kAudio = useCallback(
    (base64Audio: string) => {
      try {
        if (!playCtxRef.current) {
          playCtxRef.current = createSafeAudioContext(24000);
        }
        const ctx = playCtxRef.current;
        if (ctx.state === 'suspended') {
          void ctx.resume();
        }
        const buffer = decodePcm24kToBuffer(ctx, base64Audio);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);

        const now = ctx.currentTime;
        const startAt = Math.max(now + 0.02, nextStartTimeRef.current);
        source.start(startAt);
        nextStartTimeRef.current = startAt + buffer.duration;

        activeSourcesRef.current.add(source);
        setMetroAiSpeaking(true);
        source.onended = () => {
          activeSourcesRef.current.delete(source);
          if (activeSourcesRef.current.size === 0) {
            setMetroAiSpeaking(false);
          }
        };
      } catch {
        // Ignore malformed audio chunk
      }
    },
    [setMetroAiSpeaking]
  );

  const startLiveVoice = useCallback(
    async (explicitMode?: 'plan' | 'guide') => {
      if (liveConnected || liveConnecting) {
        if (!explicitMode) {
          stopLiveVoice();
        }
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        showToast(t.voiceQueryMicUnsupported);
        return;
      }

      touchActivity();
      const modeToUse =
        explicitMode || (routePathRef.current === '/guide' ? 'guide' : sessionModeRef.current || 'plan');
      sessionModeRef.current = modeToUse;

      setLiveConnecting(true);
      setAssistantReply('');
      setInputTranscript('');
      setMetroAiCaption('');
      setMetroAiUserTranscript('');
      stopActiveSpeech();

      try {
        const tokenRes = await safeFetchJson<{ token?: string }>('/api/live-token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lang }),
        });

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        streamRef.current = stream;

        const captureCtx = createSafeAudioContext(16000);
        captureCtxRef.current = captureCtx;
        if (captureCtx.state === 'suspended') {
          await captureCtx.resume();
        }

        playCtxRef.current = createSafeAudioContext(24000);
        nextStartTimeRef.current = playCtxRef.current.currentTime;

        const params = new URLSearchParams({
          lang,
          mode: modeToUse,
        });
        if (nearestStation?.id || selectedStationId) {
          params.set('nearestStation', nearestStation?.id || selectedStationId);
        }
        if (nearestStreet) params.set('street', nearestStreet);
        if (userLocation) {
          params.set('lat', String(userLocation.lat));
          params.set('lng', String(userLocation.lng));
        }
        if (tokenRes.ok && tokenRes.data.token) {
          params.set('token', tokenRes.data.token);
        }

        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${proto}//${window.location.host}/ws/live?${params.toString()}`);
        wsRef.current = ws;

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(String(event.data)) as {
              type?: string;
              audio?: string;
              text?: string;
              error?: string;
              actions?: AssistantAction[];
              planPayload?: {
                plan: TripPlanResponsePayload;
                structuredPlan: DoorToDoorPlan;
                replyText: string;
              } | null;
            };

            if (msg.type === 'ready') {
              touchActivity();
              setLiveConnecting(false);
              setLiveConnected(true);
            } else if (msg.type === 'audio' && msg.audio) {
              touchActivity();
              schedulePcm24kAudio(msg.audio);
            } else if (msg.type === 'interrupted') {
              clearPlaybackQueue();
            } else if (msg.type === 'inputTranscript' && msg.text) {
              touchActivity();
              setInputTranscript(msg.text);
              setMetroAiUserTranscript(msg.text);
              setAssistantReply('');
              setMetroAiCaption('');
            } else if (msg.type === 'outputTranscript' && msg.text) {
              touchActivity();
              const chunk = msg.text;
              setAssistantReply((prev) => `${prev}${prev ? ' ' : ''}${chunk}`.trim());
            } else if (msg.type === 'action') {
              touchActivity();
              if (Array.isArray(msg.actions) && msg.actions.length > 0) {
                dispatchAppActions(msg.actions);
                const navigatedOffMap = msg.actions.some((a) => {
                  if (a.type === 'NAVIGATE' && a.view && a.view !== 'map') return true;
                  return (
                    a.type === 'OPEN_CAMERA' ||
                    a.type === 'OPEN_COMPLAINT' ||
                    a.type === 'PREFILL_REPORT' ||
                    a.type === 'PLAN_ROUTE'
                  );
                });
                if (navigatedOffMap) {
                  setMetroAiOpen(false);
                }
              }
              if (msg.planPayload) {
                applyVoicePlanPayload(msg.planPayload);
                setMetroAiOpen(false);
              }
            } else if (msg.type === 'error' && msg.error) {
              showToast(msg.error);
              stopLiveVoice();
            } else if (msg.type === 'closed') {
              stopLiveVoice();
            }
          } catch {
            // Ignore malformed WS frame
          }
        };

        ws.onerror = () => {
          showToast('Live voice temporarily unavailable — type below instead.');
          stopLiveVoice();
        };

        ws.onclose = () => {
          setLiveConnected(false);
          setLiveConnecting(false);
          setMetroAiLiveActive(false);
          setMetroAiSpeaking(false);
        };

        const sourceNode = captureCtx.createMediaStreamSource(stream);
        const processor = captureCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        processor.onaudioprocess = (ev) => {
          if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
          const floatData = ev.inputBuffer.getChannelData(0);
          let sumSquares = 0;
          for (let i = 0; i < floatData.length; i += 4) {
            sumSquares += floatData[i] * floatData[i];
          }
          const rms = Math.sqrt(sumSquares / Math.max(1, Math.floor(floatData.length / 4)));
          if (rms > MIC_ACTIVITY_RMS_THRESHOLD) {
            touchActivity();
          }
          const pcmBase64 = float32ToPcm16Base64(floatData, captureCtx.sampleRate);
          wsRef.current.send(JSON.stringify({ audio: pcmBase64 }));
        };

        sourceNode.connect(processor);
        processor.connect(captureCtx.destination);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Microphone unavailable.');
        stopLiveVoice();
      }
    },
    [
      applyVoicePlanPayload,
      clearPlaybackQueue,
      dispatchAppActions,
      lang,
      liveConnected,
      liveConnecting,
      nearestStation?.id,
      nearestStreet,
      schedulePcm24kAudio,
      selectedStationId,
      setMetroAiCaption,
      setMetroAiLiveActive,
      setMetroAiOpen,
      setMetroAiSpeaking,
      setMetroAiUserTranscript,
      showToast,
      stopLiveVoice,
      t.voiceQueryMicUnsupported,
      touchActivity,
      userLocation,
    ]
  );

  // Auto-start Live Voice session immediately whenever Metro AI opens (zero extra "Start" tap)
  useEffect(() => {
    if (!metroAiOpen) {
      autoStartedOnOpenRef.current = false;
      setMapInputOpen(false);
      if (liveConnected || liveConnecting) {
        stopLiveVoice();
      }
      return;
    }

    touchActivity();
    const pendingMode = metroAiAutoStartMode ? consumeMetroAiAutoStart() : null;
    if (!autoStartedOnOpenRef.current) {
      autoStartedOnOpenRef.current = true;
      const resolvedMode = pendingMode || (routePath === '/guide' ? 'guide' : 'plan');
      sessionModeRef.current = resolvedMode;
      void startLiveVoice(resolvedMode);
    }
  }, [
    metroAiOpen,
    metroAiAutoStartMode,
    consumeMetroAiAutoStart,
    routePath,
    liveConnected,
    liveConnecting,
    startLiveVoice,
    stopLiveVoice,
    touchActivity,
  ]);

  // 60-second SILENT inactivity auto-stop (no popup, no toast)
  useEffect(() => {
    if (!metroAiOpen && !liveConnected && !liveConnecting) return;

    const timer = window.setInterval(() => {
      if (Date.now() - lastActivityMsRef.current >= INACTIVITY_TIMEOUT_MS) {
        stopLiveVoice();
        setMetroAiOpen(false);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [metroAiOpen, liveConnected, liveConnecting, stopLiveVoice, setMetroAiOpen]);

  const handleCloseOverlay = () => {
    stopLiveVoice();
    setMetroAiOpen(false);
  };

  const runTextCommand = async (rawPrompt: string) => {
    const trimmed = rawPrompt.trim();
    if (trimmed.length < 2 || busy) return;
    touchActivity();
    setBusy(true);
    setInputTranscript(trimmed);
    setMetroAiUserTranscript(trimmed);
    setPromptText('');

    try {
      const res = await safeFetchJson<{
        spoken_reply?: string;
        actions?: AssistantAction[];
        error?: string;
      }>('/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: trimmed,
          currentView: activeView,
          lang,
          selectedStationId,
          targetStationId,
          userCoords: userLocation ? { lat: userLocation.lat, lng: userLocation.lng } : null,
          streetLabel: nearestStreet || undefined,
          activeAlerts: liveReports,
        }),
      });

      if (!res.ok) {
        throw new Error(res.data.error || 'Could not reach Metro AI.');
      }

      const reply = res.data.spoken_reply || '';
      setAssistantReply(reply);
      setMetroAiCaption(reply);

      const acts = res.data.actions ?? [];
      if (acts.length > 0) {
        dispatchAppActions(acts);
        const navigatedOffMap = acts.some((a) => {
          if (a.type === 'NAVIGATE' && a.view && a.view !== 'map') return true;
          return (
            a.type === 'OPEN_CAMERA' ||
            a.type === 'OPEN_COMPLAINT' ||
            a.type === 'PREFILL_REPORT' ||
            a.type === 'PLAN_ROUTE'
          );
        });
        if (navigatedOffMap) {
          setMetroAiOpen(false);
        }
      }

      if (reply) {
        void speakWithGeminiOrBrowser({ text: reply, lang });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Metro AI could not complete request.';
      setAssistantReply(msg);
      showToast(msg);
    } finally {
      setBusy(false);
    }
  };

  if (hideOnScreen || !metroAiOpen) return null;

  // MODE 1: Hands-Free Camera Guide (/guide) — completely headless background voice & vision (zero chat dialog)
  if (routePath === '/guide') {
    return null;
  }

  // MODE 2: Live Map (/map) — compact floating voice waveform pill over the live map (zero chat box/modal)
  if (routePath === '/map') {
    const statusLine = liveConnecting
      ? 'Connecting Metro AI…'
      : metroAiSpeaking
        ? assistantReply || 'Metro AI speaking…'
        : inputTranscript
          ? `"${inputTranscript}"`
          : assistantReply || (liveConnected ? t.listeningLive : 'Metro AI ready');

    return (
      <div
        role="region"
        aria-label={t.metroAiBtn}
        onPointerDown={touchActivity}
        className="absolute left-3 right-3 top-[118px] z-40 pointer-events-none flex flex-col items-center gap-2"
      >
        <div className="pointer-events-auto max-w-[390px] w-full rounded-full bg-[var(--navy)]/95 backdrop-blur-md text-[var(--white)] border border-[var(--navy-line)] shadow-[var(--shadow-hard)] px-3 py-2 flex items-center gap-2.5 gt-sheet-rise">
          <button
            type="button"
            onClick={() => void startLiveVoice('plan')}
            aria-label={liveConnected ? t.liveVoiceStop : t.liveVoiceStart}
            className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-colors ${
              liveConnected
                ? 'bg-[var(--pink)] text-[var(--white)]'
                : 'bg-[var(--navy-surface)] text-[var(--pink-cheek)]'
            }`}
          >
            {liveConnected ? (
              <div className="flex items-center gap-[2.5px] h-4" aria-hidden="true">
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className={`w-[3px] rounded-full bg-[var(--white)] ${
                      metroAiSpeaking || liveConnected ? 'gt-eq-bar h-4' : 'h-2 opacity-60'
                    }`}
                    style={{ animationDelay: `${i * 85}ms` }}
                  />
                ))}
              </div>
            ) : (
              <Mic className="w-4 h-4" />
            )}
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-extrabold text-[var(--pink-cheek)] uppercase tracking-wider">
                {liveConnecting
                  ? 'Starting'
                  : metroAiSpeaking
                    ? 'Speaking'
                    : liveConnected
                      ? 'AI Live'
                      : 'Paused'}
              </span>
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--green-halo)] animate-pulse" />
            </div>
            <p className="text-xs font-semibold text-[var(--white)] truncate m-0">
              {statusLine}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setMapInputOpen((v) => !v)}
            aria-label="Type to Metro AI"
            className="w-9 h-9 rounded-full bg-[var(--navy-surface)] text-[var(--navy-muted)] hover:text-[var(--white)] flex items-center justify-center shrink-0"
          >
            <Keyboard className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleCloseOverlay}
            aria-label="Stop Metro AI"
            className="w-9 h-9 rounded-full bg-[var(--white)]/12 text-[var(--white)] hover:bg-[var(--red)] flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {mapInputOpen && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runTextCommand(promptText);
              setMapInputOpen(false);
            }}
            className="pointer-events-auto max-w-[390px] w-full flex items-center gap-2 bg-[var(--white)] rounded-[16px] p-1.5 border border-[var(--line)] shadow-[var(--shadow-hard)]"
          >
            <input
              type="text"
              value={promptText}
              onChange={(e) => {
                touchActivity();
                setPromptText(e.target.value);
              }}
              placeholder={t.takuOrbPlaceholder}
              autoFocus
              className="gt-input flex-1 !min-h-[40px] text-xs"
            />
            <button
              type="submit"
              disabled={busy || promptText.trim().length < 2}
              aria-label="Send"
              className="min-h-[40px] px-3.5 rounded-[12px] bg-[var(--pink)] text-[var(--white)] inline-flex items-center justify-center disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        )}
      </div>
    );
  }

  // MODE 3: Minimal Auto-Starting Metro AI Voice Sheet (zero clutter, zero quick-chip bloat)
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.metroAiBtn}
      onPointerDown={touchActivity}
      onKeyDown={touchActivity}
      className="absolute inset-0 z-50 bg-[var(--ink)]/50 backdrop-blur-[3px] flex items-end justify-center p-3"
    >
      <div className="gt-card gt-sheet-rise bg-[var(--white)] w-full p-5 flex flex-col gap-4 rounded-[26px]">
        {/* Minimal Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                liveConnected
                  ? 'bg-[var(--green-halo)] animate-pulse'
                  : liveConnecting
                    ? 'bg-[var(--yellow)] animate-pulse'
                    : 'bg-[var(--muted)]'
              }`}
            />
            <span className="text-[15px] font-extrabold text-[var(--ink)] truncate">
              {t.metroAiBtn}
            </span>
          </div>

          <button
            type="button"
            onClick={handleCloseOverlay}
            aria-label="Close Metro AI"
            className="gt-icon-btn !w-10 !h-10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Animated Voice Orb + Waveform Centerpiece */}
        <div className="flex flex-col items-center justify-center text-center py-2 gap-3">
          <div className="relative flex items-center justify-center w-28 h-28">
            {liveConnected && (
              <>
                <span
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full bg-[var(--pink-soft)] gt-pulse-ring"
                />
                <span
                  aria-hidden="true"
                  className="absolute inset-3 rounded-full bg-[var(--pink)]/15 gt-pulse-ring"
                  style={{ animationDelay: '-0.8s' }}
                />
              </>
            )}

            <button
              type="button"
              onClick={() => void startLiveVoice()}
              disabled={liveConnecting}
              aria-label={liveConnected ? t.liveVoiceStop : t.liveVoiceStart}
              className={`relative z-10 w-20 h-20 rounded-full flex items-center justify-center shadow-[var(--shadow-hard-pink)] active:scale-95 transition-all ${
                liveConnected
                  ? 'bg-[var(--pink)] text-[var(--white)]'
                  : 'bg-[var(--navy)] text-[var(--white)]'
              }`}
            >
              <TakuMascot
                variant={liveConnected || metroAiSpeaking ? 'listening' : 'mini-orb'}
                size="sm"
              />
            </button>
          </div>

          {/* Animated Waveform Bars */}
          <div className="flex items-center justify-center gap-1.5 h-5" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5, 6].map((i) => (
              <span
                key={i}
                className={`w-1 rounded-full ${
                  metroAiSpeaking
                    ? 'bg-[var(--pink)] gt-eq-bar h-5'
                    : liveConnected
                      ? 'bg-[var(--navy)] gt-eq-bar h-4'
                      : 'bg-[var(--line)] h-2'
                }`}
                style={
                  liveConnected || metroAiSpeaking
                    ? { animationDelay: `${i * 75}ms` }
                    : undefined
                }
              />
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs font-extrabold text-[var(--muted)]">
            <span>
              {liveConnecting
                ? 'Connecting voice…'
                : metroAiSpeaking
                  ? 'Speaking…'
                  : liveConnected
                    ? t.listeningLive
                    : 'Voice paused — tap orb or type'}
            </span>
            {liveConnected && (
              <button
                type="button"
                onClick={stopLiveVoice}
                aria-label={t.liveVoiceStop}
                className="px-2.5 py-1 rounded-full bg-[var(--red-soft)] text-[var(--red)] text-[11px] font-extrabold inline-flex items-center gap-1"
              >
                <Square className="w-2.5 h-2.5 fill-current" />
                <span>Stop</span>
              </button>
            )}
          </div>
        </div>

        {/* Minimal Live Transcript & Reply (Only When Present) */}
        {(inputTranscript || assistantReply) && (
          <div className="rounded-[16px] bg-[var(--cream)] border border-[var(--line)] px-3.5 py-2.5 flex flex-col gap-1.5 max-h-[120px] overflow-y-auto">
            {inputTranscript && (
              <div className="text-xs font-semibold text-[var(--muted)]">
                &ldquo;{inputTranscript}&rdquo;
              </div>
            )}
            {assistantReply && (
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-bold text-[var(--ink)] leading-snug m-0">
                  {assistantReply}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    touchActivity();
                    void speakWithGeminiOrBrowser({ text: assistantReply, lang });
                  }}
                  aria-label={t.speakAloudBtn}
                  className="w-8 h-8 rounded-full bg-[var(--pink-soft)] text-[var(--pink)] flex items-center justify-center shrink-0"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Type Underneath Anytime */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runTextCommand(promptText);
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={promptText}
            onChange={(e) => {
              touchActivity();
              setPromptText(e.target.value);
            }}
            placeholder={t.takuOrbPlaceholder}
            aria-label={t.takuOrbLabel}
            className="gt-input flex-1 text-xs"
          />
          <button
            type="submit"
            disabled={busy || promptText.trim().length < 2}
            aria-label="Send command to Metro AI"
            className="min-h-[46px] px-4 rounded-[14px] bg-[var(--pink)] text-[var(--white)] shadow-[var(--shadow-hard-pink)] inline-flex items-center justify-center disabled:opacity-50"
          >
            {busy ? (
              <span className="w-4 h-4 rounded-full border-2 border-[var(--white)] border-t-transparent animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
