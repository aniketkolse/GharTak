import React from 'react';
import { Clock, IndianRupee, MapPin, Route as RouteIcon, Ticket, TriangleAlert } from 'lucide-react';
import type { I18nStrings } from '../../data/i18n';
import type { Lang } from '../../data/i18n';
import type { MetroScheduleResponse } from '../../lib/transitApi';

interface Props {
  schedule: MetroScheduleResponse;
  t: I18nStrings;
  lang: Lang;
}

function lineName(leg: MetroScheduleResponse['legs'][number], lang: Lang): string {
  return leg.lineName[lang] || leg.lineName.en;
}

function stationName(
  station: MetroScheduleResponse['from'],
  lang: Lang
): string {
  return station.name[lang] || station.name.en;
}

export function MetroLegCard({ schedule, t, lang }: Props) {
  return (
    <section className="gt-card p-4 sm:p-5 space-y-4" aria-label="Metro schedule">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-base font-extrabold gt-text-primary m-0 break-words">
            {stationName(schedule.from, lang)} → {stationName(schedule.to, lang)}
          </h3>
          <p className="text-xs gt-text-secondary m-0 mt-1 inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>
              {schedule.totalTravelMinutes} {t.metroMinutesUnit} · {schedule.totalDistanceKm}{' '}
              {t.metroDistanceUnit}
            </span>
          </p>
        </div>
      </header>

      {schedule.redirect.notice && (
        <p className="gt-bg-warn-soft text-sm font-medium gt-text-primary rounded-[var(--radius-sm)] p-3 m-0">
          {schedule.redirect.notice}
        </p>
      )}

      <ol className="space-y-3 list-none p-0 m-0">
        {schedule.legs.map((leg, index) => {
          const fromName = stationName(leg.from, lang);
          const toName = stationName(leg.to, lang);
          return (
            <li
              key={`${leg.lineId}-${index}`}
              className="rounded-[var(--radius-md)] border border-[var(--color-border-subtle)] p-3.5 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className="gt-line-badge"
                  style={{ ['--gt-line-color' as string]: `var(${leg.colorVar})` }}
                >
                  {lineName(leg, lang)}
                </span>
                <span className="text-xs font-semibold gt-text-secondary">
                  {leg.stops} {t.metroStopsUnit} · {leg.distanceKm} {t.metroDistanceUnit}
                </span>
              </div>

              <p className="text-sm font-semibold gt-text-primary m-0 flex items-start gap-1.5">
                <MapPin className="w-4 h-4 mt-0.5 shrink-0 gt-text-pink" aria-hidden="true" />
                <span className="break-words">
                  {fromName} → {toName}
                </span>
              </p>

              <p className="text-xs gt-text-secondary m-0">{leg.direction}</p>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                <span className="inline-flex items-center gap-1 font-semibold gt-text-primary tabular-nums">
                  <IndianRupee className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {leg.fareInr}
                  <span className="font-normal gt-text-secondary">({leg.fareSlab})</span>
                </span>
                <span className="inline-flex items-center gap-1 gt-text-secondary tabular-nums">
                  <Ticket className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {t.metroLastTrain}: <strong className="gt-text-primary">{leg.lastTrain}</strong>
                </span>
              </div>

              {leg.serviceEnded ? (
                <p className="gt-bg-danger-soft text-xs font-semibold gt-text-danger rounded-[var(--radius-sm)] p-2.5 m-0 inline-flex items-start gap-1.5">
                  <TriangleAlert className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                  <span>{leg.lastTrainWarning || t.metroServiceEnded}</span>
                </p>
              ) : (
                <div className="space-y-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wide gt-text-secondary">
                    {t.metroNextTrains}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {leg.nextDepartures.map((departure) => (
                      <span
                        key={departure.estimatedAt}
                        className="px-2.5 py-1 rounded-[var(--radius-pill)] bg-[var(--color-surface-subtle)] border border-[var(--color-border-subtle)] text-xs font-bold gt-text-primary tabular-nums"
                      >
                        {departure.estimatedAt}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {leg.lastTrainWarning && !leg.serviceEnded && (
                <p className="text-xs font-semibold gt-text-orange m-0">{leg.lastTrainWarning}</p>
              )}
            </li>
          );
        })}
      </ol>

      {schedule.interchange.required && (
        <div className="rounded-[var(--radius-sm)] bg-[var(--color-surface-subtle)] border border-[var(--color-border-subtle)] p-3 space-y-1">
          <p className="text-xs font-bold gt-text-primary m-0 inline-flex items-center gap-1.5">
            <RouteIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            {t.metroChangeAt} District Court
          </p>
          <p className="text-xs gt-text-secondary m-0">
            {schedule.interchange.separateTicket ? t.metroSeparateTicket : t.metroOneTicket}
          </p>
          {schedule.interchange.note && (
            <p className="text-xs gt-text-secondary m-0">{schedule.interchange.note}</p>
          )}
        </div>
      )}

      <footer className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--color-border-subtle)]">
        <div className="flex flex-wrap gap-1.5">
          {schedule.tickets.map((ticket) => (
            <span
              key={`${ticket.operator}-${ticket.lines.join('-')}`}
              className="text-xs font-semibold px-2.5 py-1 rounded-[var(--radius-pill)] bg-[var(--color-surface-subtle)] gt-text-primary tabular-nums"
            >
              {ticket.operator === 'pink' ? 'Pink' : 'Maha'} · ₹{ticket.fareInr}
            </span>
          ))}
        </div>
        <span className="text-sm font-extrabold gt-text-primary tabular-nums">
          {t.metroTotalLabel} ₹{schedule.totalFareInr}
        </span>
      </footer>

      <p className="text-[11px] gt-text-tertiary m-0">{t.metroTimetableNote}</p>
    </section>
  );
}
