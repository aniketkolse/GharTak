import React, { useMemo, useState } from 'react';
import { IndianRupee, Loader2, Luggage, Moon, Route as RouteIcon } from 'lucide-react';
import type { I18nStrings, Lang } from '../../data/i18n';
import {
  currentIstHhMm,
  postAutoFare,
  type AutoFareResponse,
  type DistanceSource,
} from '../../lib/transitApi';

interface Props {
  t: I18nStrings;
  lang: Lang;
  stations: Array<{ id: string; name: { en: string; mr: string; hi: string } }>;
  initialStationId?: string;
  initialDistanceKm?: number;
}

type Mode = 'distance' | 'point';

function sourceLabel(source: DistanceSource, t: I18nStrings): string {
  if (source === 'user') return t.autoFareSourceUser;
  if (source === 'osrm') return t.autoFareSourceRoad;
  return t.autoFareSourceApprox;
}

export function AutoFareWidget({ t, lang, stations, initialStationId, initialDistanceKm }: Props) {
  const [mode, setMode] = useState<Mode>('distance');
  const [distance, setDistance] = useState(String(initialDistanceKm ?? 5));
  const [fromStationId, setFromStationId] = useState(initialStationId ?? stations[0]?.id ?? '');
  const [destination, setDestination] = useState('');
  const [luggage, setLuggage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AutoFareResponse | null>(null);

  const stationName = useMemo(() => {
    const station = stations.find((s) => s.id === fromStationId);
    return station ? station.name[lang] || station.name.en : '';
  }, [stations, fromStationId, lang]);

  const calculate = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const body =
        mode === 'distance'
          ? { distanceKm: Number(distance), lang, timeIST: currentIstHhMm(), luggageCount: luggage }
          : {
              fromStationId,
              destinationText: destination.trim(),
              lang,
              timeIST: currentIstHhMm(),
              luggageCount: luggage,
            };
      const data = await postAutoFare(body);
      setResult(data);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : t.autoFareError);
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="gt-card p-4 sm:p-5 space-y-4" aria-label={t.autoFareHeading}>
      <h3 className="text-base font-extrabold gt-text-primary m-0 inline-flex items-center gap-2">
        <RouteIcon className="w-4 h-4 gt-text-orange shrink-0" aria-hidden="true" />
        {t.autoFareHeading}
      </h3>

      <div role="group" aria-label="Fare mode" className="grid grid-cols-2 gap-2">
        {(
          [
            ['distance', t.autoFareModeDistance],
            ['point', t.autoFareModePoint],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setMode(value)}
            aria-pressed={mode === value}
            className={`min-h-[48px] px-3 py-2 rounded-[var(--radius-buttons)] text-xs font-bold border-2 cursor-pointer transition-colors ${
              mode === value
                ? 'bg-[var(--color-accent-orange-soft)] border-[var(--color-accent-orange)] gt-text-primary'
                : 'bg-[var(--color-surface-raised)] border-[var(--color-border-subtle)] gt-text-secondary hover:gt-text-primary'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <form onSubmit={calculate} className="space-y-3">
        {mode === 'distance' ? (
          <div className="space-y-1.5">
            <label htmlFor="auto-fare-distance" className="block text-xs font-bold gt-text-primary">
              {t.autoFareDistanceLabel}
            </label>
            <input
              id="auto-fare-distance"
              type="number"
              inputMode="decimal"
              min={0.5}
              max={35}
              step={0.1}
              value={distance}
              onChange={(e) => setDistance(e.target.value)}
              className="gt-input w-full text-sm tabular-nums"
            />
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              <label htmlFor="auto-fare-station" className="block text-xs font-bold gt-text-primary">
                {t.autoFareFromLabel}
              </label>
              <select
                id="auto-fare-station"
                value={fromStationId}
                onChange={(e) => setFromStationId(e.target.value)}
                className="gt-input w-full text-sm"
              >
                {stations.map((station) => (
                  <option key={station.id} value={station.id}>
                    {station.name[lang] || station.name.en}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="auto-fare-destination" className="block text-xs font-bold gt-text-primary">
                {t.autoFareDestinationLabel}
              </label>
              <input
                id="auto-fare-destination"
                type="text"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder={t.autoFareDestinationPlaceholder}
                className="gt-input w-full text-sm"
                required
              />
            </div>
          </>
        )}

        <div className="space-y-1.5">
          <label htmlFor="auto-fare-luggage" className="block text-xs font-bold gt-text-primary">
            {t.autoFareLuggageLabel}
          </label>
          <input
            id="auto-fare-luggage"
            type="number"
            inputMode="numeric"
            min={0}
            max={6}
            step={1}
            value={luggage}
            onChange={(e) => setLuggage(Math.max(0, Math.min(6, Number(e.target.value) || 0)))}
            className="gt-input w-full text-sm tabular-nums"
          />
        </div>

        <button type="submit" disabled={loading} className="gt-btn gt-btn-orange w-full">
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>{t.autoFareCalculating}</span>
            </>
          ) : (
            <>
              <IndianRupee className="w-4 h-4" aria-hidden="true" />
              <span>{t.autoFareCalculateBtn}</span>
            </>
          )}
        </button>
      </form>

      {error && (
        <p role="alert" className="text-xs font-semibold gt-text-danger m-0">
          {error}
        </p>
      )}

      {result && (
        <div className="rounded-[var(--radius-md)] border border-[var(--color-border-subtle)] p-3.5 space-y-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wide gt-text-secondary">
              {t.autoFareFinalLabel}
            </span>
            <span className="text-2xl font-extrabold gt-text-primary tabular-nums">
              ₹{result.finalFareInr}
            </span>
          </div>

          <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs m-0">
            <dt className="gt-text-secondary">{t.autoFareDayLabel}</dt>
            <dd className="m-0 text-right font-semibold gt-text-primary tabular-nums">
              ₹{result.dayFareInr}
            </dd>
            <dt className="gt-text-secondary inline-flex items-center gap-1">
              <Moon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {t.autoFareNightLabel}
            </dt>
            <dd className="m-0 text-right font-semibold gt-text-primary tabular-nums">
              ₹{result.nightSurchargeInr}
            </dd>
            <dt className="gt-text-secondary inline-flex items-center gap-1">
              <Luggage className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {t.autoFareLuggageFeeLabel}
            </dt>
            <dd className="m-0 text-right font-semibold gt-text-primary tabular-nums">
              ₹{result.luggageFeeInr}
            </dd>
          </dl>

          <p className="text-[11px] gt-text-secondary m-0">
            {result.distanceKm} {t.metroDistanceUnit} · {sourceLabel(result.distanceSource, t)}
            {mode === 'point' && stationName ? ` · ${stationName}` : ''}
          </p>

          <p className="text-[11px] gt-text-tertiary m-0">
            {t.autoFareRuleLabel}: {result.ruleExplanation}
          </p>

          {result.noSurchargeNote && (
            <p className="gt-bg-warn-soft text-[11px] font-medium gt-text-primary rounded-[var(--radius-sm)] p-2 m-0">
              {result.noSurchargeNote}
            </p>
          )}

          {result.luggageFeeNote && (
            <p className="text-[11px] gt-text-tertiary m-0">{result.luggageFeeNote}</p>
          )}
        </div>
      )}
    </section>
  );
}
