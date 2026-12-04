import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Trash2,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { DesktopSidebar } from '../../components/DesktopSidebar';
import { buildOfficialHeaders } from '../../lib/tokens';
import { safeFetchJson } from '../../lib/api';
import {
  listOfficialAllowlist,
  upsertOfficialAllowlist,
  deleteOfficialAllowlist,
} from '../../lib/firebase';

type TeamTab = 'reports' | 'stations' | 'officials' | 'gemini';

interface TeamOverviewPayload {
  autoKeptToday: number;
  autoHiddenToday: number;
  unsureReports: Array<{
    id: string;
    stationName: string;
    exit: string;
    problemType: string;
    summary: string;
    distanceMeters?: number;
    geminiCheckNote?: string;
    moderationStatus?: 'kept' | 'unsure' | 'hidden';
  }>;
  stations: Array<{
    id: string;
    name: { en: string };
    status: 'OPEN' | 'CLOSED';
    frequencyEstimate: string;
    exits: string[];
    lifts: string[];
    note?: string;
  }>;
  officials: Array<{
    email: string;
    role: string;
    agency: string;
  }>;
  transitSync: {
    syncedAtIso: string;
    gtfsRoutesCount?: number;
    pmpmlStopsCount?: number;
  };
  geminiUsage: {
    mainModel: string;
    fastModel: string;
    liveModel: string;
    ttsModel: string;
  };
}

