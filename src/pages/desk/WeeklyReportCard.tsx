import React, { useEffect, useState } from 'react';
import {
  Printer,
  MessageSquareReply,
  Sparkles,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { DesktopSidebar } from '../../components/DesktopSidebar';
import { buildOfficialHeaders } from '../../lib/tokens';
import { safeFetchJson } from '../../lib/api';

interface WeeklyDeskSummaryPayload {
  weekLabel: string;
  totalReports: number;
  deltaPercentVsLastWeek: number;
  ridersWarned: number;
  topProblemType: string;
  topProblemSharePercent: number;
  fixedPlacesCount: number;
  topExitHotspots: Array<{
    stationId: string;
    station: string;
    exit: string;
    issue: string;
    peakWindow: string;
    count: number;
    agency: string;
  }>;
  heatmap: Array<{
    day: string;
    slots: Array<{ hourLabel: string; intensity: number; count: number }>;
  }>;
}

interface CivicBriefPayload {
  headline: string;
  executive_summary: string;
  top_bottlenecks: Array<{ title: string; root_cause: string; affected_stations: string }>;
  agency_actions: Array<{ agency: string; priority: string; action: string }>;
}

const AGENCIES = [
  'All agencies',
  'Pune IT City Metro Line 3',
  'PMPML Feeder Buses',
  'PMC / PMRDA',
];

export const WeeklyReportCard: React.FC = () => {
  const {
    lang,
    routePath,
    navigate,
    user,
    demoOfficialSignedIn,
    setDemoOfficialSignedIn,
    officialReplies,
    liveReports,
    showToast,
  } = useApp();

  const [agencyFilter, setAgencyFilter] = useState('All agencies');
  const [summary, setSummary] = useState<WeeklyDeskSummaryPayload | null>(null);
  const [brief, setBrief] = useState<CivicBriefPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [briefLoading, setBriefLoading] = useState(false);

  useEffect(() => {
    if (!demoOfficialSignedIn && !user) {
      setDemoOfficialSignedIn(true);
    }
  }, [demoOfficialSignedIn, user, setDemoOfficialSignedIn]);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const headers = await buildOfficialHeaders(user, true);
        const res = await safeFetchJson<{ summary?: WeeklyDeskSummaryPayload }>(
          '/api/desk/report-card',
          { headers }
        );
        if (active && res.ok && res.data.summary) {
          setSummary(res.data.summary);
        }
      } catch {
        // handled via empty/retry
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [user, liveReports.length]);

  const handleGenerateBrief = async () => {
    setBriefLoading(true);
    try {
      const res = await safeFetchJson<{ brief?: CivicBriefPayload }>('/api/civic-brief', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activeReports: liveReports, lang }),
      });
      if (res.ok && res.data.brief) {
        setBrief(res.data.brief);
      }
    } catch {
      showToast('Could not generate Gemini brief right now.');
    } finally {
      setBriefLoading(false);
    }
  };

  const hotspots = (summary?.topExitHotspots ?? []).filter((h) => {
    if (routePath === '/desk/feeders') {
      return h.issue === 'BUS_LATE' || h.agency.includes('PMPML');
    }
    if (routePath === '/desk/lifts') {
      return h.issue === 'LIFT_BROKEN' || h.agency.includes('Metro');
    }
    if (agencyFilter !== 'All agencies') {
      return h.agency === agencyFilter;
    }
    return true;
  });

  const maxCount = Math.max(1, ...hotspots.map((h) => h.count));

  const intensityBg = (level: number) => {
    if (level >= 4) return 'bg-[var(--color-metro-pink)] text-[var(--color-text-white)]';
    if (level === 3) return 'bg-[var(--color-pink-border)] text-[var(--color-night-ink)]';
    if (level === 2) return 'bg-[var(--color-metro-pink-pill)] text-[var(--color-night-ink)]';
    return 'bg-[var(--color-metro-pink-soft)] text-[var(--color-text-muted)]';
  };

  const exitSlugFor = (stationId: string, exitLabel: string) => {
    const numMatch = exitLabel.match(/exit\s*(\d+)/i);
    if (numMatch) return `${stationId}-exit-${numMatch[1]}`;
    const gateMatch = exitLabel.match(/gate\s*([a-z])/i);
    if (gateMatch) return `${stationId}-gate-${gateMatch[1].toLowerCase()}`;
    return `${stationId}-exit-1`;
  };

  return (
    <div className="min-h-screen flex bg-[var(--color-chai-cream)]">
      <DesktopSidebar portal="desk" />

      <main className="flex-1 p-6 lg:p-8 max-w-[1220px]">
        {/* Header Bar */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b-2 border-[var(--color-border)]">
          <div>
            <div className="text-xs font-extrabold uppercase tracking-wider text-[var(--color-metro-pink)]">
              {routePath === '/desk/feeders'
                ? 'Feeder Buses Overview'
                : routePath === '/desk/lifts'
                  ? 'Lifts & Senior Accessibility'
                  : 'Weekly City Report Card'}
            </div>
            <h1 className="text-3xl font-extrabold text-[var(--color-night-ink)] mt-0.5">
              Pune Metro Line 3 · {summary?.weekLabel || '24 – 30 Nov 2026'}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap print:hidden">
            <select
              value={agencyFilter}
              onChange={(e) => setAgencyFilter(e.target.value)}
              aria-label="Filter by civic agency"
              className="min-h-[44px] px-3.5 rounded-full bg-[var(--color-card)] border-2 border-[var(--color-night-ink)] text-xs font-extrabold text-[var(--color-night-ink)]"
            >
              {AGENCIES.map((ag) => (
                <option key={ag} value={ag}>
                  {ag}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[44px] px-4 rounded-full bg-[var(--color-card)] border-2 border-[var(--color-night-ink)] text-xs font-extrabold inline-flex items-center gap-1.5"
            >
              <Printer className="w-4 h-4" />
              <span>Print / PDF</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/desk/replies')}
              className="min-h-[44px] px-4 rounded-full bg-[var(--color-metro-pink)] text-[var(--color-text-white)] border-2 border-[var(--color-night-ink)] text-xs font-extrabold inline-flex items-center gap-1.5 shadow-[0_3px_0_var(--color-night-ink)]"
            >
              <MessageSquareReply className="w-4 h-4" />
              <span>Reply to riders</span>
            </button>
          </div>
        </header>

        {/* 4 KPI Cards */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
          <div className="gt-card bg-[var(--color-card)] p-4">
            <div className="text-xs font-extrabold text-[var(--color-text-muted)]">Total Reports</div>
            <div className="text-3xl font-extrabold text-[var(--color-night-ink)] mt-1">
              {loading ? '…' : summary?.totalReports ?? liveReports.length}
            </div>
            <div className="text-xs font-extrabold text-[var(--color-metro-pink)] mt-1">
              {summary?.deltaPercentVsLastWeek !== undefined
                ? `${summary.deltaPercentVsLastWeek >= 0 ? '+' : ''}${summary.deltaPercentVsLastWeek}% vs last week`
                : 'Live weekly tally'}
            </div>
          </div>

          <div className="gt-card bg-[var(--color-card)] p-4">
            <div className="text-xs font-extrabold text-[var(--color-text-muted)]">Riders Warned</div>
            <div className="text-3xl font-extrabold text-[var(--color-night-ink)] mt-1">
              {loading ? '…' : (summary?.ridersWarned ?? 0).toLocaleString()}
            </div>
            <div className="text-xs font-bold text-[var(--color-metro-blue)] mt-1">
              Live 30-min exit alerts
            </div>
          </div>

          <div className="gt-card bg-[var(--color-card)] p-4">
            <div className="text-xs font-extrabold text-[var(--color-text-muted)]">Top Problem</div>
            <div className="text-2xl font-extrabold text-[var(--color-night-ink)] mt-1">
              {summary?.topProblemType
                ? `${summary.topProblemType} · ${summary.topProblemSharePercent ?? 0}%`
                : '—'}
            </div>
            <div className="text-xs font-bold text-[var(--color-gold-ink)] mt-1">
              From live commuter tips
            </div>
          </div>

          <div className="gt-card bg-[var(--color-card)] p-4">
            <div className="text-xs font-extrabold text-[var(--color-text-muted)]">Fixed This Month</div>
            <div className="text-3xl font-extrabold text-[var(--color-senior-green)] mt-1">
              {summary?.fixedPlacesCount ?? 0}
            </div>
            <div className="text-xs font-bold text-[var(--color-senior-green)] mt-1">
              Closed loop verified
            </div>
          </div>
        </section>

        {/* Main 2-Column Analytics Grid */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 mt-6">
          {/* Left: Top Problem Exits Bar Chart */}
          <div className="lg:col-span-7 gt-card bg-[var(--color-card)] p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-extrabold text-[var(--color-night-ink)]">
                Top Problem Exits (Click to inspect)
              </h2>
              <span className="text-xs font-bold text-[var(--color-text-muted)]">
                Zero PII · counts only
              </span>
            </div>

            <div className="flex flex-col gap-3">
              {hotspots.map((spot) => {
                const pct = Math.max(18, Math.round((spot.count / maxCount) * 100));
                const slug = exitSlugFor(spot.stationId, spot.exit);
                return (
                  <button
                    key={`${spot.stationId}-${spot.exit}-${spot.issue}`}
                    type="button"
                    onClick={() => navigate(`/desk/exits/${slug}`)}
                    className="w-full text-left p-3 rounded-2xl bg-[var(--color-chai-cream)] hover:bg-[var(--color-metro-pink-soft)] border border-[var(--color-border)] transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs font-extrabold text-[var(--color-night-ink)] mb-1.5">
                      <span>
                        {spot.station} · {spot.exit} ({spot.issue.replace('_', ' ')})
                      </span>
                      <span className="inline-flex items-center gap-1 text-[var(--color-metro-pink)]">
                        {spot.count} reports
                        <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                    <div className="h-3 rounded-full bg-[var(--color-card)] border border-[var(--color-border)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--color-metro-pink)]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: 5x6 Heatmap */}
          <div className="lg:col-span-5 gt-card bg-[var(--color-card)] p-5">
            <h2 className="text-lg font-extrabold text-[var(--color-night-ink)] mb-1">
              When problems happen
            </h2>
            <p className="text-xs font-semibold text-[var(--color-text-muted)] mb-4">
              Mon – Fri peak windows (7 AM – 7 PM)
            </p>

            <div className="flex flex-col gap-2">
              {(summary?.heatmap ?? []).map((row) => (
                <div key={row.day} className="grid grid-cols-7 items-center gap-1.5">
                  <span className="text-xs font-extrabold text-[var(--color-night-ink)]">
                    {row.day}
                  </span>
                  {row.slots.map((slot) => (
                    <div
                      key={`${row.day}-${slot.hourLabel}`}
                      title={`${row.day} ${slot.hourLabel}: ${slot.count} reports`}
                      className={`h-9 rounded-lg flex flex-col items-center justify-center text-[10px] font-extrabold border border-[var(--color-night-ink)]/20 ${intensityBg(
                        slot.intensity
                      )}`}
                    >
                      <span>{slot.hourLabel}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>

            <div className="mt-4 flex items-center gap-2 text-[11px] font-bold text-[var(--color-text-muted)]">
              <span>Few</span>
              <span className="w-5 h-3 rounded bg-[var(--color-metro-pink-soft)] border border-[var(--color-border)]" />
              <span className="w-5 h-3 rounded bg-[var(--color-metro-pink-pill)] border border-[var(--color-border)]" />
              <span className="w-5 h-3 rounded bg-[var(--color-pink-border)] border border-[var(--color-border)]" />
              <span className="w-5 h-3 rounded bg-[var(--color-metro-pink)] border border-[var(--color-night-ink)]" />
              <span>Many reports</span>
            </div>
          </div>
        </section>

        {/* Bottom Row: Night Ink Gemini Suggests + Reply Feed */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 mt-6">
          {/* Night Ink GEMINI SUGGESTS */}
          <div className="lg:col-span-7 gt-card bg-[var(--color-night-ink)] text-[var(--color-text-white)] p-5">
            <div className="flex items-center justify-between gap-3 mb-3">
              <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[var(--color-gold-badge)]">
                <Sparkles className="w-4 h-4" />
                <span>GEMINI SUGGESTS · AI ACTION BRIEF</span>
              </div>
              <button
                type="button"
                onClick={() => void handleGenerateBrief()}
                disabled={briefLoading}
                className="min-h-[38px] px-3.5 rounded-full bg-[var(--color-metro-pink)] text-[var(--color-text-white)] text-xs font-extrabold"
              >
                {briefLoading ? 'Synthesizing…' : 'Generate AI Action Brief'}
              </button>
            </div>

            {brief ? (
              <div className="flex flex-col gap-3">
                <div className="text-base font-extrabold text-[var(--color-text-white)]">
                  {brief.headline}
                </div>
                <p className="text-xs font-medium text-[var(--color-surface-warm)] opacity-90">
                  {brief.executive_summary}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {brief.agency_actions.slice(0, 4).map((act, i) => (
                    <div
                      key={`${act.agency}-${i}`}
                      className="rounded-xl bg-[var(--color-night-elevated)] p-2.5 text-xs"
                    >
                      <div className="font-extrabold text-[var(--color-gold-badge)]">
                        {act.agency} · {act.priority}
                      </div>
                      <div className="mt-0.5 text-[var(--color-surface-warm)]">{act.action}</div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-[var(--color-night-elevated)] p-4 text-xs font-semibold text-[var(--color-surface-warm)]">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-[var(--color-gold-badge)] shrink-0 mt-0.5" />
                  <span>
                    Reports peak Tue and Thu, 8–9 AM at Hinjawadi Ph I, Exit 2. Click &ldquo;Generate AI Action Brief&rdquo; to synthesize agency-ready actions using Gemini 4 Hydrogen.
                  </span>
                </div>
              </div>
            )}

            <div className="mt-4 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => navigate('/desk/replies')}
                className="min-h-[38px] px-4 rounded-full bg-[var(--color-metro-pink)] text-[var(--color-text-white)] text-xs font-extrabold"
              >
                Send to PMC / PMRDA
              </button>
              <button
                type="button"
                onClick={async () => {
                  const text = brief
                    ? `${brief.headline}\n${brief.executive_summary}`
                    : 'GharTak Weekly Action Brief: Add 8–10 AM shared-auto stand or feeder shuttle at Hinjawadi Phase I, Exit 2.';
                  try {
                    await navigator.clipboard?.writeText(text);
                  } catch {
                    // ignore
                  }
                  showToast('Action brief copied to share with IT park shuttle teams!');
                }}
                className="min-h-[38px] px-4 rounded-full bg-[var(--color-night-elevated)] text-[var(--color-text-white)] border border-[var(--color-text-white)]/30 text-xs font-extrabold"
              >
                Share with companies
              </button>
            </div>
          </div>

          {/* Official Replies Feed */}
          <div className="lg:col-span-5 gt-card bg-[var(--color-card)] p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-extrabold text-[var(--color-night-ink)]">
                Recent Replies Sent to Riders
              </h2>
              <button
                type="button"
                onClick={() => navigate('/desk/replies')}
                className="text-xs font-extrabold text-[var(--color-metro-pink)] hover:underline"
              >
                New reply →
              </button>
            </div>

            <div className="flex flex-col gap-2.5">
              {officialReplies.slice(0, 3).map((rep) => (
                <div
                  key={rep.id}
                  className="rounded-xl bg-[var(--color-chai-cream)] p-3 border border-[var(--color-border)]"
                >
                  <div className="flex items-center justify-between text-xs font-extrabold">
                    <span className="text-[var(--color-night-ink)]">
                      {rep.stationName} · {rep.exit}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[var(--color-senior-green)]">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {rep.status}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-[var(--color-night-ink)] mt-1">
                    {rep.messageEn}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
