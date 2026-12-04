import React, { useEffect, useState } from 'react';
import { Bus, Clock, IndianRupee, Radio } from 'lucide-react';
import type { I18nStrings, Lang } from '../../data/i18n';
import {
  currentIstHhMm,
  fetchMetroSchedule,
  fetchPmpmlSearch,
  postAutoFare,
  type AutoFareResponse,
  type MetroScheduleResponse,
  type PmpmlSearchResponse,
} from '../../lib/transitApi';
import type { LiveAlert } from '../../lib/transitApi';

interface Props {
  stationId: string;
  stationName: string;
  lang: Lang;
  t: I18nStrings;
  alerts: LiveAlert[];
}

interface FusedState {
  schedule: MetroScheduleResponse | null;
  buses: PmpmlSearchResponse | null;
  autoFare: AutoFareResponse | null;
}

const EMPTY: FusedState = { schedule: null, buses: null, autoFare: null };

export function FusedContextCard({ stationId, stationName, lang, t, alerts }: Props) {
  const [state, setState] = useState<FusedState>(EMPTY);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!stationId) return;
    let cancelled = false;
    setLoading(true);

    const toDistrictCourt = stationId !== 'district-court';
    const timeIST = currentIstHhMm();

    const schedulePromise = fetchMetroSchedule({
      from: toDistrictCourt ? stationId : 'district-court',
      to: toDistrictCourt ? 'district-court' : 'maan',
      lang,
      timeIST,
    }).catch(() => null);

    const busesPromise = fetchPmpmlSearch({ station: stationId, lang }).catch(() => null);
    const farePromise = postAutoFare({ distanceKm: 1.5, lang, timeIST }).catch(() => null);

    Promise.all([schedulePromise, busesPromise, farePromise]).then(
      ([schedule, buses, autoFare]) => {
        if (cancelled) return;
        setState({ schedule, buses, autoFare });
        setLoading(false);
      }
    );

    return () => {
      cancelled = true;
    };
  }, [stationId, lang]);

  const firstLeg = state.schedule?.legs[0] ?? null;
  const nextTrain = firstLeg?.nextDepartures[0]?.estimatedAt ?? null;
  const topBuses = state.buses?.matches.slice(0, 3) ?? [];

  if (loading && !state.schedule && !state.buses && !state.autoFare) {
    return (
      <div className="gt-card p-4 space-y-2" aria-busy="true">
        <div className="gt-skeleton h-4 w-1/2" />
        <div className="gt-skeleton h-4 w-3/4" />
      </div>
    );
  }

  return (
    <section className="gt-card p-4 space-y-3" aria-label={t.fusedHeading}>
      <h3 className="text-sm font-extrabold gt-text-primary m-0">{t.fusedHeading}</h3>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {firstLeg && (
          <div className="rounded-[var(--radius-sm)] bg-[var(--color-surface-subtle)] p-2.5 space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wide gt-text-secondary inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {t.fusedNextTrain}
            </span>
            <p className="text-sm font-extrabold gt-text-primary m-0 tabular-nums">
              {firstLeg.serviceEnded ? t.metroServiceEnded : nextTrain || t.metroNoService}
            </p>
            <p className="text-[11px] gt-text-secondary m-0 tabular-nums">
              ₹{firstLeg.fareInr} · {firstLeg.distanceKm} {t.metroDistanceUnit}
            </p>
          </div>
        )}

        <div className="rounded-[var(--radius-sm)] bg-[var(--color-surface-subtle)] p-2.5 space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wide gt-text-secondary inline-flex items-center gap-1">
            <Bus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            {t.fusedBuses}
          </span>
          {topBuses.length > 0 ? (
            <p className="text-sm font-extrabold gt-text-primary m-0 break-words">
              {topBuses.map((b) => b.routeNumber).join(' · ')}
            </p>
          ) : (
            <p className="text-xs gt-text-secondary m-0">{t.pmpmlEmpty}</p>
          )}
        </div>

        {state.autoFare && (
          <div className="rounded-[var(--radius-sm)] bg-[var(--color-surface-subtle)] p-2.5 space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wide gt-text-secondary inline-flex items-center gap-1">
              <IndianRupee className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {t.fusedFare}
            </span>
            <p className="text-sm font-extrabold gt-text-primary m-0 tabular-nums">
              ₹{state.autoFare.finalFareInr}
              <span className="text-[11px] font-medium gt-text-secondary">
                {' '}
                · {state.autoFare.baseDistanceKm} {t.metroDistanceUnit}
              </span>
            </p>
          </div>
        )}

        <div className="rounded-[var(--radius-sm)] bg-[var(--color-surface-subtle)] p-2.5 space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wide gt-text-secondary inline-flex items-center gap-1">
            <Radio className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            {t.fusedAlerts}
          </span>
          {alerts.length > 0 ? (
            <ul className="list-none p-0 m-0 space-y-1">
              {alerts.slice(0, 2).map((alert) => (
                <li key={alert.reportId} className="text-xs gt-text-primary m-0">
                  <strong>{alert.exit || stationName}</strong> — {alert.summary}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs gt-text-secondary m-0">{t.fusedNoAlerts}</p>
          )}
        </div>
      </div>
    </section>
  );
}
