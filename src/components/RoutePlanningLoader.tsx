import React, { useEffect, useRef, useState } from 'react';
import { TakuMascot } from './TakuMascot';
import type { Lang } from '../data/i18n';
import type { PlanProgressStep } from '../lib/planStream';

interface RoutePlanningLoaderProps {
  lang: Lang;
  destination?: string;
  serverProgressPct?: number;
  serverStage?: PlanProgressStep;
  completed?: boolean;
  onFinishAnimation?: () => void;
}

const MESSAGES: Record<Lang, Record<PlanProgressStep, string>> = {
  en: {
    intent: 'Reading starting point & destination…',
    routing: 'Finding Pune Metro route, exits & PMPML buses…',
    summary: 'Calculating fair RTA meter auto fare…',
    ready: 'Finalizing live alerts & route map…',
  },
  mr: {
    intent: 'सुरुवात आणि गंतव्य तपासत आहोत…',
    routing: 'पुणे मेट्रो मार्ग, गेट आणि PMPML बस शोधत आहोत…',
    summary: 'योग्य RTA मीटर रिक्षा भाडे मोजत आहोत…',
    ready: 'लाइव्ह माहिती व नकाशा तयार करत आहोत…',
  },
  hi: {
    intent: 'शुरुआत और मंज़िल समझ रहे हैं…',
    routing: 'पुणे मेट्रो रूट, एग्ज़िट और PMPML बसें खोज रहे हैं…',
    summary: 'सही RTA मीटर ऑटो किराया निकाल रहे हैं…',
    ready: 'लाइव अलर्ट व रूट मैप तैयार कर रहे हैं…',
  },
};

const STATION_LABELS: Record<Lang, [string, string, string]> = {
  en: ['Start', 'Metro', 'Arrive'],
  mr: ['सुरुवात', 'मेट्रो', 'पोहोचा'],
  hi: ['शुरुआत', 'मेट्रो', 'मंज़िल'],
};

const STAGE_CEILINGS: Record<PlanProgressStep, number> = {
  intent: 29,
  routing: 63,
  summary: 91,
  ready: 98,
};

const TRAIN_WIDTH_PX = 126;

