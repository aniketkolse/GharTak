import React from 'react';
import { Bus, Clock, MapPin } from 'lucide-react';
import type { I18nStrings } from '../../data/i18n';
import type { PmpmlRoute, PmpmlSearchResponse } from '../../lib/transitApi';

interface Props {
  result: PmpmlSearchResponse;
  t: I18nStrings;
}

function RouteRow({ route, t }: { route: PmpmlRoute; t: I18nStrings }) {
  const feeder = route.kind === 'metro-feeder';
  return (
    <li className="rounded-[var(--radius-md)] border border-[var(--color-border-subtle)] p-3.5 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5">
          <span
            className="font-mono text-sm font-extrabold px-2.5 py-1 rounded-[var(--radius-sm)] text-[var(--color-text-on-accent)]"
            style={{ backgroundColor: 'var(--color-accent-pink)' }}
          >
            {route.routeNumber}
          </span>
          <span
            className={`text-[11px] font-bold px-2 py-0.5 rounded-[var(--radius-pill)] ${
              feeder ? 'gt-bg-purple-soft gt-text-purple' : 'gt-bg-blue-soft gt-text-blue'
            }`}
          >
            {feeder ? t.pmpmlFeederBadge : t.pmpmlCityBadge}
          </span>
        </span>
        <span className="text-xs font-semibold gt-text-secondary inline-flex items-center gap-1">
          <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          {route.frequency}
        </span>
      </div>

      <p className="text-sm font-semibold gt-text-primary m-0 break-words">
        {route.origin} → {route.destination}
      </p>

      {route.viaStops.length > 0 && (
        <p className="text-xs gt-text-secondary m-0 break-words">
          {route.viaStops.slice(0, 6).join(' · ')}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs gt-text-secondary">
        {route.boardingPoint && (
          <span className="inline-flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            {t.pmpmlBoardingLabel} {route.boardingPoint}
          </span>
        )}
        <span className="tabular-nums">
          {t.pmpmlWindowLabel} {route.operatingWindow.first}–{route.operatingWindow.last}
        </span>
      </div>
    </li>
  );
}

export function PmpmlBusCard({ result, t }: Props) {
  return (
    <section className="gt-card p-4 sm:p-5 space-y-3" aria-label="PMPML buses">
      <h3 className="text-base font-extrabold gt-text-primary m-0 inline-flex items-center gap-2">
        <Bus className="w-4 h-4 gt-text-pink shrink-0" aria-hidden="true" />
        {t.pmpmlHeading}
      </h3>

      {result.matches.length === 0 ? (
        <p className="text-sm gt-text-secondary m-0">{t.pmpmlEmpty}</p>
      ) : (
        <ul className="space-y-2.5 list-none p-0 m-0">
          {result.matches.slice(0, 6).map((route) => (
            <RouteRow key={route.routeNumber} route={route} t={t} />
          ))}
        </ul>
      )}

      <p className="text-[11px] gt-text-tertiary m-0">{t.pmpmlVerifiedNote}</p>
    </section>
  );
}
