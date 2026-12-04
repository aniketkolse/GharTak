import React, { useEffect, useMemo, useState } from 'react';
import { Sparkles, Send, CheckCircle2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { DesktopSidebar } from '../../components/DesktopSidebar';
import { buildOfficialHeaders } from '../../lib/tokens';
import { safeFetchJson } from '../../lib/api';
import { createFirestoreOfficialReply, type OfficialReplyItem } from '../../lib/firebase';

const AGENCIES = [
  'Pune IT City Metro Line 3',
  'PMPML Feeder Buses',
  'PMC / PMRDA',
  'Hinjawadi Companies',
];

export const ReplyToRiders: React.FC = () => {
  const {
    stations,
    user,
    demoOfficialSignedIn,
    setDemoOfficialSignedIn,
    liveReports,
    weeklyHotspots,
    officialReplies,
    refreshOfficialReplies,
    showToast,
  } = useApp();

  const queueItems = useMemo(() => {
    if (liveReports.length > 0) {
      return liveReports.slice(0, 6).map((r) => ({
        id: r.id,
        stationId: r.stationId,
        stationName: r.stationName,
        exit: r.exit,
        agency: r.problemType === 'BUS_LATE' ? 'PMPML Feeder Buses' : 'Pune IT City Metro Line 3',
        issue: `${r.problemType.replace('_', ' ')} · ${r.confirmations} riders`,
      }));
    }
    return weeklyHotspots.slice(0, 6).map((h, idx) => ({
      id: `${h.stationId}-${idx}`,
      stationId: h.stationId,
      stationName: h.station,
      exit: h.exit,
      agency: h.agency || 'Pune IT City Metro Line 3',
      issue: `${h.issue.replace('_', ' ')} · ${h.count} reports`,
    }));
  }, [liveReports, weeklyHotspots]);

  const [stationId, setStationId] = useState(
    queueItems[0]?.stationId || stations[0]?.id || ''
  );
  const [exit, setExit] = useState(queueItems[0]?.exit || 'Exit 1');
  const [agency, setAgency] = useState(queueItems[0]?.agency || AGENCIES[0]);
  const [status, setStatus] = useState<'HEARD' | 'WORKING' | 'FIXED'>('WORKING');
  const [messageEn, setMessageEn] = useState('');
  const [messageMr, setMessageMr] = useState('');
  const [messageHi, setMessageHi] = useState('');
  const [translating, setTranslating] = useState(false);
  const [publishing, setPublishing] = useState(false);

  useEffect(() => {
    if (!stationId && stations.length > 0) {
      setStationId(queueItems[0]?.stationId || stations[0].id);
    }
  }, [stationId, stations, queueItems]);

  useEffect(() => {
    if (!demoOfficialSignedIn && !user) {
      setDemoOfficialSignedIn(true);
    }
  }, [demoOfficialSignedIn, user, setDemoOfficialSignedIn]);

  const handleAutoTranslate = async () => {
    if (!messageEn.trim()) return;
    setTranslating(true);
    try {
      const headers = await buildOfficialHeaders(user, true);
      const res = await safeFetchJson<{ messageMr?: string; messageHi?: string }>(
        '/api/desk/translate',
        {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ stationId, agency, messageEn }),
        }
      );
      if (res.ok && res.data.messageMr && res.data.messageHi) {
        setMessageMr(res.data.messageMr);
        setMessageHi(res.data.messageHi);
        showToast('Translated to Marathi & Hindi via Gemini!');
      }
    } catch {
      showToast('Could not auto-translate right now.');
    } finally {
      setTranslating(false);
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (publishing || messageEn.trim().length < 4) return;
    setPublishing(true);
    try {
      const headers = await buildOfficialHeaders(user, true);
      const res = await safeFetchJson<{ reply?: OfficialReplyItem }>('/api/desk/replies', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stationId,
          exit,
          agency,
          status,
          messageEn,
          messageMr,
          messageHi,
        }),
      });
      if (!res.ok) throw new Error('Publish failed');
      if (res.data.reply && user && user.emailVerified) {
        void createFirestoreOfficialReply({
          replyId: res.data.reply.id,
          stationId: res.data.reply.stationId,
          stationName: res.data.reply.stationName,
          exit: res.data.reply.exit,
          agency: res.data.reply.agency,
          status: res.data.reply.status,
          messageEn: res.data.reply.messageEn,
          messageMr: res.data.reply.messageMr,
          messageHi: res.data.reply.messageHi,
        });
      }
      await refreshOfficialReplies();
      showToast('Published! Riders receive push alert & see update in Helpers.');
    } catch {
      showToast('Failed to publish official reply.');
    } finally {
      setPublishing(false);
    }
  };

  const activeStation = stations.find((s) => s.id === stationId);

  return (
    <div className="min-h-screen flex bg-[var(--color-chai-cream)]">
      <DesktopSidebar portal="desk" />

      <main className="flex-1 p-6 lg:p-8 max-w-[1260px]">
        <header className="pb-5 border-b-2 border-[var(--color-border)]">
          <div className="text-xs font-extrabold uppercase tracking-wider text-[var(--color-metro-pink)]">
            Closed-Loop Civic Feedback
          </div>
          <h1 className="text-3xl font-extrabold text-[var(--color-night-ink)] mt-0.5">
            Reply to Riders (English → Marathi &amp; Hindi)
          </h1>
        </header>

        {/* 3-Column Workbench */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 mt-6">
          {/* Column 1: Live Queue */}
          <section className="lg:col-span-3 gt-card bg-[var(--color-card)] p-4 flex flex-col gap-3">
            <h2 className="text-sm font-extrabold text-[var(--color-night-ink)]">
              Open Problem Queue
            </h2>
            {queueItems.length === 0 ? (
              <p className="text-xs font-semibold text-[var(--color-text-muted)] py-4 text-center">
                No open rider reports right now. Pick any station manually on the right.
              </p>
            ) : (
              queueItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setStationId(item.stationId);
                    setExit(item.exit);
                    setAgency(item.agency);
                  }}
                  className={`p-3 rounded-xl border-2 text-left transition-colors ${
                    stationId === item.stationId
                      ? 'bg-[var(--color-metro-pink-soft)] border-[var(--color-metro-pink)]'
                      : 'bg-[var(--color-chai-cream)] border-[var(--color-border)]'
                  }`}
                >
                  <div className="text-xs font-extrabold text-[var(--color-night-ink)]">
                    {item.stationName} · {item.exit}
                  </div>
                  <div className="text-[11px] font-bold text-[var(--color-text-muted)] mt-0.5">
                    {item.issue}
                  </div>
                </button>
              ))
            )}
          </section>

          {/* Column 2: Composer + Auto-translate */}
          <form
            onSubmit={(e) => void handlePublish(e)}
            className="lg:col-span-5 gt-card bg-[var(--color-card)] p-5 flex flex-col gap-3.5"
          >
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] font-extrabold uppercase text-[var(--color-text-muted)]">
                  Station
                </label>
                <select
                  value={stationId}
                  onChange={(e) => setStationId(e.target.value)}
                  className="w-full mt-1 min-h-[42px] px-3 rounded-xl border-2 border-[var(--color-border)] text-xs font-extrabold text-[var(--color-night-ink)]"
                >
                  {stations.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name.en}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-extrabold uppercase text-[var(--color-text-muted)]">
                  Exit / Gate
                </label>
                <input
                  type="text"
                  value={exit}
                  onChange={(e) => setExit(e.target.value)}
                  className="w-full mt-1 min-h-[42px] px-3 rounded-xl border-2 border-[var(--color-border)] text-xs font-extrabold text-[var(--color-night-ink)]"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-extrabold uppercase text-[var(--color-text-muted)]">
                Agency &amp; Status
              </label>
              <div className="flex flex-wrap gap-2 mt-1">
                <select
                  value={agency}
                  onChange={(e) => setAgency(e.target.value)}
                  className="flex-1 min-h-[42px] px-3 rounded-xl border-2 border-[var(--color-border)] text-xs font-extrabold text-[var(--color-night-ink)]"
                >
                  {AGENCIES.map((ag) => (
                    <option key={ag} value={ag}>
                      {ag}
                    </option>
                  ))}
                </select>
                {(['HEARD', 'WORKING', 'FIXED'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatus(st)}
                    className={`min-h-[42px] px-3 rounded-full text-xs font-extrabold border-2 ${
                      status === st
                        ? 'bg-[var(--color-night-ink)] text-[var(--color-text-white)] border-[var(--color-night-ink)]'
                        : 'bg-[var(--color-chai-cream)] text-[var(--color-night-ink)] border-[var(--color-border)]'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-extrabold uppercase text-[var(--color-text-muted)]">
                  English Reply
                </label>
                <button
                  type="button"
                  onClick={() => void handleAutoTranslate()}
                  disabled={translating}
                  className="text-xs font-extrabold text-[var(--color-metro-blue)] inline-flex items-center gap-1 hover:underline"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{translating ? 'Translating…' : 'Auto-translate (Gemini)'}</span>
                </button>
              </div>
              <textarea
                rows={3}
                value={messageEn}
                onChange={(e) => setMessageEn(e.target.value)}
                className="w-full mt-1 p-3 rounded-xl bg-[var(--color-chai-cream)] border-2 border-[var(--color-night-ink)] text-xs font-bold text-[var(--color-night-ink)]"
              />
            </div>

            <div>
              <label className="text-[11px] font-extrabold uppercase text-[var(--color-text-muted)]">
                मराठी (Marathi)
              </label>
              <textarea
                rows={2}
                value={messageMr}
                onChange={(e) => setMessageMr(e.target.value)}
                className="w-full mt-1 p-2.5 rounded-xl bg-[var(--color-chai-cream)] border border-[var(--color-border)] text-xs font-bold text-[var(--color-night-ink)]"
              />
            </div>

            <div>
              <label className="text-[11px] font-extrabold uppercase text-[var(--color-text-muted)]">
                हिंदी (Hindi)
              </label>
              <textarea
                rows={2}
                value={messageHi}
                onChange={(e) => setMessageHi(e.target.value)}
                className="w-full mt-1 p-2.5 rounded-xl bg-[var(--color-chai-cream)] border border-[var(--color-border)] text-xs font-bold text-[var(--color-night-ink)]"
              />
            </div>

            <button
              type="submit"
              disabled={publishing}
              className="gt-btn gt-btn-pink w-full text-sm"
            >
              <Send className="w-4 h-4" />
              <span>{publishing ? 'Publishing…' : 'Publish Reply to Riders'}</span>
            </button>
          </form>

          {/* Column 3: WHAT RIDERS SEE Mobile Preview */}
          <section className="lg:col-span-4 gt-card bg-[var(--color-night-ink)] text-[var(--color-text-white)] p-5 flex flex-col gap-4">
            <div className="text-xs font-extrabold uppercase tracking-wider text-[var(--color-gold-badge)]">
              WHAT RIDERS SEE (HELPERS TAB)
            </div>

            <div className="rounded-[var(--radius-lg)] bg-[var(--color-chai-cream)] text-[var(--color-night-ink)] p-4 border-2 border-[var(--color-card)]">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--color-senior-green)] mb-2">
                YOUR REPORTS WERE HEARD
              </div>
              <div className="gt-card bg-[var(--color-card)] p-3 border-l-8 border-l-[var(--color-senior-green)]">
                <div className="flex items-center justify-between text-xs font-extrabold">
                  <span>
                    {activeStation?.name.en || stationId} · {exit}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-[var(--color-senior-green-soft)] text-[var(--color-senior-green)] text-[10px]">
                    {status}
                  </span>
                </div>
                <p className="text-xs font-bold mt-1.5 leading-snug">{messageMr}</p>
                <p className="text-[11px] font-semibold text-[var(--color-text-muted)] mt-1">
                  {agency}
                </p>
              </div>
            </div>

            <div className="text-xs font-semibold text-[var(--color-surface-warm)] opacity-85 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-[var(--color-senior-green-soft)] shrink-0" />
              <span>{officialReplies.length} live official updates synced with riders</span>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};
