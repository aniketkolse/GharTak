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
} from 'lucide-react';
import {
  useApp,
  type AssistantAction,
  type TripPlanResponsePayload,
} from '../context/AppContext';
import { TakuMascot, MiniMetroTrainSvg } from './TakuMascot';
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
    latestTripResult,
    activeDoorToDoorPlan,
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
    showToast,
  } = useApp();

  const [promptText, setPromptText] = useState('');
  const [busy, setBusy] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const [liveConnecting, setLiveConnecting] = useState(false);
  const [inputTranscript, setInputTranscript] = useState('');
  const [assistantReply, setAssistantReply] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);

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

  // Refs for flushing finalized voice turns into session history safely
  const pendingUserTurnRef = useRef<string>('');
  const pendingAssistantTurnRef = useRef<string>('');
  const historyScrollRef = useRef<HTMLDivElement | null>(null);
  const fullChatScrollRef = useRef<HTMLDivElement | null>(null);

  const hideOnScreen =
    routePath.startsWith('/onboarding') ||
    routePath.startsWith('/desk') ||
    routePath.startsWith('/team');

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
    }
    if (aText) {
      pendingAssistantTurnRef.current = '';
      appendMetroAiMessage('assistant', aText);
    }
  }, [appendMetroAiMessage]);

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
          nearestStationId: nearestStation?.id || selectedStationId || undefined,
          lat: userLocation?.lat,
          lng: userLocation?.lng,
        })
      );
    } catch {
      // ignore closed socket race
    }
  }, [nearestStation?.id, nearestStreet, selectedStationId, userLocation?.lat, userLocation?.lng]);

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
    flushPendingVoiceTurn();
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
        // PARALLEL FAST CONNECT: open WebSocket AND request microphone concurrently (zero blocking token roundtrip!)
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
              }
              const chunk = msg.text;
              pendingAssistantTurnRef.current = `${pendingAssistantTurnRef.current}${
                pendingAssistantTurnRef.current ? ' ' : ''
              }${chunk}`.trim();
              setAssistantReply(pendingAssistantTurnRef.current);
            } else if (msg.type === 'turnComplete') {
              flushPendingVoiceTurn();
            } else if (msg.type === 'action') {
              touchActivity();
              if (Array.isArray(msg.actions) && msg.actions.length > 0) {
                dispatchAppActions(msg.actions);
              }
              if (msg.planPayload) {
                applyVoicePlanPayload(msg.planPayload);
                setDrawerOpen(false);
                // Dock Metro AI smoothly into the top capsule while the new Trip Plan opens!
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
      userLocation,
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
          history: recentHistory,
          activeTripSummary: activeTripSummaryRef.current || undefined,
        }),
      });

      if (!res.ok) {
        throw new Error(res.data.error || 'Could not reach Metro AI.');
      }

      const reply = res.data.spoken_reply || '';
      setAssistantReply(reply);
      if (reply) {
        appendMetroAiMessage('assistant', reply);
      }

      const acts = res.data.actions ?? [];
      if (acts.length > 0) {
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

      if (reply) {
        void speakWithGeminiOrBrowser({ text: reply, lang });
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

  const latestSaved = metroAiHistory.length > 0 ? metroAiHistory[metroAiHistory.length - 1] : null;
  const statusBadgeText = liveConnecting
    ? 'Starting'
    : metroAiSpeaking
      ? 'Speaking'
      : liveConnected
        ? 'Listening'
        : 'Paused';

  const statusLine = liveConnecting
    ? 'Connecting Metro AI…'
    : metroAiSpeaking
      ? assistantReply || 'Metro AI speaking…'
      : inputTranscript
        ? `"${inputTranscript}"`
        : assistantReply ||
          (latestSaved ? latestSaved.text : liveConnected ? t.listeningLive : 'Metro AI ready');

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

  const hasConversation = metroAiHistory.length > 0;

  // 1) SLIM TOP BAR / CAPSULE MODE — Live Map (/map) or docked after making a trip plan
  if (isCapsuleMode) {
    const topOffsetClass =
      routePath === '/map' || routePath === '/plan/result'
        ? 'top-[68px]'
        : routePath === '/'
          ? 'top-[12px]'
          : 'top-[60px]';

    return (
      <div
        role="region"
        aria-label="Metro AI Assistant"
        onPointerDown={touchActivity}
        onKeyDown={touchActivity}
        className={`absolute left-3 right-3 ${topOffsetClass} z-50 pointer-events-none flex flex-col items-center gap-2`}
      >
        {/* Slim Persistent Top Capsule / Bar */}
        <div className="pointer-events-auto max-w-[404px] w-full rounded-full bg-[var(--navy)]/96 backdrop-blur-md text-[var(--white)] border border-[var(--navy-line)] shadow-[var(--shadow-hard)] px-2.5 py-1.5 flex items-center gap-2 gt-sheet-rise">
          {/* Mic / Live Waveform Toggle */}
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
            className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-colors ${
              liveConnected
                ? 'bg-[var(--pink)] text-[var(--white)]'
                : liveConnecting
                  ? 'bg-[var(--yellow)] text-[var(--ink)]'
                  : 'bg-[var(--navy-surface)] text-[var(--pink-cheek)]'
            }`}
          >
            {liveConnected ? (
              <div className="flex items-center gap-[2.5px] h-4" aria-hidden="true">
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className={`w-[2.5px] rounded-full bg-[var(--white)] ${
                      metroAiSpeaking || liveConnected ? 'gt-eq-bar h-4' : 'h-2 opacity-60'
                    }`}
                    style={{ animationDelay: `${i * 80}ms` }}
                  />
                ))}
              </div>
            ) : liveConnecting ? (
              <span className="w-4 h-4 rounded-full border-2 border-[var(--ink)] border-t-transparent animate-spin" />
            ) : (
              <MicOff className="w-4 h-4" />
            )}
          </button>

          {/* Live Status & Caption */}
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
            className="min-w-0 flex-1 text-left py-0.5 focus-visible:outline-none"
          >
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-extrabold text-[var(--pink-cheek)] uppercase tracking-wider">
                Metro AI · {statusBadgeText}
              </span>
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  liveConnected ? 'bg-[var(--green-halo)] animate-pulse' : 'bg-[var(--yellow)]'
                }`}
              />
            </div>
            <p className="text-xs font-semibold text-[var(--white)] truncate m-0 leading-snug">
              {statusLine}
            </p>
          </button>

          {/* Expand back to full chatbot when NOT on Live Map */}
          {routePath !== '/map' ? (
            <button
              type="button"
              onClick={() => {
                touchActivity();
                setDrawerOpen(false);
                setMetroAiMinimized(false);
              }}
              aria-label="Open full Metro AI chat"
              className="w-9 h-9 rounded-full bg-[var(--navy-surface)] text-[var(--white)] hover:bg-[var(--pink)] flex items-center justify-center shrink-0 transition-colors"
            >
              <Maximize2 className="w-3.5 h-3.5" />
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
              className={`relative h-9 px-2.5 rounded-full flex items-center justify-center gap-1 shrink-0 transition-colors ${
                drawerOpen
                  ? 'bg-[var(--white)] text-[var(--navy)]'
                  : 'bg-[var(--navy-surface)] text-[var(--white)] hover:bg-[var(--white)]/20'
              }`}
            >
              {drawerOpen ? <ChevronUp className="w-4 h-4" /> : <MessageSquare className="w-3.5 h-3.5" />}
              {metroAiHistory.length > 0 && !drawerOpen && (
                <span className="text-[10px] font-extrabold gt-num">{metroAiHistory.length}</span>
              )}
            </button>
          )}

          {/* Close Top Capsule */}
          <button
            type="button"
            onClick={handleCloseOverlay}
            aria-label="Close Metro AI"
            className="w-9 h-9 rounded-full bg-[var(--white)]/12 text-[var(--white)] hover:bg-[var(--red)] flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Expandable Session History & Type Drawer (Live Map bar) */}
        {drawerOpen && routePath === '/map' && (
          <div className="pointer-events-auto max-w-[404px] w-full rounded-[20px] bg-[var(--white)] border border-[var(--line)] shadow-[var(--shadow-hard)] overflow-hidden flex flex-col gt-sheet-rise">
            <div className="px-3.5 py-2 bg-[var(--cream)] border-b border-[var(--line)] flex items-center justify-between gap-2">
              <div className="min-w-0">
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
              <div className="flex items-center gap-1 shrink-0">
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
              {metroAiHistory.length === 0 ? (
                <p className="text-xs font-semibold text-[var(--muted)] text-center py-3 m-0">
                  Ask Metro AI about any Pune Metro line, station interchange, PMPML bus, or destination.
                </p>
              ) : (
                metroAiHistory.map((item) => (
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
                ))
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

  // 2) FULL PLAYFUL METRO AI CHATBOT SCREEN — Home / Plan / Trips / Helpers / Report
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Metro AI Assistant"
      onPointerDown={touchActivity}
      onKeyDown={touchActivity}
      className="absolute inset-0 z-50 flex flex-col bg-[var(--cream)] gt-sheet-rise overflow-hidden"
    >
      {/* Tri-Line Branded Header */}
      <header className="shrink-0 relative bg-[var(--navy)] text-[var(--white)] px-4 pt-3.5 pb-3.5 flex items-center justify-between gap-2 overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute -right-6 -top-8 w-24 h-24 rounded-full bg-[var(--violet)] opacity-20 pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute right-8 -bottom-8 w-20 h-20 rounded-full bg-[var(--pink)] opacity-18 pointer-events-none"
        />

        <div className="relative z-10 flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-full bg-[var(--pink)] border-2 border-[var(--white)]/25 flex items-center justify-center shrink-0 shadow-[var(--shadow-hard-small)]">
            <TakuMascot variant={takuVariant} size="xs" className="w-7 h-7" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="text-[15px] font-extrabold text-[var(--white)] leading-none m-0 truncate">
                {t.metroAiBtn}
              </h2>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider ${
                  liveConnected
                    ? 'bg-[var(--pink)] text-[var(--white)]'
                    : liveConnecting
                      ? 'bg-[var(--yellow)] text-[var(--ink)]'
                      : 'bg-[var(--navy-surface)] text-[var(--navy-muted)]'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    liveConnected ? 'bg-[var(--green-halo)] animate-pulse' : 'bg-current'
                  }`}
                />
                {statusBadgeText}
              </span>
            </div>
            <p className="text-[11px] font-semibold text-[var(--navy-muted)] truncate m-0 mt-1">
              Pune Metro · Blue, Purple &amp; Pink + PMPML
            </p>
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-1.5 shrink-0">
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
              className="w-9 h-9 rounded-full bg-[var(--navy-surface)] text-[var(--navy-muted)] hover:text-[var(--white)] hover:bg-[var(--red)] flex items-center justify-center transition-colors"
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
            className="w-9 h-9 rounded-full bg-[var(--navy-surface)] text-[var(--white)] hover:bg-[var(--white)]/20 flex items-center justify-center transition-colors"
          >
            <Minimize2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleCloseOverlay}
            aria-label="Close Metro AI"
            className="w-9 h-9 rounded-full bg-[var(--white)]/12 text-[var(--white)] hover:bg-[var(--red)] flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tri-Line Accent Bar */}
        <div
          aria-hidden="true"
          className="absolute bottom-0 inset-x-0 h-[3px] grid grid-cols-3 pointer-events-none"
        >
          <span className="bg-[var(--violet)]" />
          <span className="bg-[var(--pink)]" />
          <span className="bg-[var(--aqua-line)]" />
        </div>
      </header>

      {/* Playful Animated Metro Hero Stage */}
      <section
        aria-label="Metro AI Live Animation"
        className={`shrink-0 mx-3.5 mt-3 rounded-[22px] gt-navy-header border border-[var(--navy-line)] shadow-[var(--shadow-hard)] relative overflow-hidden transition-all ${
          hasConversation ? 'px-4 py-3' : 'px-5 py-6'
        }`}
      >
        {/* Soft Orbiting Tri-Line Ambient Halos */}
        <div
          aria-hidden="true"
          className="absolute -left-6 -top-8 w-28 h-28 rounded-full bg-[var(--violet)] opacity-20 gt-orbit-drift pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute -right-6 -bottom-8 w-32 h-32 rounded-full bg-[var(--aqua-line)] opacity-20 gt-orbit-drift pointer-events-none"
        />

        <div
          className={`relative z-10 flex ${
            hasConversation
              ? 'flex-row items-center gap-3.5'
              : 'flex-col items-center text-center gap-3'
          }`}
        >
          {/* Interactive Animated Taku Metro Mascot */}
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
            className={`relative flex items-center justify-center shrink-0 focus-visible:outline-none ${
              hasConversation ? 'w-[72px] h-[72px]' : 'w-[136px] h-[136px]'
            }`}
          >
            {/* Outer Pulse Halo */}
            <span
              aria-hidden="true"
              className={`absolute inset-0 rounded-full ${
                liveConnected || metroAiSpeaking
                  ? 'bg-[var(--pink)]/25 gt-pulse-ring'
                  : 'bg-[var(--white)]/10'
              }`}
            />
            <span
              aria-hidden="true"
              className={`absolute ${hasConversation ? 'inset-1.5' : 'inset-3'} rounded-full border-2 ${
                metroAiSpeaking
                  ? 'border-[var(--yellow)]/80 gt-pulse-ring'
                  : liveConnected
                    ? 'border-[var(--pink-cheek)]/70'
                    : 'border-[var(--navy-line)]'
              }`}
            />

            {/* Floating Playful Taku Robot */}
            <div className={liveConnected || metroAiSpeaking ? 'gt-float-slow' : ''}>
              <TakuMascot
                variant={takuVariant}
                size={hasConversation ? 'sm' : 'lg'}
                className="drop-shadow-md"
              />
            </div>

            {liveConnecting && (
              <span
                aria-hidden="true"
                className="absolute bottom-0 right-0 w-5 h-5 rounded-full bg-[var(--yellow)] border-2 border-[var(--navy)] flex items-center justify-center"
              >
                <span className="w-2.5 h-2.5 rounded-full border-2 border-[var(--ink)] border-t-transparent animate-spin" />
              </span>
            )}
          </button>

          {/* Animated Live Equalizer + Gliding Metro Track + Speech Caption */}
          <div className={`min-w-0 flex-1 flex flex-col ${hasConversation ? 'items-start text-left gap-1.5' : 'items-center text-center gap-2'}`}>
            {/* Live Audio Equalizer Bars */}
            <div className="flex items-center gap-1.5 h-5" aria-hidden="true">
              {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                <span
                  key={i}
                  className={`w-[3.5px] rounded-full transition-all ${
                    metroAiSpeaking
                      ? 'bg-[var(--yellow)] gt-eq-bar h-5'
                      : liveConnected
                        ? 'bg-[var(--pink-cheek)] gt-eq-bar h-4'
                        : 'bg-[var(--navy-muted)]/40 h-1.5'
                  }`}
                  style={{ animationDelay: `${i * 75}ms` }}
                />
              ))}
            </div>

            <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--white)]">
              <Sparkles className="w-3.5 h-3.5 text-[var(--yellow)] shrink-0" />
              <span>
                {liveConnecting
                  ? 'Connecting Metro AI…'
                  : metroAiSpeaking
                    ? 'Metro AI is speaking…'
                    : liveConnected
                      ? t.listeningLive
                      : t.tapMicToSpeak}
              </span>
            </div>

            <p
              className={`text-xs font-semibold text-[var(--navy-muted)] m-0 leading-snug ${
                hasConversation ? 'line-clamp-2' : 'max-w-[280px]'
              }`}
            >
              {inputTranscript
                ? `"${inputTranscript}"`
                : assistantReply || t.metroAiSubtitle}
            </p>

            {/* Playful Gliding Metro Rail Track Strip */}
            {!hasConversation && (
              <div className="w-full max-w-[230px] mt-1 flex flex-col items-center gap-1">
                <div className="w-full flex items-center justify-center gt-train-glide">
                  <MiniMetroTrainSvg className="w-6 h-6" />
                </div>
                <div className="w-full h-[3px] rounded-full overflow-hidden grid grid-cols-3 opacity-85">
                  <span className="bg-[var(--violet)]" />
                  <span className="bg-[var(--pink)]" />
                  <span className="bg-[var(--aqua-line)]" />
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Scrollable Chatbox Conversation */}
      <div
        ref={fullChatScrollRef}
        className="flex-1 min-h-0 overflow-y-auto gt-no-scrollbar px-4 py-3.5 flex flex-col gap-3"
      >
        {activeTripSummary && (
          <div className="rounded-[14px] bg-[var(--blue-soft)]/70 border border-[var(--blue)]/25 px-3 py-2 text-[11px] font-bold text-[var(--ink)] flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-[var(--blue)] shrink-0" />
            <span className="truncate">{activeTripSummary}</span>
          </div>
        )}

        {metroAiHistory.length === 0 ? (
          <div className="my-auto flex flex-col items-center text-center gap-3 py-2">
            <p className="text-xs font-bold text-[var(--muted)] m-0 max-w-[280px]">
              Speak naturally or tap a Pune destination below — Metro AI will plan your route and keep a top capsule ready.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {quickPrompts.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => void runTextCommand(chip)}
                  disabled={busy}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-full bg-[var(--white)] border border-[var(--line)] text-xs font-bold text-[var(--ink)] shadow-[var(--shadow-hard-small)] hover:border-[var(--pink)] hover:bg-[var(--pink-soft)]/60 active:scale-95 transition-all"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
        ) : (
          metroAiHistory.map((item) => (
            <div
              key={item.id}
              className={`flex items-end gap-2 ${item.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              {item.role === 'assistant' && (
                <div className="w-7 h-7 rounded-full bg-[var(--pink-soft)] border border-[var(--pink)]/30 flex items-center justify-center shrink-0 mb-0.5">
                  <TakuMascot variant="pink-happy" size="xs" className="w-5 h-5" />
                </div>
              )}
              <div
                className={`max-w-[82%] rounded-[18px] px-3.5 py-2.5 text-[13px] leading-relaxed shadow-[var(--shadow-hard-small)] ${
                  item.role === 'user'
                    ? 'bg-[var(--pink)] text-[var(--white)] font-bold rounded-br-[6px]'
                    : 'bg-[var(--white)] text-[var(--ink)] border border-[var(--line)] font-semibold rounded-bl-[6px]'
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
                      className="w-7 h-7 rounded-full bg-[var(--pink-soft)] text-[var(--pink)] flex items-center justify-center shrink-0 mt-0.5 hover:bg-[var(--pink)] hover:text-[var(--white)] transition-colors"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))
        )}

        {/* Live In-Progress Streaming Bubble */}
        {busy && (
          <div className="flex items-center gap-2 justify-start">
            <div className="w-7 h-7 rounded-full bg-[var(--pink-soft)] border border-[var(--pink)]/30 flex items-center justify-center shrink-0">
              <TakuMascot variant="listening" size="xs" className="w-5 h-5" />
            </div>
            <div className="rounded-[18px] rounded-bl-[6px] bg-[var(--white)] border border-[var(--line)] px-3.5 py-2.5 inline-flex items-center gap-2 text-xs font-bold text-[var(--muted)]">
              <span className="w-3.5 h-3.5 rounded-full border-2 border-[var(--pink)] border-t-transparent animate-spin" />
              <span>Planning your Pune route…</span>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Live Mic + Text Input Bar */}
      <footer className="shrink-0 bg-[var(--white)] border-t border-[var(--line)] px-3.5 py-3 flex items-center gap-2">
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
          className={`relative w-12 h-12 rounded-full flex items-center justify-center shrink-0 shadow-[var(--shadow-hard-small)] active:scale-95 transition-all ${
            liveConnected
              ? 'bg-[var(--pink)] text-[var(--white)] ring-4 ring-[var(--pink-soft)]'
              : liveConnecting
                ? 'bg-[var(--yellow)] text-[var(--ink)]'
                : 'bg-[var(--pink-soft)] text-[var(--pink)] border border-[var(--pink)]/30'
          }`}
        >
          {liveConnected ? (
            <Mic className="w-5 h-5" />
          ) : liveConnecting ? (
            <span className="w-4 h-4 rounded-full border-2 border-[var(--ink)] border-t-transparent animate-spin" />
          ) : (
            <MicOff className="w-5 h-5" />
          )}
        </button>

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
            className="gt-input flex-1 !min-h-[46px] text-sm bg-[var(--cream)]"
          />
          <button
            type="submit"
            disabled={busy || promptText.trim().length < 2}
            aria-label="Send to Metro AI"
            className="min-h-[46px] px-4 rounded-[14px] bg-[var(--pink)] text-[var(--white)] shadow-[var(--shadow-hard-pink)] inline-flex items-center justify-center disabled:opacity-45 active:scale-95 transition-all shrink-0"
          >
            {busy ? (
              <span className="w-4 h-4 rounded-full border-2 border-[var(--white)] border-t-transparent animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
          </button>
        </form>
      </footer>
    </div>
  );
};