export const RoutePlanningLoader: React.FC<RoutePlanningLoaderProps> = ({
  lang,
  destination,
  serverProgressPct = 8,
  serverStage = 'intent',
  completed = false,
  onFinishAnimation,
}) => {
  const [displayPct, setDisplayPct] = useState(0);
  const [trackWidthPx, setTrackWidthPx] = useState(286);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const currentPctRef = useRef(0);
  const targetPctRef = useRef(serverProgressPct);
  const stageRef = useRef<PlanProgressStep>(serverStage);
  const completedRef = useRef(completed);
  const finishedFiredRef = useRef(false);
  const onFinishRef = useRef(onFinishAnimation);

  onFinishRef.current = onFinishAnimation;
  stageRef.current = serverStage;
  completedRef.current = completed;

  // Sync latest real server milestone into target ref monotonically
  useEffect(() => {
    const nextTarget = completed ? 100 : Math.max(targetPctRef.current, serverProgressPct);
    targetPctRef.current = Math.min(100, nextTarget);
  }, [serverProgressPct, completed]);

  // Observe track width so train translates cleanly from Start (0px) to Arrive (maxTravelPx)
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0) setTrackWidthPx(el.clientWidth);
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    return undefined;
  }, []);

  // Single continuous 60fps spring-smoothed runner: never teleports, never freezes, glides smoothly to 100%
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const frame = (now: number) => {
      const dtSec = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const isDone = completedRef.current;
      const ceiling = isDone ? 100 : STAGE_CEILINGS[stageRef.current] ?? 95;

      // Gentle real-time forward glide inside the current server stage up to its natural ceiling
      if (!isDone && targetPctRef.current < ceiling) {
        targetPctRef.current = Math.min(ceiling, targetPctRef.current + dtSec * 4.5);
      } else if (isDone) {
        targetPctRef.current = 100;
      }

      const current = currentPctRef.current;
      const target = targetPctRef.current;
      const gap = Math.max(0, target - current);

      // Capped smooth velocity so even fast cached responses animate cleanly across the track (never teleporting!)
      const maxRatePerSec = isDone ? 68 : 34;
      const desiredRate = Math.min(maxRatePerSec, Math.max(isDone ? 28 : 4, gap * (isDone ? 5.2 : 2.8)));
      const next = Math.min(target, current + desiredRate * dtSec);

      currentPctRef.current = next;
      setDisplayPct(next);

      if (isDone && next >= 99.6) {
        currentPctRef.current = 100;
        setDisplayPct(100);
        if (!finishedFiredRef.current) {
          finishedFiredRef.current = true;
          window.setTimeout(() => {
            onFinishRef.current?.();
          }, 90);
        }
        return;
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  const pool = MESSAGES[lang] || MESSAGES.en;
  const stationLabels = STATION_LABELS[lang] || STATION_LABELS.en;
  const roundedPct = Math.min(100, Math.max(0, Math.round(displayPct)));

  const maxTravelPx = Math.max(40, trackWidthPx - TRAIN_WIDTH_PX);
  const trainTranslatePx = (displayPct / 100) * maxTravelPx;

  const title =
    lang === 'mr'
      ? destination
        ? `${destination} साठी मार्ग तयार करत आहोत`
        : 'तुमचा मार्ग तयार करत आहोत'
      : lang === 'hi'
        ? destination
          ? `${destination} के लिए रास्ता तैयार हो रहा है`
          : 'आपका रास्ता तैयार हो रहा है'
        : destination
          ? `Planning route to ${destination}`
          : 'Planning your Pune trip';

  const checkpoints = [
    { threshold: 2, label: stationLabels[0] },
    { threshold: 48, label: stationLabels[1] },
    { threshold: 92, label: stationLabels[2] },
  ];

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={title}
      className="gt-card bg-[var(--white)] border border-[var(--line)] overflow-hidden p-5 flex flex-col items-center text-center gap-4 my-auto"
    >
      {/* Floating Metro Mascot */}
      <div className="relative flex items-center justify-center pt-1">
        <span
          className="absolute w-24 h-24 rounded-full bg-[var(--pink-soft)] opacity-85 animate-pulse"
          aria-hidden="true"
        />
        <span
          className="absolute -bottom-1 w-14 h-2.5 rounded-full bg-[var(--ink)]/10 blur-[2px]"
          aria-hidden="true"
        />
        <div className="relative gt-float-slow">
          <TakuMascot variant="pink-happy" size="md" />
        </div>
      </div>

      {/* Synced Metro-Train Track */}
      <div className="w-full max-w-[310px] rounded-[18px] bg-[var(--cream)] border border-[var(--line)] pt-3 pb-3 px-3 relative">
        <div className="flex items-center justify-between text-[10.5px] font-extrabold mb-1.5">
          <span className="text-[var(--pink)] uppercase tracking-wider">
            Pune Metro Live Plan
          </span>
          <span className="text-[var(--ink)] gt-num">{roundedPct}%</span>
        </div>

        {/* Smooth GPU-Translated 3-Car Pink Metro (Start -> Arrive on Visible Track) */}
        <div ref={trackRef} className="relative h-9 overflow-hidden" aria-hidden="true">
          <div
            className="absolute top-0.5 left-0 flex items-center will-change-transform"
            style={{ transform: `translate3d(${trainTranslatePx.toFixed(2)}px, 0, 0)` }}
          >
            <svg width={TRAIN_WIDTH_PX} height="28" viewBox="0 0 168 36" fill="none">
              {/* Car 1 (Rear) */}
              <rect
                x="2"
                y="8"
                width="48"
                height="22"
                rx="6"
                fill="var(--white)"
                stroke="var(--ink)"
                strokeWidth="2.2"
              />
              <rect x="2" y="21" width="48" height="6" fill="var(--pink)" />
              <rect x="8" y="12" width="11" height="7" rx="2" fill="var(--aqua-line-soft)" stroke="var(--ink)" strokeWidth="1.4" />
              <rect x="22" y="12" width="11" height="7" rx="2" fill="var(--aqua-line-soft)" stroke="var(--ink)" strokeWidth="1.4" />
              <rect x="36" y="12" width="10" height="7" rx="2" fill="var(--aqua-line-soft)" stroke="var(--ink)" strokeWidth="1.4" />
              {/* Coupler */}
              <rect x="50" y="16" width="6" height="8" fill="var(--ink)" />
              {/* Car 2 (Center) */}
              <rect
                x="56"
                y="8"
                width="48"
                height="22"
                rx="5"
                fill="var(--white)"
                stroke="var(--ink)"
                strokeWidth="2.2"
              />
              <rect x="56" y="21" width="48" height="6" fill="var(--pink)" />
              <rect x="62" y="12" width="11" height="7" rx="2" fill="var(--aqua-line-soft)" stroke="var(--ink)" strokeWidth="1.4" />
              <rect x="76" y="12" width="11" height="7" rx="2" fill="var(--aqua-line-soft)" stroke="var(--ink)" strokeWidth="1.4" />
              <rect x="90" y="12" width="10" height="7" rx="2" fill="var(--aqua-line-soft)" stroke="var(--ink)" strokeWidth="1.4" />
              {/* Coupler */}
              <rect x="104" y="16" width="6" height="8" fill="var(--ink)" />
              {/* Car 3 (Lead Nose) */}
              <path
                d="M110 8H148C156 8 164 16 164 24V26C164 28.2 162.2 30 160 30H110V8Z"
                fill="var(--white)"
                stroke="var(--ink)"
                strokeWidth="2.2"
              />
              <path d="M110 21H163V26C163 27.6 161.6 29 160 29H110V21Z" fill="var(--pink)" />
              <rect x="116" y="12" width="12" height="7" rx="2" fill="var(--aqua-line-soft)" stroke="var(--ink)" strokeWidth="1.4" />
              <path d="M133 12H147C151 12 155 15 157 19H133V12Z" fill="var(--ink)" />
              {/* Warm Headlight */}
              <circle cx="158" cy="24" r="2.6" fill="var(--yellow)" stroke="var(--ink)" strokeWidth="1.2" />
              {/* Wheels */}
              <circle cx="14" cy="31" r="3" fill="var(--ink)" />
              <circle cx="38" cy="31" r="3" fill="var(--ink)" />
              <circle cx="68" cy="31" r="3" fill="var(--ink)" />
              <circle cx="92" cy="31" r="3" fill="var(--ink)" />
              <circle cx="122" cy="31" r="3" fill="var(--ink)" />
              <circle cx="148" cy="31" r="3" fill="var(--ink)" />
            </svg>
          </div>
        </div>

        {/* Synchronized Track Progress Bar */}
        <div
          role="progressbar"
          aria-valuenow={roundedPct}
          aria-valuemin={0}
          aria-valuemax={100}
          className="relative h-2.5 w-full rounded-full bg-[var(--track)] overflow-hidden"
        >
          <div
            className="h-full w-full rounded-full bg-[var(--pink)] origin-left will-change-transform"
            style={{ transform: `scaleX(${(displayPct / 100).toFixed(4)})` }}
          />
        </div>

        {/* Synced Station Checkpoints */}
        <div className="flex items-center justify-between mt-2 px-0.5">
          {checkpoints.map((cp) => {
            const passed = displayPct >= cp.threshold;
            return (
              <div key={cp.label} className="inline-flex items-center gap-1">
                <span
                  className={`w-2 h-2 rounded-full transition-colors duration-200 ${
                    passed
                      ? 'bg-[var(--pink)] ring-2 ring-[var(--pink-soft)]'
                      : 'bg-[var(--line)]'
                  }`}
                />
                <span
                  className={`text-[10px] font-bold transition-colors duration-200 ${
                    passed ? 'text-[var(--ink)]' : 'text-[var(--muted)]'
                  }`}
                >
                  {cp.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Synced Real-Stage Description */}
      <div className="space-y-1 max-w-[270px]">
        <h2 className="text-[15px] font-extrabold text-[var(--ink)] leading-snug m-0">
          {title}
        </h2>
        <p className="text-xs font-semibold text-[var(--pink)] m-0 min-h-[18px]">
          {pool[serverStage] || pool.intent}
        </p>
      </div>
    </div>
  );
};