export const TeamConsole: React.FC = () => {
  const { user, demoOfficialSignedIn, setDemoOfficialSignedIn, showToast } = useApp();
  const [tab, setTab] = useState<TeamTab>('reports');
  const [data, setData] = useState<TeamOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [newOfficialEmail, setNewOfficialEmail] = useState('');
  const [newOfficialAgency, setNewOfficialAgency] = useState('Pune IT City Metro Line 3');
  const [syncing, setSyncing] = useState(false);

  // Station editor state
  const [editStationId, setEditStationId] = useState('hinjawadi-ph1');
  const [editStatus, setEditStatus] = useState<'OPEN' | 'CLOSED'>('OPEN');
  const [editFreq, setEditFreq] = useState('');
  const [editNote, setEditNote] = useState('');

  useEffect(() => {
    if (!demoOfficialSignedIn && !user) {
      setDemoOfficialSignedIn(true);
    }
  }, [demoOfficialSignedIn, user, setDemoOfficialSignedIn]);

  const loadTeamOverview = async () => {
    setLoading(true);
    try {
      const headers = await buildOfficialHeaders(user, true);
      const [res, fsAllowlist] = await Promise.all([
        safeFetchJson<TeamOverviewPayload>('/api/team/reports', { headers }),
        user && user.emailVerified ? listOfficialAllowlist().catch(() => []) : Promise.resolve([]),
      ]);
      if (res.ok) {
        const mergedOfficials = [...(res.data.officials ?? [])];
        const existingEmails = new Set(mergedOfficials.map((o) => o.email.toLowerCase()));
        for (const entry of fsAllowlist) {
          if (entry.active && !existingEmails.has(entry.email.toLowerCase())) {
            existingEmails.add(entry.email.toLowerCase());
            mergedOfficials.push({
              email: entry.email,
              role: entry.role,
              agency: entry.agency,
            });
          }
        }
        setData({ ...res.data, officials: mergedOfficials });
        const first = res.data.stations.find((s) => s.id === editStationId) || res.data.stations[0];
        if (first) {
          setEditStatus(first.status);
          setEditFreq(first.frequencyEstimate);
          setEditNote(first.note || '');
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTeamOverview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const handleModerate = async (reportId: string, decision: 'keep' | 'hide') => {
    try {
      const headers = await buildOfficialHeaders(user, true);
      const res = await safeFetchJson<Partial<TeamOverviewPayload>>(
        `/api/team/reports/${encodeURIComponent(reportId)}`,
        {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ decision }),
        }
      );
      if (res.ok) {
        setData((prev) =>
          prev
            ? {
                ...prev,
                autoKeptToday: res.data.autoKeptToday ?? prev.autoKeptToday,
                autoHiddenToday: res.data.autoHiddenToday ?? prev.autoHiddenToday,
                unsureReports: res.data.unsureReports ?? prev.unsureReports,
              }
            : prev
        );
        showToast(decision === 'keep' ? 'Report kept & published.' : 'Report hidden.');
      }
    } catch {
      showToast('Moderation action failed.');
    }
  };

  const handleSaveStation = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const headers = await buildOfficialHeaders(user, true);
      const res = await safeFetchJson<{ station?: TeamOverviewPayload['stations'][number] }>(
        '/api/team/stations',
        {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: editStationId,
            status: editStatus,
            frequencyEstimate: editFreq,
            note: editNote,
          }),
        }
      );
      if (res.ok) {
        showToast('Verified station info updated!');
        void loadTeamOverview();
      }
    } catch {
      showToast('Failed to update station info.');
    }
  };

  const handleAddOfficial = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = newOfficialEmail.trim().toLowerCase();
    if (!cleanEmail.includes('@')) return;
    try {
      const headers = await buildOfficialHeaders(user, true);
      const res = await safeFetchJson<{ officials?: TeamOverviewPayload['officials'] }>(
        '/api/team/officials',
        {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail, agency: newOfficialAgency }),
        }
      );
      if (user && user.emailVerified) {
        await upsertOfficialAllowlist({
          email: cleanEmail,
          role: 'official',
          agency: newOfficialAgency,
          active: true,
        }).catch(() => {});
      }
      if (res.ok && res.data.officials) {
        setData((prev) => (prev ? { ...prev, officials: res.data.officials! } : prev));
        setNewOfficialEmail('');
        showToast('Added official to City Desk allowlist.');
      }
    } catch {
      showToast('Failed to add official.');
    }
  };

  const handleRemoveOfficial = async (email: string) => {
    if (email.toLowerCase() === 'aniketkolse07@gmail.com') return;
    try {
      const headers = await buildOfficialHeaders(user, true);
      const res = await safeFetchJson<{ officials?: TeamOverviewPayload['officials'] }>(
        `/api/team/officials/${encodeURIComponent(email)}`,
        { method: 'DELETE', headers }
      );
      if (user && user.emailVerified) {
        await deleteOfficialAllowlist(email).catch(() => {});
      }
      if (res.ok && res.data.officials) {
        setData((prev) => (prev ? { ...prev, officials: res.data.officials! } : prev));
        showToast(`Removed ${email} from City Desk allowlist.`);
      }
    } catch {
      showToast('Failed to remove official.');
    }
  };

  const handleTransitSync = async () => {
    setSyncing(true);
    try {
      const headers = await buildOfficialHeaders(user, true);
      const res = await safeFetchJson<{ transitSync?: TeamOverviewPayload['transitSync'] }>(
        '/api/team/transit-sync',
        { method: 'POST', headers }
      );
      if (res.ok && res.data.transitSync) {
        setData((prev) => (prev ? { ...prev, transitSync: res.data.transitSync! } : prev));
        showToast('GTFS + OSM Transit snapshot refreshed!');
      }
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="min-h-screen flex bg-[var(--color-chai-cream)]">
      <DesktopSidebar portal="team" />

      <main className="flex-1 p-6 lg:p-8 max-w-[1220px]">
        {/* Header + Auto-kept / Auto-hidden Badges matching PDF Page 6 */}
        <header className="pb-4 border-b-2 border-[var(--color-border)] flex flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-xs font-extrabold uppercase tracking-wider text-[var(--color-helper-purple)]">
                GharTak Operations · Admin Console
              </div>
              <h1 className="text-3xl font-extrabold text-[var(--color-night-ink)] mt-0.5">
                Team Console · Report check
              </h1>
              <p className="text-xs font-semibold text-[var(--color-text-muted)] mt-0.5">
                Most reports are checked automatically. You only see the unsure ones.
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="rounded-xl bg-[var(--color-senior-green-soft)] border-2 border-[var(--color-senior-green)] px-3.5 py-2">
                <div className="text-[11px] font-extrabold text-[var(--color-senior-green)]">
                  Auto-kept today
                </div>
                <div className="text-xl font-extrabold text-[var(--color-night-ink)] leading-tight">
                  {data?.autoKeptToday ?? 0}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--color-alert-red-soft)] border-2 border-[var(--color-alert-red)] px-3.5 py-2">
                <div className="text-[11px] font-extrabold text-[var(--color-alert-red)]">
                  Auto-hidden today
                </div>
                <div className="text-xl font-extrabold text-[var(--color-night-ink)] leading-tight">
                  {data?.autoHiddenToday ?? 0}
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {(
              [
                { id: 'reports', label: 'Report check · live' },
                { id: 'stations', label: 'Station info' },
                { id: 'officials', label: 'Offices & access' },
                { id: 'gemini', label: 'Gemini usage' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`min-h-[38px] px-4 rounded-full text-xs font-extrabold border-2 ${
                  tab === item.id
                    ? 'bg-[var(--color-helper-purple)] text-[var(--color-text-white)] border-[var(--color-night-ink)]'
                    : 'bg-[var(--color-card)] text-[var(--color-night-ink)] border-[var(--color-border)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            {[
              'Near the station (under 0.5 km)',
              '2+ riders agree = strong',
              'Gemini: makes sense, not abuse',
              'Max 1 report / 5 min per phone',
            ].map((rule) => (
              <span
                key={rule}
                className="px-3 py-1 rounded-full bg-[var(--color-card)] border border-[var(--color-night-ink)] text-[11px] font-bold text-[var(--color-night-ink)]"
              >
                {rule}
              </span>
            ))}
          </div>
        </header>

        {/* Tab 1: Report Check · Live (2-Column Layout matching PDF Page 6) */}
        {tab === 'reports' && (
          <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left 8 Columns: Unsure Reports Table / Queue */}
            <section className="lg:col-span-8 gt-card bg-[var(--white)] p-5">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-lg font-extrabold text-[var(--ink)]">
                  Unsure reports ({data?.unsureReports.length ?? 0})
                </h2>
                <span className="text-xs font-bold text-[var(--muted)]">
                  Gemini 3.5 Flash-Lite Check
                </span>
              </div>

              {loading ? (
                <p className="text-xs font-bold text-[var(--muted)]">Loading queue…</p>
              ) : (data?.unsureReports ?? []).length === 0 ? (
                <p className="text-sm font-bold text-[var(--green)]">
                  All unsure reports cleared!
                </p>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {data?.unsureReports.map((rep) => {
                    const isSpam = rep.moderationStatus === 'hidden';
                    return (
                      <div
                        key={rep.id}
                        className="p-3.5 rounded-[18px] bg-[var(--cream)] border-2 border-[var(--ink)] flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-extrabold text-[var(--ink)]">
                              {rep.stationName} · {rep.exit}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                                isSpam
                                  ? 'bg-[var(--red-soft)] text-[var(--red)]'
                                  : 'bg-[var(--violet-soft)] text-[var(--violet)]'
                              }`}
                            >
                              {isSpam ? 'Auto-hidden' : rep.geminiCheckNote || '? check'}
                            </span>
                            {rep.distanceMeters !== undefined && (
                              <span className="text-[11px] font-bold text-[var(--muted)]">
                                {(rep.distanceMeters / 1000).toFixed(2)} km from station
                              </span>
                            )}
                          </div>
                          <p className="text-sm font-bold text-[var(--ink)] mt-1">
                            {rep.summary}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleModerate(rep.id, 'keep')}
                            className="gt-btn gt-btn-green !min-h-[40px] !px-3.5 text-xs"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Keep</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleModerate(rep.id, 'hide')}
                            className="gt-btn gt-btn-danger !min-h-[40px] !px-3.5 text-xs"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Hide</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Right 4 Columns: Quick Station Info Editor Card */}
            <form
              onSubmit={(e) => void handleSaveStation(e)}
              className="lg:col-span-4 gt-card bg-[var(--white)] p-5 flex flex-col justify-between gap-3"
            >
              <div className="flex flex-col gap-2.5">
                <div className="text-xs font-extrabold uppercase tracking-wider text-[var(--violet)]">
                  STATION INFO
                </div>
                <h2 className="text-base font-extrabold text-[var(--ink)] leading-tight">
                  Verified Truth (`stations.json`)
                </h2>

                <select
                  value={editStationId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setEditStationId(nextId);
                    const found = data?.stations.find((s) => s.id === nextId);
                    if (found) {
                      setEditStatus(found.status);
                      setEditFreq(found.frequencyEstimate);
                      setEditNote(found.note || '');
                    }
                  }}
                  aria-label="Select station to edit"
                  className="min-h-[42px] px-3 rounded-[14px] border-[3px] border-[var(--ink)] text-xs font-extrabold text-[var(--ink)] bg-[var(--cream)]"
                >
                  {(data?.stations ?? []).map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name.en} ({st.status})
                    </option>
                  ))}
                </select>

                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as 'OPEN' | 'CLOSED')}
                    aria-label="Station status"
                    className="min-h-[40px] px-2.5 rounded-[12px] border-2 border-[var(--ink)] text-xs font-extrabold text-[var(--ink)]"
                  >
                    <option value="OPEN">OPEN</option>
                    <option value="CLOSED">CLOSED</option>
                  </select>
                  <input
                    type="text"
                    value={editFreq}
                    onChange={(e) => setEditFreq(e.target.value)}
                    placeholder="Every ~6–8m"
                    aria-label="Frequency estimate"
                    className="min-h-[40px] px-2.5 rounded-[12px] border-2 border-[var(--ink)] text-xs font-bold text-[var(--ink)]"
                  />
                </div>

                <textarea
                  rows={3}
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  placeholder="Verified note (e.g. Baner Gaon closed until Jan 2027)"
                  className="p-2.5 rounded-[12px] border-2 border-[var(--ink)] text-xs font-bold text-[var(--ink)] bg-[var(--cream)]"
                />
              </div>

              <button type="submit" className="gt-btn gt-btn-purple w-full text-xs">
                Save to stations.json
              </button>
            </form>
          </div>
        )}

        {/* Tab 2: Station Info Editor + GTFS Sync */}
        {tab === 'stations' && (
          <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-5">
            <form
              onSubmit={(e) => void handleSaveStation(e)}
              className="lg:col-span-7 gt-card bg-[var(--color-card)] p-5 flex flex-col gap-3.5"
            >
              <h2 className="text-lg font-extrabold text-[var(--color-night-ink)]">
                Verified Station Truth Editor (`stations.json`)
              </h2>

              <select
                value={editStationId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setEditStationId(nextId);
                  const found = data?.stations.find((s) => s.id === nextId);
                  if (found) {
                    setEditStatus(found.status);
                    setEditFreq(found.frequencyEstimate);
                    setEditNote(found.note || '');
                  }
                }}
                className="min-h-[44px] px-3 rounded-xl border-2 border-[var(--color-night-ink)] text-sm font-extrabold"
              >
                {(data?.stations ?? []).map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name.en} ({st.status})
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-2 gap-3">
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as 'OPEN' | 'CLOSED')}
                  className="min-h-[44px] px-3 rounded-xl border-2 border-[var(--color-border)] text-xs font-extrabold"
                >
                  <option value="OPEN">OPEN</option>
                  <option value="CLOSED">CLOSED</option>
                </select>
                <input
                  type="text"
                  value={editFreq}
                  onChange={(e) => setEditFreq(e.target.value)}
                  placeholder="Frequency estimate"
                  className="min-h-[44px] px-3 rounded-xl border-2 border-[var(--color-border)] text-xs font-bold"
                />
              </div>

              <textarea
                rows={3}
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="Verified station note (closures, concourse lift status)..."
                className="p-3 rounded-xl border-2 border-[var(--color-border)] text-xs font-bold"
              />

              <button type="submit" className="gt-btn gt-btn-purple text-sm">
                Save Verified Station Info
              </button>
            </form>

            <div className="lg:col-span-5 gt-card bg-[var(--color-card)] p-5 flex flex-col justify-between gap-4">
              <div>
                <h2 className="text-lg font-extrabold text-[var(--color-night-ink)]">
                  PMPML GTFS &amp; OSM Sync
                </h2>
                <p className="text-xs font-semibold text-[var(--color-text-muted)] mt-1">
                  Last synced: {data?.transitSync?.syncedAtIso || 'Loaded at startup'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleTransitSync()}
                disabled={syncing}
                className="gt-btn gt-btn-blue text-sm"
              >
                <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? 'Syncing…' : 'Sync Transit Now'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Tab 3: Offices & Access */}
        {tab === 'officials' && (
          <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 gt-card bg-[var(--color-card)] p-5">
              <h2 className="text-lg font-extrabold text-[var(--color-night-ink)] mb-3">
                Authorized Official Roster
              </h2>
              <div className="flex flex-col gap-2">
                {(data?.officials ?? []).map((off) => (
                  <div
                    key={off.email}
                    className="p-3 rounded-xl bg-[var(--color-chai-cream)] flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-extrabold text-[var(--color-night-ink)] truncate">
                        {off.email}
                      </div>
                      <div className="font-semibold text-[var(--color-text-muted)] truncate">
                        {off.agency}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-2.5 py-1 rounded-full bg-[var(--color-helper-purple-soft)] text-[var(--color-helper-purple)] font-extrabold">
                        {off.role}
                      </span>
                      {off.email.toLowerCase() !== 'aniketkolse07@gmail.com' && (
                        <button
                          type="button"
                          onClick={() => void handleRemoveOfficial(off.email)}
                          aria-label={`Remove ${off.email}`}
                          className="min-h-[36px] min-w-[36px] px-2.5 rounded-full bg-[var(--red-soft)] text-[var(--red)] border border-[var(--red)] inline-flex items-center justify-center gap-1 font-extrabold hover:opacity-90"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <form
              onSubmit={(e) => void handleAddOfficial(e)}
              className="lg:col-span-5 gt-card bg-[var(--color-card)] p-5 flex flex-col gap-3"
            >
              <h2 className="text-lg font-extrabold text-[var(--color-night-ink)]">
                Grant City Desk Access
              </h2>
              <input
                type="email"
                value={newOfficialEmail}
                onChange={(e) => setNewOfficialEmail(e.target.value)}
                placeholder="official@pmpml.org"
                required
                className="min-h-[44px] px-3 rounded-xl border-2 border-[var(--color-border)] text-xs font-bold"
              />
              <select
                value={newOfficialAgency}
                onChange={(e) => setNewOfficialAgency(e.target.value)}
                className="min-h-[44px] px-3 rounded-xl border-2 border-[var(--color-border)] text-xs font-extrabold"
              >
                <option value="Pune IT City Metro Line 3">Pune IT City Metro Line 3</option>
                <option value="PMPML Feeder Buses">PMPML Feeder Buses</option>
                <option value="PMC / PMRDA">PMC / PMRDA</option>
              </select>
              <button type="submit" className="gt-btn gt-btn-purple text-sm">
                <UserPlus className="w-4 h-4" />
                <span>Add Official</span>
              </button>
            </form>
          </div>
        )}

        {/* Tab 4: Gemini Usage */}
        {tab === 'gemini' && (
          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { role: 'Trip Plan, Sign Reader & Action Brief', model: data?.geminiUsage?.mainModel || 'gemini-4-hydrogen' },
              { role: 'Intent Extraction & Moderation', model: data?.geminiUsage?.fastModel || 'gemini-3.1-flash-lite' },
              { role: 'Live Bidirectional Voice', model: data?.geminiUsage?.liveModel || 'gemini-3.8-live' },
              { role: 'Trilingual TTS Voice', model: 'gemini-3.8-flash-lite-tts' },
            ].map((item) => (
              <div key={item.role} className="gt-card bg-[var(--color-card)] p-4">
                <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--color-helper-purple)]">
                  <Sparkles className="w-4 h-4" />
                  <span>Active Model</span>
                </div>
                <div className="text-base font-extrabold text-[var(--color-night-ink)] mt-1">
                  {item.model}
                </div>
                <div className="text-xs font-semibold text-[var(--color-text-muted)] mt-1">
                  {item.role}
                </div>
              </div>
            ))}

            <div className="sm:col-span-2 lg:col-span-4 gt-card bg-[var(--color-night-ink)] text-[var(--color-text-white)] p-4 flex items-center gap-3 text-xs font-bold">
              <ShieldCheck className="w-5 h-5 text-[var(--color-gold-badge)] shrink-0" />
              <span>
                All Gemini API keys live strictly server-side; zero keys shipped in browser bundle.
              </span>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
