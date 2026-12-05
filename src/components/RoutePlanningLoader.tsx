import React, { useEffect, useState } from 'react';
import { TakuMascot } from './TakuMascot';
import type { Lang } from '../data/i18n';

interface RoutePlanningLoaderProps {
  lang: Lang;
  destination?: string;
}

const MESSAGES: Record<Lang, string[]> = {
  en: [
    'Finding fastest Pune Metro route…',
    'Matching PMPML buses & station exits…',
    'Calculating fair RTA meter auto fare…',
  ],
  mr: [
    'सर्वात जलद पुणे मेट्रो मार्ग शोधत आहोत…',
    'PMPML बस आणि बाहेर पडण्याचे गेट तपासत आहोत…',
    'योग्य RTA मीटर रिक्षा भाडे मोजत आहोत…',
  ],
  hi: [
    'सबसे तेज़ पुणे मेट्रो रूट खोज रहे हैं…',
    'PMPML बसें और स्टेशन एग्ज़िट मिला रहे हैं…',
    'सही RTA मीटर ऑटो किराया निकाल रहे हैं…',
  ],
};

const STATION_LABELS: Record<Lang, [string, string, string]> = {
  en: ['Start', 'Metro', 'Arrive'],
  mr: ['सुरुवात', 'मेट्रो', 'पोहोचा'],
  hi: ['शुरुआत', 'मेट्रो', 'मंज़िल'],
};

export const RoutePlanningLoader: React.FC<RoutePlanningLoaderProps> = ({
  lang,
  destination,
}) => {
  const [elapsedMs, setElapsedMs] = useState(0);
  const pool = MESSAGES[lang] || MESSAGES.en;
  const stationLabels = STATION_LABELS[lang] || STATION_LABELS.en;

  useEffect(() => {
    const startMs = Date.now();
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - startMs);
    }, 45);
    return () => window.clearInterval(id);
  }, []);

  // Synchronized 0..94% progress curve aligned with the 3 planning phases
  const progressPct =
    elapsedMs < 1100
      ? 12 + (elapsedMs / 1100) * 28 // 12% -> 40%
      : elapsedMs < 2400
        ? 40 + ((elapsedMs - 1100) / 1300) * 34 // 40% -> 74%
        : Math.min(94, 74 + (1 - Math.exp(-(elapsedMs - 2400) / 1800)) * 20); // 74% -> 94%

  const msgIdx = elapsedMs < 1100 ? 0 : elapsedMs < 2400 ? 1 : 2;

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
    { threshold: 12, label: stationLabels[0] },
    { threshold: 45, label: stationLabels[1] },
    { threshold: 82, label: stationLabels[2] },
  ];

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={title}
      className="gt-card bg-[var(--white)] border border-[var(--line)] overflow-hidden p-5 flex flex-col items-center text-center gap-4 my-auto"
    >
      {/* Floating Metro Mascot in the Air */}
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

      {/* Synced Metro-Train Loading Bar */}
      <div className="w-full max-w-[310px] rounded-[18px] bg-[var(--cream)] border border-[var(--line)] pt-3 pb-3 px-3 relative">
        <div className="flex items-center justify-between text-[10.5px] font-extrabold mb-1">
          <span className="text-[var(--pink)] uppercase tracking-wider">
            Pune Metro Live Plan
          </span>
          <span className="text-[var(--ink)] gt-num">{Math.round(progressPct)}%</span>
        </div>

        {/* Gliding 3-Car Pink Metro Synced with Bar Head */}
        <div className="relative h-10 overflow-hidden" aria-hidden="true">
          <div
            className="absolute top-0.5 flex items-center transition-[left] duration-75 ease-linear"
            style={{ left: `calc(${progressPct.toFixed(1)}% - 142px)` }}
          >
            <svg width="146" height="32" viewBox="0 0 168 36" fill="none">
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
              <rect
                x="8"
                y="12"
                width="11"
                height="7"
                rx="2"
                fill="var(--aqua-line-soft)"
                stroke="var(--ink)"
                strokeWidth="1.4"
              />
              <rect
                x="22"
                y="12"
                width="11"
                height="7"
                rx="2"
                fill="var(--aqua-line-soft)"
                stroke="var(--ink)"
                strokeWidth="1.4"
              />
              <rect
                x="36"
                y="12"
                width="10"
                height="7"
                rx="2"
                fill="var(--aqua-line-soft)"
                stroke="var(--ink)"
                strokeWidth="1.4"
              />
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
              <rect
                x="62"
                y="12"
                width="11"
                height="7"
                rx="2"
                fill="var(--aqua-line-soft)"
                stroke="var(--ink)"
                strokeWidth="1.4"
              />
              <rect
                x="76"
                y="12"
                width="11"
                height="7"
                rx="2"
                fill="var(--aqua-line-soft)"
                stroke="var(--ink)"
                strokeWidth="1.4"
              />
              <rect
                x="90"
                y="12"
                width="10"
                height="7"
                rx="2"
                fill="var(--aqua-line-soft)"
                stroke="var(--ink)"
                strokeWidth="1.4"
              />
              {/* Coupler */}
              <rect x="104" y="16" width="6" height="8" fill="var(--ink)" />
              {/* Car 3 (Lead Nose) */}
              <path
                d="M110 8H148C156 8 164 16 164 24V26C164 28.2 162.2 30 160 30H110V8Z"
                fill="var(--white)"
                stroke="var(--ink)"
                strokeWidth="2.2"
              />
              <path
                d="M110 21H163V26C163 27.6 161.6 29 160 29H110V21Z"
                fill="var(--pink)"
              />
              <rect
                x="116"
                y="12"
                width="12"
                height="7"
                rx="2"
                fill="var(--aqua-line-soft)"
                stroke="var(--ink)"
                strokeWidth="1.4"
              />
              <path d="M133 12H147C151 12 155 15 157 19H133V12Z" fill="var(--ink)" />
              {/* Warm Headlight */}
              <circle
                cx="158"
                cy="24"
                r="2.6"
                fill="var(--yellow)"
                stroke="var(--ink)"
                strokeWidth="1.2"
              />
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

        {/* Synchronized Metro Track Progress Bar */}
        <div
          role="progressbar"
          aria-valuenow={Math.round(progressPct)}
          aria-valuemin={0}
          aria-valuemax={100}
          className="relative h-2.5 w-full rounded-full bg-[var(--track)] overflow-hidden"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-[var(--violet)] via-[var(--aqua-line)] to-[var(--pink)] transition-[width] duration-75 ease-linear"
            style={{ width: `${progressPct.toFixed(1)}%` }}
          />
        </div>

        {/* Synced Station Checkpoints */}
        <div className="flex items-center justify-between mt-2 px-0.5">
          {checkpoints.map((cp) => {
            const passed = progressPct >= cp.threshold;
            return (
              <div key={cp.label} className="inline-flex items-center gap-1">
                <span
                  className={`w-2 h-2 rounded-full transition-colors ${
                    passed
                      ? 'bg-[var(--pink)] ring-2 ring-[var(--pink-soft)]'
                      : 'bg-[var(--line)]'
                  }`}
                />
                <span
                  className={`text-[10px] font-bold transition-colors ${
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

      {/* Synced Stage Description */}
      <div className="space-y-1 max-w-[270px]">
        <h2 className="text-[15px] font-extrabold text-[var(--ink)] leading-snug m-0">
          {title}
        </h2>
        <p className="text-xs font-semibold text-[var(--pink)] m-0 min-h-[18px]">
          {pool[msgIdx]}
        </p>
      </div>
    </div>
  );
};
