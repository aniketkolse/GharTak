import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Send,
  Volume2,
  X,
  MessageSquare,
  Trash2,
  ChevronUp,
  Maximize2,
  Minimize2,
  Sparkles,
  CircleStop,
} from 'lucide-react';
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
import { formatDistance } from '../lib/distance';
import type { DoorToDoorPlan } from '../types/doorToDoor';

const INACTIVITY_TIMEOUT_MS = 120_000; // 2 minutes persistent stay-open timeout
const MIC_ACTIVITY_RMS_THRESHOLD = 0.025;

const ListeningZigzagWave: React.FC<{
  active: boolean;
  level?: number;
  compact?: boolean;
}> = ({ active, level = 0.45, compact = false }) => {
  const width = compact ? 42 : 76;
  const height = compact ? 18 : 22;
  const scaleY = active ? Math.min(1.35, Math.max(0.55, 0.65 + level * 1.1)) : 0.25;
  return (
    <div
      className="overflow-hidden inline-flex items-center shrink-0"
      style={{ width, height }}
      aria-hidden="true"
    >
      <svg
        width={width * 2}
        height={height}
        viewBox="0 0 120 24"
        fill="none"
        className={active ? 'gt-zigzag-flow' : ''}
        style={{
          transform: `scaleY(${scaleY.toFixed(2)})`,
          transformOrigin: 'center',
          transition: 'transform 90ms ease-out',
        }}
      >
        <polyline
          points="0,12 6,4 12,20 18,4 24,20 30,4 36,20 42,4 48,20 54,4 60,12 66,4 72,20 78,4 84,20 90,4 96,20 102,4 108,20 114,4 120,12"
          stroke="var(--pink)"
          strokeWidth={compact ? 2.4 : 2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </svg>
    </div>
  );
};

export const MetroAiOverlay: React.FC = () => {
  const {
    lang,
    t,
    routePath,
    activeView,
    userLocation,
    manualOriginCoords,
    manualOriginText,
    nearestStation,
    nearestStreet,
    selectedStationId,
    targetStationId,
    liveReports,
    latestTripResult,
    activeDoorToDoorPlan,
    isTripNavigating,
    focusedStreetPoint,
    metroAiOpen,
    setMetroAiOpen,
    metroAiMinimized,
    setMetroAiMinimized,
    setMetroAiLiveActive,
    metroAiSpeaking,
    setMetroAiSpeaking,
    setMetroAiCaption,
    setMetroAiUserTranscript,
    metroAiHistory,
    appendMetroAiMessage,
    clearMetroAiHistory,
    metroAiAutoStartMode,
    consumeMetroAiAutoStart,
    registerLiveVisionSender,
    dispatchAppActions,
    applyVoicePlanPayload,
    endActiveTrip,
    showToast,
  } = useApp();

  const [promptText, setPromptText] = useState('');
  const [busy, setBusy] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const [liveConnecting, setLiveConnecting] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [inputTranscript, setInputTranscript] = useState('');
  const [assistantReply, setAssistantReply] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const standbyWsRef = useRef<WebSocket | null>(null);
  const standbyReadyRef = useRef<boolean>(false);
  const standbyLangRef = useRef<string>('');
  const standbyModeRef = useRef<'plan' | 'guide'>('plan');
  const standbyKeepaliveRef = useRef<number | null>(null);
  const lastMicUiMsRef = useRef<number>(0);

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

  // Refs for flushing finalized voice turns into session history safely
  const pendingUserTurnRef = useRef<string>('');
  const pendingAssistantTurnRef = useRef<string>('');
  const historyScrollRef = useRef<HTMLDivElement | null>(null);
  const fullChatScrollRef = useRef<HTMLDivElement | null>(null);

  const hideOnScreen =
    routePath.startsWith('/onboarding') ||
    routePath.startsWith('/desk') ||
    routePath.startsWith('/team');

  const effectiveCoords = useMemo(
    () =>
      manualOriginCoords ||
      (userLocation ? { lat: userLocation.lat, lng: userLocation.lng } : null),
    [manualOriginCoords, userLocation]
  );

  // Compact active trip summary so Metro AI always knows where the rider is heading & how to switch lines
  const activeTripSummary = useMemo(() => {
    const d =
      latestTripResult?.structuredPlan?.status === 'ok'
        ? latestTripResult.structuredPlan
        : activeDoorToDoorPlan?.status === 'ok'
          ? activeDoorToDoorPlan
          : null;

    if (d) {
      const m = d.metroLeg;
      const busRoutes = Array.from(new Set((d.pmpmlOption?.matches ?? []).map((b) => b.routeNumber)));
      const busInfo = busRoutes.length > 0 ? ` | PMPML Bus: ${busRoutes.join(', ')}` : '';
      const autoFare = ` | Fair Auto: Rs ${d.autoOption.finalFareInr} (${formatDistance(d.autoOption.distanceKm)})`;
      if (m) {
        const linesText = m.linesUsed.length > 0 ? m.linesUsed.join(' -> ') : 'Pune Metro';
        const interchange = m.interchangeNote ? ` | Interchange: ${m.interchangeNote}` : '';
        return `Active Trip to ${d.destination.name}: Board ${m.boardingStation.name} -> Alight ${m.alightingStation.name} (${m.stopsCount} stops, ${linesText}, Exit: ${m.recommendedExit.label})${interchange}${autoFare}${busInfo}`;
      }
      return `Direct Trip to ${d.destination.name}: ${formatDistance(d.autoOption.distanceKm)}${autoFare}${busInfo}`;
    }

    if (latestTripResult?.plan) {
      const p = latestTripResult.plan;
      const interchange = p.interchange_note ? ` | Interchange: ${p.interchange_note}` : '';
      return `Active Trip: ${p.origin_station.name} -> ${p.destination_station.name} (Exit: ${p.destination_station.recommended_exit})${interchange} | Fair Auto: Rs ${p.fair_fare.estimated_inr}`;
    }

    return '';
  }, [activeDoorToDoorPlan, latestTripResult]);

  const activeTripSummaryRef = useRef(activeTripSummary);
  activeTripSummaryRef.current = activeTripSummary;
  const metroAiHistoryRef = useRef(metroAiHistory);
  metroAiHistoryRef.current = metroAiHistory;

  const touchActivity = useCallback(() => {
    lastActivityMsRef.current = Date.now();
  }, []);

  const flushPendingVoiceTurn = useCallback(() => {
    const uText = pendingUserTurnRef.current.trim();
    const aText = pendingAssistantTurnRef.current.trim();
    if (uText) {
      pendingUserTurnRef.current = '';
      appendMetroAiMessage('user', uText);
      setInputTranscript('');
      setMetroAiUserTranscript('');
    }
    if (aText) {
      pendingAssistantTurnRef.current = '';
      appendMetroAiMessage('assistant', aText);
      setAssistantReply('');
    }
  }, [appendMetroAiMessage, setMetroAiUserTranscript]);

  const sendLiveContextUpdate = useCallback(() => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(
        JSON.stringify({
          type: 'contextUpdate',
          history: metroAiHistoryRef.current.slice(-12).map((m) => ({
            role: m.role,
            text: m.text,
          })),
          activeTripSummary: activeTripSummaryRef.current || undefined,
          street: nearestStreet || undefined,
          originText: manualOriginText || undefined,
          nearestStationId: nearestStation?.id || selectedStationId || undefined,
          lat: effectiveCoords?.lat,
          lng: effectiveCoords?.lng,
        })
      );
    } catch {
      // ignore closed socket race
    }
  }, [
    effectiveCoords?.lat,
    effectiveCoords?.lng,
    manualOriginText,
    nearestStation?.id,
    nearestStreet,
    selectedStationId,
  ]);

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

  const closeStandbySocket = useCallback(() => {
    if (standbyKeepaliveRef.current !== null) {
      window.clearInterval(standbyKeepaliveRef.current);
      standbyKeepaliveRef.current = null;
    }
    standbyReadyRef.current = false;
    if (standbyWsRef.current) {
      try {
        standbyWsRef.current.onopen = null;
        standbyWsRef.current.onmessage = null;
        standbyWsRef.current.onerror = null;
        standbyWsRef.current.onclose = null;
        standbyWsRef.current.close();
      } catch {
        // ignore
      }
      standbyWsRef.current = null;
    }
  }, []);

  const stopLiveVoice = useCallback(() => {
    flushPendingVoiceTurn();
    setLiveConnected(false);
    setLiveConnecting(false);
    setMicLevel(0);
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
  }, [clearPlaybackQueue, flushPendingVoiceTurn, setMetroAiLiveActive, setMetroAiSpeaking]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setMetroAiLiveActive(liveConnected);
    }, 0);
    return () => clearTimeout(timer);
  }, [liveConnected, setMetroAiLiveActive]);

  useEffect(() => {
    setMetroAiCaption(assistantReply);
  }, [assistantReply, setMetroAiCaption]);

  // Push live context updates to active Gemini Live session whenever trip/location changes
  useEffect(() => {
    if (liveConnected) {
      sendLiveContextUpdate();
    }
  }, [liveConnected, activeTripSummary, nearestStation?.id, nearestStreet, sendLiveContextUpdate]);

  // Auto-scroll history drawer & full chatbot screen to newest message
  useEffect(() => {
    if (drawerOpen && historyScrollRef.current) {
      historyScrollRef.current.scrollTop = historyScrollRef.current.scrollHeight;
    }
    if (fullChatScrollRef.current) {
      fullChatScrollRef.current.scrollTop = fullChatScrollRef.current.scrollHeight;
    }
  }, [drawerOpen, metroAiHistory.length, assistantReply, inputTranscript, metroAiMinimized]);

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

  // Silent background WebSocket pre-warming (Mic strictly OFF until user taps Metro AI!)
  useEffect(() => {
    if (hideOnScreen || metroAiOpen || liveConnected || liveConnecting) return;
    if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return;

    const timer = window.setTimeout(() => {
      if (wsRef.current || standbyWsRef.current) return;
      try {
        const params = new URLSearchParams({ lang, mode: 'plan' });
        if (nearestStation?.id || selectedStationId) {
          params.set('nearestStation', nearestStation?.id || selectedStationId);
        }
        if (nearestStreet) params.set('street', nearestStreet);
        if (manualOriginText) params.set('originText', manualOriginText);
        if (effectiveCoords) {
          params.set('lat', String(effectiveCoords.lat));
          params.set('lng', String(effectiveCoords.lng));
        }
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const sws = new WebSocket(`${proto}//${window.location.host}/ws/live?${params.toString()}`);
        standbyWsRef.current = sws;
        standbyReadyRef.current = false;
        standbyLangRef.current = lang;
        standbyModeRef.current = 'plan';

        sws.onmessage = (ev) => {
          // Strictly ignore audio/output while in silent standby; only track readiness
          try {
            const msg = JSON.parse(String(ev.data)) as { type?: string };
            if (msg.type === 'ready') {
              standbyReadyRef.current = true;
            }
          } catch {
            // ignore
          }
        };
        sws.onclose = () => {
          if (standbyWsRef.current === sws) {
            closeStandbySocket();
          }
        };
        sws.onerror = () => {
          if (standbyWsRef.current === sws) {
            closeStandbySocket();
          }
        };

        standbyKeepaliveRef.current = window.setInterval(() => {
          if (sws.readyState === WebSocket.OPEN) {
            try {
              sws.send(JSON.stringify({ type: 'ping' }));
            } catch {
              // ignore
            }
          }
        }, 24_000);
      } catch {
        // silent fallback to normal connect on tap
      }
    }, 1200);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    hideOnScreen,
    metroAiOpen,
    liveConnected,
    liveConnecting,
    lang,
    manualOriginText,
    nearestStation?.id,
    nearestStreet,
    selectedStationId,
    effectiveCoords,
    closeStandbySocket,
  ]);

  // Reset standby socket if language changes while idle
  useEffect(() => {
    if (standbyWsRef.current && standbyLangRef.current !== lang) {
      closeStandbySocket();
    }
  }, [lang, closeStandbySocket]);

  useEffect(() => {
    const handlePageHide = () => {
      closeStandbySocket();
      stopLiveVoice();
    };
    window.addEventListener('beforeunload', handlePageHide);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('beforeunload', handlePageHide);
      window.removeEventListener('pagehide', handlePageHide);
      closeStandbySocket();
      stopLiveVoice();
    };
  }, [closeStandbySocket, stopLiveVoice]);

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
        const startAt = Math.max(now + 0.015, nextStartTimeRef.current);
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
      stopActiveSpeech();

      try {
        // INSTANT HANDOFF: Reuse pre-warmed standby socket if open & matching lang/mode; otherwise open in parallel with mic!
        let ws: WebSocket;
        let reusedReady = false;
        if (
          standbyWsRef.current &&
          standbyWsRef.current.readyState === WebSocket.OPEN &&
          standbyLangRef.current === lang &&
          standbyModeRef.current === modeToUse
        ) {
          ws = standbyWsRef.current;
          reusedReady = standbyReadyRef.current;
          standbyWsRef.current = null;
          standbyReadyRef.current = false;
          if (standbyKeepaliveRef.current !== null) {
            window.clearInterval(standbyKeepaliveRef.current);
            standbyKeepaliveRef.current = null;
          }
        } else {
          closeStandbySocket();
          const params = new URLSearchParams({
            lang,
            mode: modeToUse,
          });
          if (nearestStation?.id || selectedStationId) {
            params.set('nearestStation', nearestStation?.id || selectedStationId);
          }
          if (nearestStreet) params.set('street', nearestStreet);
          if (manualOriginText) params.set('originText', manualOriginText);
          if (effectiveCoords) {
            params.set('lat', String(effectiveCoords.lat));
            params.set('lng', String(effectiveCoords.lng));
          }

          const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
          ws = new WebSocket(`${proto}//${window.location.host}/ws/live?${params.toString()}`);
        }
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

            if (msg.type === 'pong') {
              return;
            } else if (msg.type === 'ready') {
              touchActivity();
              setLiveConnecting(false);
              setLiveConnected(true);
              // Hydrate Gemini Live immediately with session history & active trip context
              sendLiveContextUpdate();
            } else if (msg.type === 'audio' && msg.audio) {
              touchActivity();
              schedulePcm24kAudio(msg.audio);
            } else if (msg.type === 'interrupted') {
              clearPlaybackQueue();
              flushPendingVoiceTurn();
            } else if (msg.type === 'inputTranscript' && msg.text) {
              touchActivity();
              // Flush any prior completed assistant reply before recording new user turn
              if (pendingAssistantTurnRef.current.trim()) {
                const prevReply = pendingAssistantTurnRef.current.trim();
                pendingAssistantTurnRef.current = '';
                appendMetroAiMessage('assistant', prevReply);
              }
              pendingUserTurnRef.current = msg.text;
              setInputTranscript(msg.text);
              setMetroAiUserTranscript(msg.text);
              setAssistantReply('');
            } else if (msg.type === 'outputTranscript' && msg.text) {
              touchActivity();
              if (pendingUserTurnRef.current.trim()) {
                const uText = pendingUserTurnRef.current.trim();
                pendingUserTurnRef.current = '';
                appendMetroAiMessage('user', uText);
                setInputTranscript('');
                setMetroAiUserTranscript('');
              }
              const prev = pendingAssistantTurnRef.current;
              const chunk = msg.text;
              let merged = prev;
              if (!prev) {
                merged = chunk;
              } else if (/\s$/.test(prev) || /^\s/.test(chunk) || /^[.,!?;:)'"\]]/.test(chunk)) {
                merged = `${prev}${chunk}`;
              } else {
                merged = `${prev} ${chunk}`;
              }
              pendingAssistantTurnRef.current = merged;
              setAssistantReply(merged.trim());
            } else if (msg.type === 'turnComplete') {
              flushPendingVoiceTurn();
            } else if (msg.type === 'action') {
              touchActivity();
              if (Array.isArray(msg.actions) && msg.actions.length > 0) {
                const filteredActions = msg.planPayload
                  ? msg.actions.filter((a) => a.type !== 'PLAN_ROUTE')
                  : msg.actions;
                if (filteredActions.length > 0) {
                  dispatchAppActions(filteredActions);
                }
              }
              if (msg.planPayload) {
                applyVoicePlanPayload(msg.planPayload);
                setDrawerOpen(false);
                // Dock Metro AI smoothly into the top-right speaking capsule while the Trip Plan opens!
                setMetroAiMinimized(true);
                if (msg.planPayload.replyText) {
                  setAssistantReply(msg.planPayload.replyText);
                  appendMetroAiMessage('assistant', msg.planPayload.replyText);
                }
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
          showToast('Live voice paused — you can type to Metro AI below.');
          stopLiveVoice();
        };

        ws.onclose = () => {
          flushPendingVoiceTurn();
          setLiveConnected(false);
          setLiveConnecting(false);
          setMetroAiLiveActive(false);
          setMetroAiSpeaking(false);
        };

        if (reusedReady) {
          touchActivity();
          setLiveConnecting(false);
          setLiveConnected(true);
          sendLiveContextUpdate();
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (wsRef.current !== ws) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        streamRef.current = stream;

        const captureCtx = createSafeAudioContext(16000);
        captureCtxRef.current = captureCtx;
        if (captureCtx.state === 'suspended') {
          await captureCtx.resume();
        }

        playCtxRef.current = createSafeAudioContext(24000);
        nextStartTimeRef.current = playCtxRef.current.currentTime;

        const sourceNode = captureCtx.createMediaStreamSource(stream);
        const processor = captureCtx.createScriptProcessor(2048, 1, 1);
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
          const nowMs = performance.now();
          if (nowMs - lastMicUiMsRef.current > 75) {
            lastMicUiMsRef.current = nowMs;
            setMicLevel(Math.min(1, rms * 6.5));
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
      appendMetroAiMessage,
      applyVoicePlanPayload,
      clearPlaybackQueue,
      closeStandbySocket,
      dispatchAppActions,
      flushPendingVoiceTurn,
      lang,
      liveConnected,
      liveConnecting,
      nearestStation?.id,
      nearestStreet,
      schedulePcm24kAudio,
      selectedStationId,
      sendLiveContextUpdate,
      setMetroAiLiveActive,
      setMetroAiMinimized,
      setMetroAiSpeaking,
      setMetroAiUserTranscript,
      showToast,
      stopLiveVoice,
      t.voiceQueryMicUnsupported,
      touchActivity,
      effectiveCoords,
      manualOriginText,
    ]
  );

  // Auto-start Live Voice session immediately whenever Metro AI opens
  useEffect(() => {
    if (!metroAiOpen) {
      autoStartedOnOpenRef.current = false;
      setDrawerOpen(false);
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

  // 2-minute (120s) inactivity auto-stop (preserves session chat history for reopen)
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
    setDrawerOpen(false);
    setMetroAiMinimized(false);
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
    appendMetroAiMessage('user', trimmed);

    try {
      const recentHistory = [
        ...metroAiHistoryRef.current.slice(-10).map((m) => ({ role: m.role, text: m.text })),
        { role: 'user' as const, text: trimmed },
      ];

      const res = await safeFetchJson<{
        spoken_reply?: string;
        actions?: AssistantAction[];
        planPayload?: {
          plan: TripPlanResponsePayload;
          structuredPlan: DoorToDoorPlan;
          replyText: string;
          query?: string;
        } | null;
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
          userCoords: effectiveCoords,
          streetLabel: nearestStreet || undefined,
          originText: manualOriginText || undefined,
          activeAlerts: liveReports,
          history: recentHistory,
          activeTripSummary: activeTripSummaryRef.current || undefined,
        }),
      });

      if (!res.ok) {
        throw new Error(res.data.error || 'Could not reach Metro AI.');
      }

      const reply = res.data.spoken_reply || '';
      setInputTranscript('');
      setAssistantReply('');
      if (reply) {
        appendMetroAiMessage('assistant', reply);
      }

      const acts = res.data.actions ?? [];
      if (res.data.planPayload) {
        const filteredActs = acts.filter((a) => a.type !== 'PLAN_ROUTE');
        if (filteredActs.length > 0) {
          dispatchAppActions(filteredActs);
        }
        applyVoicePlanPayload(res.data.planPayload);
        setDrawerOpen(false);
        setMetroAiMinimized(true);
      } else if (acts.length > 0) {
        dispatchAppActions(acts);
        const shouldDockToCapsule = acts.some(
          (a) =>
            a.type === 'PLAN_ROUTE' ||
            (a.type === 'NAVIGATE' &&
              (a.view === 'plan-result' || a.view === 'map' || a.view === 'report' || a.view === 'guide'))
        );
        if (shouldDockToCapsule) {
          setDrawerOpen(false);
          setMetroAiMinimized(true);
        }
      }

      if (reply && !liveConnected) {
        setMetroAiSpeaking(true);
        void speakWithGeminiOrBrowser({ text: reply, lang }).finally(() => {
          setMetroAiSpeaking(false);
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Metro AI could not complete request.';
      setAssistantReply(msg);
      appendMetroAiMessage('assistant', msg);
      showToast(msg);
    } finally {
      setBusy(false);
    }
  };

  if (hideOnScreen || !metroAiOpen) return null;

  // Hands-Free Camera Guide (/guide) stays headless in the background
  if (routePath === '/guide') {
    return null;
  }

  // Use the slim top bar / capsule ONLY on Live Map OR after a plan is generated / minimized
  const isCapsuleMode = routePath === '/map' || metroAiMinimized;

  const statusBadgeText = liveConnecting
    ? 'Starting'
    : metroAiSpeaking
      ? 'Speaking'
      : liveConnected
        ? 'Listening'
        : 'Paused';

  const quickPrompts =
    lang === 'mr'
      ? [
          'शिवाजीनगरला जायचे आहे',
          'हिंजवडी फेज १ मेट्रो मार्ग',
          'जवळचे मेट्रो स्टेशन कोणते?',
          'स्वारगेटसाठी PMPML बस',
        ]
      : lang === 'hi'
        ? [
            'शिवाजीनगर जाना है',
            'हिंजवडी फेज 1 मेट्रो रूट',
            'सबसे नजदीकी मेट्रो स्टेशन?',
            'स्वारगेट के लिए PMPML बस',
          ]
        : [
            'Take me to Shivajinagar',
            'Route to Hinjawadi Phase 1',
            'Nearest Pune Metro station',
            'PMPML bus to Swargate',
          ];

  const takuVariant = metroAiSpeaking
    ? 'pink-happy'
    : liveConnected || liveConnecting
      ? 'listening'
      : 'white';

  // 1) COMPACT NON-OVERLAPPING TOP-RIGHT SPEAKING PILL — Live Map (/map) or docked after making a trip plan
  if (isCapsuleMode) {
    const topOffsetClass =
      routePath === '/plan/result'
        ? 'top-[62px]'
        : routePath === '/map'
          ? isTripNavigating
            ? 'top-[58px]'
            : activeDoorToDoorPlan?.status === 'ok' || focusedStreetPoint
              ? 'top-[106px]'
              : 'top-[68px]'
          : routePath === '/'
            ? 'top-[14px]'
            : 'top-[60px]';

    return (
      <div
        role="region"
        aria-label="Metro AI Assistant"
        onPointerDown={touchActivity}
        onKeyDown={touchActivity}
        className={`absolute left-3 right-3 ${topOffsetClass} z-50 pointer-events-none flex flex-col items-end gap-2`}
      >
        {/* Compact Top-Right Floating Light Speaking Pill (never overlaps header or buttons) */}
        <div className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-[var(--white)]/96 backdrop-blur-md text-[var(--ink)] border border-[var(--pink)]/35 shadow-[var(--shadow-hard)] pl-1.5 pr-1.5 py-1 max-w-[232px] gt-sheet-rise">
          {/* Mic / Live Toggle Circle with Active Pulse */}
          <div className="relative flex items-center justify-center shrink-0">
            {(liveConnected || metroAiSpeaking) && (
              <span
                className="absolute inset-0 rounded-full bg-[var(--pink)]/30 gt-pulse-ring pointer-events-none"
                aria-hidden="true"
              />
            )}
            <button
              type="button"
              onClick={() => {
                touchActivity();
                if (liveConnected || liveConnecting) {
                  stopLiveVoice();
                } else {
                  void startLiveVoice('plan');
                }
              }}
              aria-label={liveConnected ? t.liveVoiceStop : t.liveVoiceStart}
              className={`relative z-10 w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                liveConnected || metroAiSpeaking
                  ? 'bg-[var(--pink)] text-[var(--white)]'
                  : liveConnecting
                    ? 'bg-[var(--yellow)] text-[var(--ink)]'
                    : 'bg-[var(--pink-soft)] text-[var(--pink)]'
              }`}
            >
              {liveConnected ? (
                <Mic className="w-3.5 h-3.5" />
              ) : liveConnecting ? (
                <span className="w-3.5 h-3.5 rounded-full border-2 border-[var(--ink)] border-t-transparent animate-spin" />
              ) : (
                <MicOff className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {/* Compact Zigzag Wave + Status Label (tap to open chat or map drawer) */}
          <button
            type="button"
            onClick={() => {
              touchActivity();
              if (routePath !== '/map') {
                setDrawerOpen(false);
                setMetroAiMinimized(false);
              } else {
                setDrawerOpen((v) => !v);
              }
            }}
            className="flex items-center gap-1.5 min-w-0 px-1 py-0.5 text-left focus-visible:outline-none"
          >
            <ListeningZigzagWave
              active={liveConnected || metroAiSpeaking}
              level={metroAiSpeaking ? 0.72 : micLevel}
              compact
            />
            <span className="text-[11px] font-extrabold text-[var(--ink)] whitespace-nowrap">
              {statusBadgeText}
            </span>
          </button>

          {/* Open Chat or Toggle Drawer */}
          {routePath !== '/map' ? (
            <button
              type="button"
              onClick={() => {
                touchActivity();
                setDrawerOpen(false);
                setMetroAiMinimized(false);
              }}
              aria-label="Open full Metro AI chat"
              className="w-7 h-7 rounded-full bg-[var(--cream)] text-[var(--ink)] hover:bg-[var(--pink-soft)] hover:text-[var(--pink)] flex items-center justify-center shrink-0 transition-colors"
            >
              <Maximize2 className="w-3 h-3" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                touchActivity();
                setDrawerOpen((v) => !v);
              }}
              aria-label={drawerOpen ? 'Hide Metro AI conversation' : 'Open Metro AI conversation'}
              aria-expanded={drawerOpen}
              className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                drawerOpen
                  ? 'bg-[var(--pink)] text-[var(--white)]'
                  : 'bg-[var(--cream)] text-[var(--ink)] hover:bg-[var(--pink-soft)] hover:text-[var(--pink)]'
              }`}
            >
              {drawerOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <MessageSquare className="w-3 h-3" />}
            </button>
          )}

          {/* Close Pill */}
          <button
            type="button"
            onClick={handleCloseOverlay}
            aria-label="Close Metro AI"
            className="w-7 h-7 rounded-full bg-[var(--cream)] text-[var(--muted)] hover:bg-[var(--red-soft)] hover:text-[var(--red)] flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Expandable Session History & Type Drawer (Live Map bar) */}
        {drawerOpen && routePath === '/map' && (
          <div className="pointer-events-auto max-w-[404px] w-full rounded-[20px] bg-[var(--white)] border border-[var(--line)] shadow-[var(--shadow-hard)] overflow-hidden flex flex-col gt-sheet-rise">
            <div className="px-3.5 py-2 bg-[var(--cream)] border-b border-[var(--line)] flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-extrabold text-[var(--ink)] uppercase tracking-wider">
                  Metro AI Session
                </div>
                {activeTripSummary ? (
                  <div className="text-[10px] font-semibold text-[var(--muted)] truncate">
                    {activeTripSummary}
                  </div>
                ) : (
                  <div className="text-[10px] font-semibold text-[var(--muted)]">
                    Pune Metro (Blue · Purple · Pink) &amp; PMPML
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {activeTripSummary && (
                  <button
                    type="button"
                    onClick={() => {
                      touchActivity();
                      endActiveTrip();
                    }}
                    className="px-2.5 py-1 rounded-full bg-[var(--red-soft)] text-[var(--red)] text-[10px] font-extrabold inline-flex items-center gap-1 hover:opacity-90"
                  >
                    <CircleStop className="w-3.5 h-3.5" />
                    <span>{lang === 'mr' ? 'प्रवास संपवा' : lang === 'hi' ? 'यात्रा समाप्त' : 'End Trip'}</span>
                  </button>
                )}
                {!liveConnected && !liveConnecting && (
                  <button
                    type="button"
                    onClick={() => void startLiveVoice('plan')}
                    className="px-2.5 py-1 rounded-full bg-[var(--pink-soft)] text-[var(--pink)] text-[10px] font-extrabold inline-flex items-center gap-1"
                  >
                    <Mic className="w-3 h-3" />
                    <span>Speak</span>
                  </button>
                )}
                {metroAiHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      touchActivity();
                      clearMetroAiHistory();
                      setInputTranscript('');
                      setAssistantReply('');
                    }}
                    aria-label="Clear session chat"
                    className="w-7 h-7 rounded-full text-[var(--muted)] hover:text-[var(--red)] hover:bg-[var(--red-soft)] flex items-center justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div
              ref={historyScrollRef}
              className="px-3 py-2.5 flex flex-col gap-2 max-h-[210px] overflow-y-auto bg-[var(--white)]"
            >
              {metroAiHistory.length === 0 && !inputTranscript.trim() && !assistantReply.trim() ? (
                <p className="text-xs font-semibold text-[var(--muted)] text-center py-3 m-0">
                  Ask Metro AI about any Pune Metro line, station interchange, PMPML bus, or destination.
                </p>
              ) : (
                <>
                  {metroAiHistory.map((item) => (
                    <div
                      key={item.id}
                      className={`flex ${item.role === 'user' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-[14px] px-3 py-2 text-xs leading-snug ${
                          item.role === 'user'
                            ? 'bg-[var(--pink)] text-[var(--white)] font-bold rounded-br-[4px]'
                            : 'bg-[var(--cream)] text-[var(--ink)] border border-[var(--line)] font-semibold rounded-bl-[4px]'
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          <span className="break-words">{item.text}</span>
                          {item.role === 'assistant' && (
                            <button
                              type="button"
                              onClick={() => {
                                touchActivity();
                                void speakWithGeminiOrBrowser({ text: item.text, lang });
                              }}
                              aria-label={t.speakAloudBtn}
                              className="w-6 h-6 rounded-full bg-[var(--pink-soft)] text-[var(--pink)] flex items-center justify-center shrink-0 mt-0.5"
                            >
                              <Volume2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                  {inputTranscript.trim() && (
                    <div className="flex justify-end">
                      <div className="max-w-[85%] rounded-[14px] rounded-br-[4px] px-3 py-2 text-xs leading-snug bg-[var(--pink)]/90 text-[var(--white)] font-bold flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--white)] animate-pulse shrink-0" />
                        <span className="break-words">{inputTranscript.trim()}</span>
                      </div>
                    </div>
                  )}
                  {assistantReply.trim() && (
                    <div className="flex justify-start">
                      <div className="max-w-[85%] rounded-[14px] rounded-bl-[4px] px-3 py-2 text-xs leading-snug bg-[var(--cream)] text-[var(--ink)] border border-[var(--pink)]/35 font-semibold flex items-start gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--pink)] animate-pulse shrink-0 mt-1.5" />
                        <span className="break-words">{assistantReply.trim()}</span>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runTextCommand(promptText);
              }}
              className="p-2 bg-[var(--cream)] border-t border-[var(--line)] flex items-center gap-1.5"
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
                className="gt-input flex-1 !min-h-[40px] !py-1.5 text-xs bg-[var(--white)]"
              />
              <button
                type="submit"
                disabled={busy || promptText.trim().length < 2}
                aria-label="Send to Metro AI"
                className="min-h-[40px] px-3.5 rounded-[12px] bg-[var(--pink)] text-[var(--white)] inline-flex items-center justify-center disabled:opacity-50"
              >
                {busy ? (
                  <span className="w-4 h-4 rounded-full border-2 border-[var(--white)] border-t-transparent animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
              </button>
            </form>
          </div>
        )}
      </div>
    );
  }

  // 2) CLEAN MINIMAL LIGHT METRO AI CHAT ROOM — Home / Plan / Trips / Support / Report
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Metro AI Assistant"
      onPointerDown={touchActivity}
      onKeyDown={touchActivity}
      className="absolute inset-0 z-50 flex flex-col bg-[var(--cream)] gt-sheet-rise overflow-hidden"
    >
      {/* Minimal Light Header with Small Softly Floating Bot */}
      <header className="shrink-0 bg-[var(--white)] border-b border-[var(--line)] px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              touchActivity();
              if (liveConnected || liveConnecting) {
                stopLiveVoice();
              } else {
                void startLiveVoice('plan');
              }
            }}
            aria-label={liveConnected ? t.liveVoiceStop : t.liveVoiceStart}
            className="gt-float-slow w-10 h-10 rounded-full bg-[var(--cream)] border border-[var(--line)] flex items-center justify-center shrink-0 focus-visible:outline-none hover:border-[var(--pink)]/50 transition-colors"
          >
            <TakuMascot variant={takuVariant} size="xs" className="w-7 h-7" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-extrabold text-[var(--ink)] leading-none m-0 truncate">
                {t.metroAiBtn}
              </h2>
              <span
                className={`text-[11px] font-bold ${
                  liveConnected || metroAiSpeaking
                    ? 'text-[var(--pink)]'
                    : liveConnecting
                      ? 'text-[var(--orange-ink)]'
                      : 'text-[var(--muted)]'
                }`}
              >
                · {statusBadgeText}
              </span>
            </div>
            <p className="text-[11px] font-medium text-[var(--muted)] truncate m-0 mt-0.5">
              {liveConnecting
                ? 'Connecting voice…'
                : metroAiSpeaking
                  ? 'Speaking…'
                  : liveConnected
                    ? t.listeningLive
                    : 'Pune Metro & PMPML'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {metroAiHistory.length > 0 && (
            <button
              type="button"
              onClick={() => {
                touchActivity();
                clearMetroAiHistory();
                setInputTranscript('');
                setAssistantReply('');
              }}
              aria-label="Clear session chat"
              className="w-9 h-9 rounded-full bg-[var(--cream)] text-[var(--muted)] hover:text-[var(--red)] hover:bg-[var(--red-soft)] flex items-center justify-center transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              touchActivity();
              setMetroAiMinimized(true);
            }}
            aria-label="Minimize Metro AI to top capsule"
            className="w-9 h-9 rounded-full bg-[var(--cream)] text-[var(--ink)] hover:bg-[var(--track)] flex items-center justify-center transition-colors"
          >
            <Minimize2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleCloseOverlay}
            aria-label="Close Metro AI"
            className="w-9 h-9 rounded-full bg-[var(--cream)] text-[var(--ink)] hover:bg-[var(--red-soft)] hover:text-[var(--red)] flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Scrollable Minimal Chat Room */}
      <div
        ref={fullChatScrollRef}
        className="flex-1 min-h-0 overflow-y-auto gt-no-scrollbar px-4 py-4 flex flex-col gap-3"
      >
        {activeTripSummary && (
          <div className="rounded-[14px] bg-[var(--white)] border border-[var(--line)] px-3 py-2 text-[11px] font-semibold text-[var(--ink)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-3.5 h-3.5 text-[var(--pink)] shrink-0" />
              <span className="truncate">{activeTripSummary}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                touchActivity();
                endActiveTrip();
              }}
              className="min-h-[30px] px-2.5 py-1 rounded-full bg-[var(--red-soft)] text-[var(--red)] text-[11px] font-extrabold shrink-0 inline-flex items-center gap-1 hover:opacity-90 active:scale-95 transition-all"
            >
              <CircleStop className="w-3.5 h-3.5" />
              <span>{lang === 'mr' ? 'प्रवास संपवा' : lang === 'hi' ? 'यात्रा समाप्त' : 'End Trip'}</span>
            </button>
          </div>
        )}

        {metroAiHistory.length === 0 && !inputTranscript.trim() && !assistantReply.trim() && !busy ? (
          <div className="my-auto flex flex-col items-center text-center gap-4 py-6">
            <div className="gt-float-slow">
              <TakuMascot variant={takuVariant} size="sm" />
            </div>
            <div className="space-y-1 max-w-[270px]">
              <h3 className="text-base font-extrabold text-[var(--ink)] m-0">
                {lang === 'mr'
                  ? 'तुम्हाला कुठे जायचे आहे?'
                  : lang === 'hi'
                    ? 'आपको कहाँ जाना है?'
                    : 'Where would you like to go?'}
              </h3>
              <p className="text-xs font-medium text-[var(--muted)] m-0 leading-relaxed">
                {lang === 'mr'
                  ? 'बोलून किंवा टाइप करून पुणे मेट्रो, PMPML बस आणि रिक्षाचा संपूर्ण मार्ग मिळवा.'
                  : lang === 'hi'
                    ? 'बोलकर या लिखकर पुणे मेट्रो, PMPML बस और ऑटो का पूरा रास्ता पाएं।'
                    : 'Speak or type any Pune landmark for a complete Metro, PMPML bus & auto plan.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 max-w-[340px]">
              {quickPrompts.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => void runTextCommand(chip)}
                  disabled={busy}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-full bg-[var(--white)] border border-[var(--line)] text-xs font-semibold text-[var(--ink)] hover:border-[var(--pink)] hover:bg-[var(--pink-soft)]/50 active:scale-95 transition-all"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {metroAiHistory.map((item) => (
              <div
                key={item.id}
                className={`flex items-end gap-2 ${item.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[84%] rounded-[18px] px-3.5 py-2.5 text-[13px] leading-relaxed ${
                    item.role === 'user'
                      ? 'bg-[var(--pink)] text-[var(--white)] font-semibold rounded-br-[6px]'
                      : 'bg-[var(--white)] text-[var(--ink)] border border-[var(--line)] font-medium rounded-bl-[6px]'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <span className="break-words">{item.text}</span>
                    {item.role === 'assistant' && (
                      <button
                        type="button"
                        onClick={() => {
                          touchActivity();
                          void speakWithGeminiOrBrowser({ text: item.text, lang });
                        }}
                        aria-label={t.speakAloudBtn}
                        className="w-7 h-7 rounded-full bg-[var(--cream)] text-[var(--muted)] flex items-center justify-center shrink-0 mt-0.5 hover:bg-[var(--pink-soft)] hover:text-[var(--pink)] transition-colors"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}

            {/* Live Streaming User Voice Bubble */}
            {inputTranscript.trim() && (
              <div className="flex items-end gap-2 justify-end">
                <div className="max-w-[84%] rounded-[18px] rounded-br-[6px] px-3.5 py-2.5 text-[13px] leading-relaxed bg-[var(--pink)] text-[var(--white)] font-semibold flex items-start gap-2">
                  <span className="w-2 h-2 rounded-full bg-[var(--yellow)] animate-pulse shrink-0 mt-1.5" />
                  <span className="break-words">{inputTranscript.trim()}</span>
                </div>
              </div>
            )}

            {/* Live Streaming Metro AI Speech Bubble (updates continuously while speaking) */}
            {assistantReply.trim() && (
              <div className="flex items-end gap-2 justify-start">
                <div className="max-w-[84%] rounded-[18px] rounded-bl-[6px] px-3.5 py-2.5 text-[13px] leading-relaxed bg-[var(--white)] text-[var(--ink)] border border-[var(--pink)]/35 font-medium flex items-start gap-2">
                  <span className="w-2 h-2 rounded-full bg-[var(--pink)] animate-pulse shrink-0 mt-1.5" />
                  <span className="break-words">{assistantReply.trim()}</span>
                </div>
              </div>
            )}
          </>
        )}

        {/* Live In-Progress Bubble */}
        {busy && (
          <div className="flex items-center gap-2 justify-start">
            <div className="rounded-[18px] rounded-bl-[6px] bg-[var(--white)] border border-[var(--line)] px-3.5 py-2.5 inline-flex items-center gap-2 text-xs font-semibold text-[var(--muted)]">
              <span className="w-3.5 h-3.5 rounded-full border-2 border-[var(--pink)] border-t-transparent animate-spin" />
              <span>
                {lang === 'mr'
                  ? 'मार्ग तयार करत आहे…'
                  : lang === 'hi'
                    ? 'रूट तैयार हो रहा है…'
                    : 'Planning your route…'}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Clean Minimal Bottom Composer with Animated Zigzag Listening Strip + Live Mic + Input */}
      <footer className="shrink-0 bg-[var(--white)] border-t border-[var(--line)] px-3.5 py-2.5 flex flex-col gap-2">
        {(liveConnected || metroAiSpeaking) && (
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-full bg-[var(--pink-soft)]/70 border border-[var(--pink)]/20">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-[var(--pink)] animate-pulse shrink-0" />
              <span className="text-[11px] font-extrabold text-[var(--pink)] truncate">
                {metroAiSpeaking
                  ? lang === 'mr'
                    ? 'मेट्रो AI बोलत आहे…'
                    : lang === 'hi'
                      ? 'मेट्रो AI बोल रहा है…'
                      : 'Metro AI speaking…'
                  : t.listeningLive}
              </span>
            </div>
            <ListeningZigzagWave
              active={liveConnected || metroAiSpeaking}
              level={metroAiSpeaking ? 0.72 : micLevel}
            />
          </div>
        )}

        <div className="flex items-center gap-2">
          <div className="relative flex items-center justify-center shrink-0">
            {(liveConnected || metroAiSpeaking) && (
              <>
                <span
                  className="absolute inset-0 rounded-full bg-[var(--pink)]/28 gt-pulse-ring pointer-events-none"
                  aria-hidden="true"
                />
                <span
                  className="absolute -inset-1 rounded-full bg-[var(--pink)]/18 pointer-events-none transition-transform duration-75"
                  style={{
                    transform: `scale(${(1 + Math.min(0.45, (metroAiSpeaking ? 0.6 : micLevel) * 0.55)).toFixed(2)})`,
                  }}
                  aria-hidden="true"
                />
              </>
            )}
            <button
              type="button"
              onClick={() => {
                touchActivity();
                if (liveConnected || liveConnecting) {
                  stopLiveVoice();
                } else {
                  void startLiveVoice('plan');
                }
              }}
              aria-label={liveConnected ? t.liveVoiceStop : t.liveVoiceStart}
              className={`relative z-10 w-11 h-11 rounded-full flex items-center justify-center shrink-0 active:scale-95 transition-all ${
                liveConnected || metroAiSpeaking
                  ? 'bg-[var(--pink)] text-[var(--white)] shadow-[var(--shadow-hard-pink)]'
                  : liveConnecting
                    ? 'bg-[var(--yellow)] text-[var(--ink)]'
                    : 'bg-[var(--cream)] text-[var(--ink)] border border-[var(--line)] hover:border-[var(--pink)]'
              }`}
            >
              {liveConnected ? (
                <Mic className="w-4.5 h-4.5" />
              ) : liveConnecting ? (
                <span className="w-4 h-4 rounded-full border-2 border-[var(--ink)] border-t-transparent animate-spin" />
              ) : (
                <MicOff className="w-4.5 h-4.5" />
              )}
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runTextCommand(promptText);
            }}
            className="flex-1 flex items-center gap-2 min-w-0"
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
              className="gt-input flex-1 !min-h-[44px] text-sm bg-[var(--cream)]"
            />
            <button
              type="submit"
              disabled={busy || promptText.trim().length < 2}
              aria-label="Send to Metro AI"
              className="min-h-[44px] px-3.5 rounded-[14px] bg-[var(--pink)] text-[var(--white)] inline-flex items-center justify-center disabled:opacity-40 active:scale-95 transition-all shrink-0"
            >
              {busy ? (
                <span className="w-4 h-4 rounded-full border-2 border-[var(--white)] border-t-transparent animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
            </button>
          </form>
        </div>
      </footer>
    </div>
  );
};
