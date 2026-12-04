import { useCallback, useEffect, useState } from 'react';
import type { LatLng } from '../types/doorToDoor';

export interface PuneOriginPreset {
  id: string;
  label: string;
  lat: number;
  lng: number;
}

export const PUNE_ORIGIN_PRESETS: PuneOriginPreset[] = [
  { id: 'hinjawadi-ph1', label: 'Hinjawadi Phase I', lat: 18.5913, lng: 73.7389 },
  { id: 'wakad-chowk', label: 'Wakad Chowk', lat: 18.5967, lng: 73.7604 },
  { id: 'baner', label: 'Baner', lat: 18.559, lng: 73.7868 },
  { id: 'shivajinagar', label: 'Shivajinagar', lat: 18.5308, lng: 73.8475 },
  { id: 'kothrud', label: 'Kothrud', lat: 18.5074, lng: 73.8077 },
  { id: 'pune-station', label: 'Pune Station', lat: 18.5289, lng: 73.8744 },
];

export type UserLocationStatus =
  | 'locating'
  | 'granted'
  | 'denied'
  | 'out_of_pune'
  | 'manual';

function isInsidePuneBounds(lat: number, lng: number): boolean {
  return lat >= 18.4 && lat <= 18.7 && lng >= 73.65 && lng <= 74.02;
}

export interface UseUserLocationResult {
  coords: LatLng | null;
  status: UserLocationStatus;
  manualPreset: PuneOriginPreset | null;
  activeLabel: string | null;
  selectPreset: (preset: PuneOriginPreset) => void;
  retryLiveGps: () => void;
}

export function useUserLocation(): UseUserLocationResult {
  const [coords, setCoords] = useState<LatLng | null>(null);
  const [status, setStatus] = useState<UserLocationStatus>('locating');
  const [manualPreset, setManualPreset] = useState<PuneOriginPreset | null>(null);

  const requestGps = useCallback(() => {
    setManualPreset(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setCoords(null);
      setStatus('denied');
      return;
    }

    setStatus('locating');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        if (isInsidePuneBounds(lat, lng)) {
          setCoords({ lat, lng });
          setStatus('granted');
        } else {
          setCoords(null);
          setStatus('out_of_pune');
        }
      },
      () => {
        setCoords(null);
        setStatus('denied');
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  }, []);

  useEffect(() => {
    requestGps();
  }, [requestGps]);

  const selectPreset = useCallback((preset: PuneOriginPreset) => {
    setManualPreset(preset);
    setCoords({ lat: preset.lat, lng: preset.lng });
    setStatus('manual');
  }, []);

  const activeLabel =
    status === 'manual' && manualPreset
      ? manualPreset.label
      : status === 'granted'
        ? 'Live Pune GPS'
        : null;

  return {
    coords,
    status,
    manualPreset,
    activeLabel,
    selectPreset,
    retryLiveGps: requestGps,
  };
}
