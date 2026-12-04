import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, MessageSquareReply, Clock } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { DesktopSidebar } from '../../components/DesktopSidebar';
import { buildOfficialHeaders } from '../../lib/tokens';
import { safeFetchJson } from '../../lib/api';
import { createFirestoreOfficialReply, type OfficialReplyItem } from '../../lib/firebase';

interface DeskExitDetailPayload {
  exitKey: string;
  stationId: string;
  stationName: string;
  exitLabel: string;
  agency: string;
  weekLabel: string;
  status: 'HEARD' | 'WORKING' | 'FIXED';
  reportsThisWeek: number;
  peakWindow: string;
  worstProblem: string;
  worstProblemSharePercent: number;
  fixedThisMonthCount: number;
  hourlyBreakdown: Array<{ hourLabel: string; count: number; problem: string }>;
  problemShares: Array<{ problemType: string; label: string; percent: number }>;
  riderQuotes: Array<{ quote: string; timeAgo: string }>;
  liveAlerts: Array<{ id: string; summary: string; confirmations: number; expiresAtMs: number }>;
  auditTimeline: Array<{ timestamp: string; event: string; actor: string }>;
}

export const ExitDetail: React.FC = () => {
  const {
    routePath,
    navigate,
    user,
    demoOfficialSignedIn,
    setDemoOfficialSignedIn,
    refreshOfficialReplies,
    showToast,
  } = useApp();

  const exitSlug = routePath.replace('/desk/exits/', '').trim() || 'hinjawadi-ph1-exit-2';
  const [detail, setDetail] = useState<DeskExitDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [markingFixed, setMarkingFixed] = useState(false);

  useEffect(() => {
    if (!demoOfficialSignedIn && !user) {
      setDemoOfficialSignedIn(true);
    }
  }, [demoOfficialSignedIn, user, setDemoOfficialSignedIn]);

  useEffect(() => {
    let active = true;
    async function loadDetail() {
      setLoading(true);
      try {
        const headers = await buildOfficialHeaders(user, true);
        const res = await safeFetchJson<{ detail?: DeskExitDetailPayload }>(
          `/api/desk/exits/${encodeURIComponent(exitSlug)}`,
          { headers }
        );
        if (active && res.ok && res.data.detail) {
          setDetail(res.data.detail);
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadDetail();
    return () => {
      active = false;
    };
  }, [exitSlug, user]);

  const handleMarkFixed = async () => {
    if (!detail || markingFixed) return;
    setMarkingFixed(true);
    try {
      const headers = await buildOfficialHeaders(user, true);
      const res = await safeFetchJson<{
        detail?: DeskExitDetailPayload;
        reply?: OfficialReplyItem;
      }>(`/api/desk/exits/${encodeURIComponent(exitSlug)}/mark-fixed`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
      if (res.ok && res.data.detail) {
        setDetail(res.data.detail);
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
        showToast(`${detail.stationName} ${detail.exitLabel} marked FIXED and pushed to riders!`);
      }
    } catch {
      showToast('Could not mark exit fixed right now.');
    } finally {
      setMarkingFixed(false);
    }
  };

  const maxHour = Math.max(1, ...(detail?.hourlyBreakdown.map((h) => h.count) ?? [1]));

  return (
    <div className="min-h-screen flex bg-[var(--color-chai-cream)]">
      <DesktopSidebar portal="desk" />

      <main className="flex-1 p-6 lg:p-8 max-w-[1220px]">
        <button
          type="button"
          onClick={() => navigate('/desk')}
          className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--color-metro-pink)] hover:underline mb-3"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Weekly report card</span>
        </button>

        {/* Top Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b-2 border-[var(--color-border)]">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-3 py-1 rounded-full bg-[var(--color-card)] border border-[var(--color-night-ink)] text-xs font-extrabold text-[var(--color-night-ink)]">
                {detail?.agency || 'PMPML Feeder Buses'}
              </span>
              <span
                className={`px-3 py-1 rounded-full text-xs font-extrabold ${
                  detail?.status === 'FIXED'
                    ? 'bg-[var(--color-senior-green-soft)] text-[var(--color-senior-green)]'
                    : 'bg-[var(--color-metro-blue-soft)] text-[var(--color-metro-blue)]'
                }`}
              >
                {detail?.status || 'WORKING'}
              </span>
            </div>
            <h1 className="text-3xl font-extrabold text-[var(--color-night-ink)] mt-2">
              {loading
                ? 'Loading exit details…'
                : `${detail?.stationName} · ${detail?.exitLabel}`}
            </h1>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleMarkFixed()}
              disabled={markingFixed || detail?.status === 'FIXED'}
              className="min-h-[44px] px-4 rounded-full bg-[var(--color-senior-green)] text-[var(--color-text-white)] border-2 border-[var(--color-night-ink)] text-xs font-extrabold inline-flex items-center gap-1.5 shadow-[0_3px_0_var(--color-night-ink)] disabled:opacity-60"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{detail?.status === 'FIXED' ? 'Fixed' : markingFixed ? 'Saving…' : '✓ Mark fixed'}</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/desk/replies')}
              className="min-h-[44px] px-4 rounded-full bg-[var(--color-metro-pink)] text-[var(--color-text-white)] border-2 border-[var(--color-night-ink)] text-xs font-extrabold inline-flex items-center gap-1.5 shadow-[0_3px_0_var(--color-night-ink)]"
            >
              <MessageSquareReply className="w-4 h-4" />
              <span>Reply about this exit</span>
            </button>
          </div>
        </header>

        {/* 4 KPIs */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
          <div className="gt-card bg-[var(--color-card)] p-4">
            <div className="text-xs font-extrabold text-[var(--color-text-muted)]">Reports This Week</div>
            <div className="text-3xl font-extrabold text-[var(--color-night-ink)] mt-1">
              {detail?.reportsThisWeek ?? 0}
            </div>
          </div>
          <div className="gt-card bg-[var(--color-card)] p-4">
            <div className="text-xs font-extrabold text-[var(--color-text-muted)]">Peak Window</div>
            <div className="text-xl font-extrabold text-[var(--color-metro-pink)] mt-1">
              {detail?.peakWindow || '—'}
            </div>
          </div>
          <div className="gt-card bg-[var(--color-card)] p-4">
            <div className="text-xs font-extrabold text-[var(--color-text-muted)]">Top Issue Share</div>
            <div className="text-2xl font-extrabold text-[var(--color-night-ink)] mt-1">
              {detail?.worstProblemSharePercent ?? 0}%
            </div>
          </div>
          <div className="gt-card bg-[var(--color-card)] p-4">
            <div className="text-xs font-extrabold text-[var(--color-text-muted)]">Fixed This Month</div>
            <div className="text-3xl font-extrabold text-[var(--color-senior-green)] mt-1">
              {detail?.fixedThisMonthCount ?? 0}
            </div>
          </div>
        </section>

        {/* Hourly Bar Chart + Problem Share & Quotes */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 mt-6">
          <div className="lg:col-span-6 gt-card bg-[var(--color-card)] p-5">
            <h2 className="text-lg font-extrabold text-[var(--color-night-ink)] mb-4">
              Reports by hour (6 AM – 11 PM)
            </h2>
            <div className="flex items-end justify-between gap-2 h-[180px] pt-4">
              {(detail?.hourlyBreakdown ?? []).map((slot) => {
                const hPct = Math.max(12, Math.round((slot.count / maxHour) * 100));
                return (
                  <div key={slot.hourLabel} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                    <span className="text-[11px] font-extrabold text-[var(--color-night-ink)]">
                      {slot.count}
                    </span>
                    <div
                      className="w-full max-w-[36px] rounded-t-xl bg-[var(--color-metro-pink)] border-2 border-[var(--color-night-ink)]"
                      style={{ height: `${hPct}%` }}
                    />
                    <span className="text-[10px] font-bold text-[var(--color-text-muted)] whitespace-nowrap">
                      {slot.hourLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-6 gt-card bg-[var(--color-card)] p-5 flex flex-col gap-4">
            <div>
              <h2 className="text-lg font-extrabold text-[var(--color-night-ink)] mb-2">
                What riders said
              </h2>
              <div className="flex flex-col gap-2">
                {(detail?.problemShares ?? []).map((ps) => (
                  <div key={ps.problemType}>
                    <div className="flex justify-between text-xs font-extrabold text-[var(--color-night-ink)] mb-1">
                      <span>{ps.label}</span>
                      <span>{ps.percent}%</span>
                    </div>
                    <div className="h-2.5 rounded-full bg-[var(--color-chai-cream)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--color-auto-orange)]"
                        style={{ width: `${ps.percent}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-2 border-t border-[var(--color-border)]">
              {(detail?.riderQuotes ?? []).map((q, i) => (
                <div key={i} className="rounded-xl bg-[var(--color-chai-cream)] p-2.5 text-xs">
                  <div className="font-bold text-[var(--color-night-ink)]">{q.quote}</div>
                  <div className="text-[10px] font-semibold text-[var(--color-text-muted)] mt-0.5">
                    Anonymous rider · {q.timeAgo}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Live Right Now + Audit Timeline */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 mt-6">
          <div className="lg:col-span-6 gt-card bg-[var(--color-night-ink)] text-[var(--color-text-white)] p-5">
            <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[var(--color-gold-badge)] mb-3">
              <Clock className="w-4 h-4" />
              <span>Live right now (30-min alerts)</span>
            </div>
            {(detail?.liveAlerts ?? []).length === 0 ? (
              <p className="text-xs font-semibold text-[var(--color-surface-warm)] opacity-90">
                No active 30-min alerts at this exit right now.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {detail?.liveAlerts.map((al) => (
                  <div key={al.id} className="rounded-xl bg-[var(--color-night-elevated)] p-3 text-xs">
                    <div className="font-extrabold text-[var(--color-gold-badge)]">
                      {al.confirmations} riders verified
                    </div>
                    <div className="mt-0.5">{al.summary}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-6 gt-card bg-[var(--color-card)] p-5">
            <h2 className="text-base font-extrabold text-[var(--color-night-ink)] mb-3">
              What happened so far
            </h2>
            <div className="flex flex-col gap-2.5">
              {(detail?.auditTimeline ?? []).map((ev, idx) => (
                <div key={idx} className="flex items-start gap-3 text-xs border-b border-[var(--color-border)] pb-2 last:border-0">
                  <span className="font-extrabold text-[var(--color-metro-pink)] whitespace-nowrap">
                    {ev.timestamp}
                  </span>
                  <div>
                    <div className="font-bold text-[var(--color-night-ink)]">{ev.event}</div>
                    <div className="text-[11px] font-semibold text-[var(--color-text-muted)]">
                      {ev.actor}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
