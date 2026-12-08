import React from 'react';
import {
  AlertTriangle,
  Bus,
  CarTaxiFront,
  ChevronDown,
  ChevronUp,
  Clock,
  Footprints,
  Map as MapIcon,
  Radio,
  Sparkles,
  TrainFront,
} from 'lucide-react';
import type { Journey, JourneyLeg, MetroLineId } from '../types/doorToDoor';
import type { Lang } from '../data/i18n';

interface JourneyListProps {
  journeys: Journey[];
  warnings?: string[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  onViewOnMap?: (index: number) => void;
  lang: Lang;
  extraHelp?: boolean;
}

function formatClockSec(sec: number | null): string | null {
  if (sec === null || !Number.isFinite(sec)) return null;
  const totalMin = Math.floor(sec / 60) % (24 * 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatWalk(meters: number, lang: Lang): string {
  if (meters < 1000) {
    return lang === 'mr' ? `${meters} मी` : lang === 'hi' ? `${meters} मी` : `${meters} m`;
  }
  const km = (meters / 1000).toFixed(1);
  return lang === 'mr' ? `${km} किमी` : lang === 'hi' ? `${km} किमी` : `${km} km`;
}

function tagLabel(tag: 'fastest' | 'fewest-transfers' | 'least-walking', lang: Lang): string {
  if (tag === 'fastest') {
    return lang === 'mr' ? 'सर्वात जलद' : lang === 'hi' ? 'सबसे तेज़' : 'Fastest';
  }
  if (tag === 'fewest-transfers') {
    return lang === 'mr' ? 'किमान बदल' : lang === 'hi' ? 'सबसे कम बदलाव' : 'Fewest transfers';
  }
  return lang === 'mr' ? 'कमी चालणे' : lang === 'hi' ? 'कम पैदल' : 'Least walking';
}

function timeSourceLabel(src: JourneyLeg['timeSource'], lang: Lang): string {
  if (src === 'live') {
    return lang === 'mr' ? 'लाइव्ह' : lang === 'hi' ? 'लाइव' : 'Live';
  }
  if (src === 'scheduled') {
    return lang === 'mr' ? 'वेळापत्रक' : lang === 'hi' ? 'समय-सारणी' : 'Scheduled';
  }
  return lang === 'mr' ? 'अंदाजित' : lang === 'hi' ? 'अनुमानित' : 'Modelled';
}

function metroLineChipClasses(lineId?: MetroLineId): string {
  if (lineId === 'purple') {
    return 'bg-[var(--cream)] text-[var(--violet)] border-[var(--violet)]';
  }
  if (lineId === 'aqua') {
    return 'bg-[var(--cream)] text-[var(--aqua-line)] border-[var(--aqua-line)]';
  }
  return 'bg-[var(--pink-soft)] text-[var(--pink)] border-[var(--pink)]';
}

function metroLineName(lineId: MetroLineId | undefined, lang: Lang): string {
  if (lineId === 'purple') {
    return lang === 'mr' ? 'जांभळी मेट्रो' : lang === 'hi' ? 'पर्पल मेट्रो' : 'Purple Metro';
  }
  if (lineId === 'aqua') {
    return lang === 'mr' ? 'निळी मेट्रो' : lang === 'hi' ? 'ब्लू (एक्वा) मेट्रो' : 'Blue (Aqua) Metro';
  }
  return lang === 'mr' ? 'गुलाबी मेट्रो' : lang === 'hi' ? 'पिंक मेट्रो' : 'Pink Metro';
}

export function JourneyList({
  journeys,
  warnings = [],
  selectedIndex,
  onSelect,
  onViewOnMap,
  lang,
  extraHelp = false,
}: JourneyListProps) {
  if (!journeys || journeys.length === 0) return null;

  const heading =
    lang === 'mr'
      ? 'शिफारस केलेले सर्वोत्तम मार्ग'
      : lang === 'hi'
        ? 'सुझाए गए सबसे अच्छे मार्ग'
        : 'Ranked Door-to-Door Journeys';

  const subtitle =
    lang === 'mr'
      ? 'पुणे मेट्रो + पीएमपीएमएल वेळापत्रक व चालण्याचे अंतर'
      : lang === 'hi'
        ? 'पुणे मेट्रो + पीएमपीएमएल समय-सारणी व पैदल दूरी'
        : 'Unified Metro + PMPML timetable & footpath routing';

  return (
    <section
      aria-label={heading}
      aria-live="polite"
      className="rounded-[20px] bg-[var(--white)] border border-[var(--line)] p-3.5 flex flex-col gap-2.5 shadow-[var(--shadow-sm)]"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[var(--pink)]">
            <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{heading}</span>
          </div>
          <p className={`text-[var(--muted)] font-semibold m-0 mt-0.5 ${extraHelp ? 'text-sm' : 'text-xs'}`}>
            {subtitle}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-[var(--cream)] border border-[var(--line)] px-2.5 py-1 text-[11px] font-extrabold text-[var(--ink)] gt-num">
          {journeys.length} {lang === 'mr' ? 'पर्याय' : lang === 'hi' ? 'विकल्प' : journeys.length === 1 ? 'option' : 'options'}
        </span>
      </div>

      {warnings.length > 0 && (
        <div
          role="status"
          className="rounded-[14px] bg-[var(--yellow-soft)] border border-[var(--orange)] px-3 py-2 flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-[var(--orange-ink)] shrink-0 mt-0.5" aria-hidden="true" />
          <div className="text-xs font-bold text-[var(--ink)] leading-snug space-y-1">
            {warnings.map((w, idx) => (
              <p key={idx} className="m-0">
                {w}
              </p>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2">
        {journeys.map((journey, idx) => {
          const isSelected = idx === selectedIndex;
          const transitLegs = journey.legs.filter((l) => l.mode === 'bus' || l.mode === 'metro');
          const departStr = formatClockSec(journey.departSec);
          const arriveStr = formatClockSec(journey.arriveSec);
          const transfersLabel =
            journey.transfers === 0
              ? lang === 'mr'
                ? 'थेट'
                : lang === 'hi'
                  ? 'सीधा'
                  : 'Direct'
              : lang === 'mr'
                ? `${journey.transfers} बदल`
                : lang === 'hi'
                  ? `${journey.transfers} बदलाव`
                  : `${journey.transfers} transfer${journey.transfers === 1 ? '' : 's'}`;

          return (
            <div
              key={journey.id || `journey-${idx}`}
              className={`rounded-[16px] border transition-all overflow-hidden ${
                isSelected
                  ? 'bg-[var(--white)] border-[var(--pink)] ring-1 ring-[var(--pink)] shadow-[var(--shadow-sm)]'
                  : 'bg-[var(--cream)] border-[var(--line)] hover:bg-[var(--white)]'
              }`}
            >
              <button
                type="button"
                aria-expanded={isSelected}
                onClick={() => onSelect(idx)}
                className={`w-full text-left px-3.5 py-3 flex flex-col gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] ${
                  extraHelp ? 'min-h-[68px]' : 'min-h-[56px]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    {journey.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center rounded-full bg-[var(--pink-soft)] text-[var(--pink)] border border-[var(--pink)] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide"
                      >
                        {tagLabel(tag, lang)}
                      </span>
                    ))}
                    {transitLegs.length === 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--white)] text-[var(--ink)] border border-[var(--line)] px-2 py-0.5 text-xs font-extrabold">
                        <Footprints className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{lang === 'mr' ? 'चालत' : lang === 'hi' ? 'पैदल' : 'Walk'}</span>
                      </span>
                    ) : (
                      transitLegs.map((leg, legIdx) => (
                        <React.Fragment key={legIdx}>
                          {legIdx > 0 && (
                            <span className="text-[11px] font-bold text-[var(--muted)]" aria-hidden="true">
                              →
                            </span>
                          )}
                          {leg.mode === 'metro' ? (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-extrabold ${metroLineChipClasses(
                                leg.lineId
                              )}`}
                            >
                              <TrainFront className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>{metroLineName(leg.lineId, lang)}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--green-soft)] text-[var(--green)] border border-[var(--green)] px-2 py-0.5 text-xs font-extrabold">
                              <Bus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>{leg.routeNumber || 'PMPML'}</span>
                            </span>
                          )}
                        </React.Fragment>
                      ))
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className={`font-extrabold text-[var(--ink)] gt-num ${extraHelp ? 'text-lg' : 'text-sm'}`}>
                      {journey.totalMinutes} {lang === 'mr' ? 'मि' : lang === 'hi' ? 'मि' : 'min'}
                    </span>
                    {isSelected ? (
                      <ChevronUp className="w-4 h-4 text-[var(--muted)]" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[var(--muted)]" aria-hidden="true" />
                    )}
                  </div>
                </div>

                <div
                  className={`flex flex-wrap items-center gap-x-3 gap-y-1 font-bold text-[var(--muted)] gt-num ${
                    extraHelp ? 'text-sm' : 'text-xs'
                  }`}
                >
                  <span className="text-[var(--ink)]">
                    {journey.fareInr === 0
                      ? lang === 'mr'
                        ? 'मोफत'
                        : lang === 'hi'
                          ? 'मुफ़्त'
                          : 'Free'
                      : `₹${journey.fareInr}`}
                  </span>
                  <span>· {transfersLabel}</span>
                  <span>
                    · {lang === 'mr' ? 'चालणे' : lang === 'hi' ? 'पैदल' : 'Walk'}{' '}
                    {formatWalk(journey.walkMeters, lang)}
                  </span>
                  {departStr && arriveStr && (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" aria-hidden="true" />
                      <span>
                        {departStr} → {arriveStr}
                      </span>
                    </span>
                  )}
                </div>
              </button>

              {isSelected && (
                <div className="border-t border-[var(--line)] bg-[var(--white)] px-3.5 py-3 flex flex-col gap-2.5">
                  {journey.warnings.length > 0 && (
                    <div className="rounded-[12px] bg-[var(--yellow-soft)] border border-[var(--orange)] px-2.5 py-2 flex items-start gap-2">
                      <AlertTriangle
                        className="w-4 h-4 text-[var(--orange-ink)] shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <div className="text-xs font-bold text-[var(--ink)] leading-snug space-y-0.5">
                        {journey.warnings.map((w, wi) => (
                          <p key={wi} className="m-0">
                            {w}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}

                  <ol className="m-0 p-0 list-none flex flex-col gap-2">
                    {journey.legs.map((leg, legIdx) => {
                      const depClock = formatClockSec(leg.departSec);
                      const arrClock = formatClockSec(leg.arriveSec);
                      return (
                        <li
                          key={legIdx}
                          className="rounded-[12px] bg-[var(--cream)] border border-[var(--line)] px-3 py-2 flex items-start gap-2.5"
                        >
                          <div className="mt-0.5 shrink-0">
                            {leg.mode === 'metro' ? (
                              <TrainFront className="w-4 h-4 text-[var(--pink)]" aria-hidden="true" />
                            ) : leg.mode === 'bus' ? (
                              <Bus className="w-4 h-4 text-[var(--green)]" aria-hidden="true" />
                            ) : leg.mode === 'auto' ? (
                              <CarTaxiFront className="w-4 h-4 text-[var(--orange-ink)]" aria-hidden="true" />
                            ) : (
                              <Footprints className="w-4 h-4 text-[var(--muted)]" aria-hidden="true" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span
                                className={`font-extrabold text-[var(--ink)] break-words ${
                                  extraHelp ? 'text-base' : 'text-xs'
                                }`}
                              >
                                {leg.mode === 'metro'
                                  ? `${metroLineName(leg.lineId, lang)}${leg.headsign ? ` · ${leg.headsign}` : ''}`
                                  : leg.mode === 'bus'
                                    ? `PMPML ${leg.routeNumber ?? ''}${leg.headsign ? ` → ${leg.headsign}` : ''}`
                                    : leg.mode === 'auto'
                                      ? lang === 'mr'
                                        ? 'रिक्षा'
                                        : lang === 'hi'
                                          ? 'ऑटो'
                                          : 'Auto'
                                      : `${lang === 'mr' ? 'चालत जा' : lang === 'hi' ? 'पैदल चलें' : 'Walk'} ${formatWalk(
                                          leg.walkMeters ?? Math.round(leg.distanceKm * 1000),
                                          lang
                                        )}`}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold border ${
                                  leg.timeSource === 'live'
                                    ? 'bg-[var(--green-soft)] text-[var(--green)] border-[var(--green)]'
                                    : 'bg-[var(--white)] text-[var(--muted)] border-[var(--line)]'
                                }`}
                              >
                                {leg.timeSource === 'live' && (
                                  <Radio className="w-2.5 h-2.5 animate-pulse" aria-hidden="true" />
                                )}
                                <span>{timeSourceLabel(leg.timeSource, lang)}</span>
                              </span>
                            </div>

                            <div className={`text-[var(--muted)] font-semibold break-words ${extraHelp ? 'text-sm' : 'text-[11px]'}`}>
                              {leg.from.name} → {leg.to.name}
                            </div>

                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-bold text-[var(--muted)] gt-num">
                              <span>
                                ~{leg.durationMin} {lang === 'mr' ? 'मि' : lang === 'hi' ? 'मि' : 'min'}
                              </span>
                              {leg.stopsCount !== undefined && leg.stopsCount > 0 && (
                                <span>
                                  · {leg.stopsCount}{' '}
                                  {lang === 'mr' ? 'थांबे' : lang === 'hi' ? 'स्टॉप' : 'stops'}
                                </span>
                              )}
                              {leg.fareInr > 0 && <span className="text-[var(--ink)]">· ₹{leg.fareInr}</span>}
                              {depClock && arrClock && (
                                <span>
                                  · {depClock}–{arrClock}
                                </span>
                              )}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ol>

                  {onViewOnMap && (
                    <button
                      type="button"
                      onClick={() => onViewOnMap(idx)}
                      className={`w-full rounded-full bg-[var(--pink)] text-[var(--white)] font-extrabold text-xs flex items-center justify-center gap-1.5 px-4 transition-all hover:opacity-95 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] ${
                        extraHelp ? 'min-h-[56px] text-sm' : 'min-h-[48px]'
                      }`}
                    >
                      <MapIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>
                        {lang === 'mr'
                          ? 'हा मार्ग नकाशावर पहा'
                          : lang === 'hi'
                            ? 'यह मार्ग नक्शे पर देखें'
                            : 'Show this journey on map'}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
