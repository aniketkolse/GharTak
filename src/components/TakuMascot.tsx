import React from 'react';

export interface TakuMascotProps {
  variant?: 'white' | 'green' | 'pink-happy' | 'listening' | 'orange' | 'mini-orb';
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  xs: 32,
  sm: 52,
  md: 76,
  lg: 108,
};

/**
 * Reusable Taku Metro Robot Mascot SVG implementing exact geometry & variants from design.md Section 4.1:
 * - Rounded-square body with 3px dark ink outline, top rounded-rect antenna, inset visor face,
 *   oval eyes with highlights (or ^ ^ happy eyes), pink cheek ovals, yellow lower corner headlights,
 *   and two dark bottom wheels with white hubs.
 */
export const TakuMascot: React.FC<TakuMascotProps> = ({
  variant = 'white',
  size = 'md',
  className = '',
}) => {
  const px = SIZE_MAP[size];

  const isHappy = variant === 'pink-happy';
  const isListening = variant === 'listening' || variant === 'mini-orb';
  const isGreen = variant === 'green';
  const isOrange = variant === 'orange';

  const bodyFill = isHappy || isListening
    ? 'var(--pink)'
    : isGreen
      ? 'var(--green)'
      : isOrange
        ? 'var(--orange)'
        : 'var(--white)';

  const visorFill = variant === 'white' ? 'var(--pink-soft)' : 'var(--white)';

  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 120 124"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Top Centered Dark Rounded-Rectangle Antenna */}
      <rect x="52" y="8" width="16" height="12" rx="5" fill="var(--ink)" />

      {/* Yellow Side Ear Pieces for Listening Variant */}
      {isListening && (
        <>
          <rect
            x="10"
            y="44"
            width="13"
            height="24"
            rx="6"
            fill="var(--yellow)"
            stroke="var(--ink)"
            strokeWidth="3.5"
          />
          <rect
            x="97"
            y="44"
            width="13"
            height="24"
            rx="6"
            fill="var(--yellow)"
            stroke="var(--ink)"
            strokeWidth="3.5"
          />
        </>
      )}

      {/* Main Rounded-Square Metro Robot Body */}
      <rect
        x="20"
        y="19"
        width="80"
        height="80"
        rx="24"
        fill={bodyFill}
        stroke="var(--ink)"
        strokeWidth="4"
      />

      {/* Inset Rounded-Rectangle Visor / Face */}
      <rect
        x="31"
        y="31"
        width="58"
        height="40"
        rx="14"
        fill={visorFill}
        stroke="var(--ink)"
        strokeWidth="3.5"
      />

      {/* Eyes */}
      {isHappy ? (
        <>
          <path
            d="M42 50C44.5 43.5 50.5 43.5 53 50"
            stroke="var(--ink)"
            strokeWidth="3.8"
            strokeLinecap="round"
          />
          <path
            d="M67 50C69.5 43.5 75.5 43.5 78 50"
            stroke="var(--ink)"
            strokeWidth="3.8"
            strokeLinecap="round"
          />
        </>
      ) : (
        <>
          <ellipse cx="47" cy="48" rx="4.5" ry="5.5" fill="var(--ink)" />
          <ellipse cx="73" cy="48" rx="4.5" ry="5.5" fill="var(--ink)" />
          <circle cx="45.5" cy="46" r="1.8" fill="var(--white)" />
          <circle cx="71.5" cy="46" r="1.8" fill="var(--white)" />
        </>
      )}

      {/* Pink Cheek Ovals */}
      <ellipse cx="38.5" cy="57" rx="4.8" ry="3" fill="var(--pink-cheek)" />
      <ellipse cx="81.5" cy="57" rx="4.8" ry="3" fill="var(--pink-cheek)" />

      {/* Mouth / Expression */}
      {isListening ? (
        <circle
          cx="60"
          cy="59.5"
          r="4.5"
          fill="var(--pink)"
          stroke="var(--ink)"
          strokeWidth="3"
        />
      ) : isHappy ? (
        <path
          d="M50 56.5C52.5 64 67.5 64 70 56.5Z"
          fill="var(--pink)"
          stroke="var(--ink)"
          strokeWidth="3"
          strokeLinejoin="round"
        />
      ) : (
        <path
          d="M52 58.5C55 63.5 65 63.5 68 58.5"
          stroke="var(--ink)"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
      )}

      {/* Two Yellow Lower-Corner Headlights */}
      <circle cx="35" cy="84" r="5.5" fill="var(--yellow)" stroke="var(--ink)" strokeWidth="3" />
      <circle cx="85" cy="84" r="5.5" fill="var(--yellow)" stroke="var(--ink)" strokeWidth="3" />

      {/* Center Metro Bumper Line */}
      <line
        x1="50"
        y1="84"
        x2="70"
        y2="84"
        stroke="var(--ink)"
        strokeWidth="3.5"
        strokeLinecap="round"
      />

      {/* Two Bottom Wheels with White Hubs */}
      <circle cx="39" cy="107" r="9.5" fill="var(--ink)" />
      <circle cx="39" cy="107" r="3.5" fill="var(--white)" />
      <circle cx="81" cy="107" r="9.5" fill="var(--ink)" />
      <circle cx="81" cy="107" r="3.5" fill="var(--white)" />
    </svg>
  );
};

export const MiniMetroTrainSvg: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    width="26"
    height="26"
    viewBox="0 0 28 28"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <rect x="4" y="4" width="20" height="17" rx="5" fill="var(--pink)" stroke="var(--ink)" strokeWidth="2.4" />
    <rect x="8" y="8" width="12" height="6" rx="2" fill="var(--white)" stroke="var(--ink)" strokeWidth="1.6" />
    <circle cx="9.5" cy="17.5" r="1.7" fill="var(--yellow)" />
    <circle cx="18.5" cy="17.5" r="1.7" fill="var(--yellow)" />
    <path d="M9 21L7 25M19 21L21 25" stroke="var(--ink)" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);
