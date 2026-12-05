import React, { useMemo, useState } from 'react';
import {
  Trophy,
  Award,
  CheckCircle2,
  Megaphone,
  ArrowUpDown,
  ShieldCheck,
  X,
  Bell,
} from 'lucide-react';
import { useApp } from '../context/AppContext';

export const Helpers: React.FC = () => {
  const {
    lang,
    t,
    helperPoints,
    helperActionsCount,
    liveReports,
    officialReplies,
    pushEnabled,
    enablePushNotifications,
    setSelectedStationId,
    navigate,
  } = useApp();
  const [repliesModalOpen, setRepliesModalOpen] = useState(false);

  const level = Math.max(1, Math.floor(helperPoints / 100) + 1);
  const nextMilestone = level * 100;
  const levelProgress = Math.min(100, Math.round(((helperPoints % 100) / 100) * 100));

  const badges = [
    {
      id: 'b1',
      title: 'First report',
      icon: Megaphone,
      tone: 'bg-[var(--orange-soft)] text-[var(--orange-ink)]',
      earned: helperActionsCount >= 1,
    },
    {
      id: 'b2',
      title: '3+ tips',
      icon: CheckCircle2,
      tone: 'bg-[var(--blue-soft)] text-[var(--blue)]',
      earned: helperActionsCount >= 3,
    },
    {
      id: 'b3',
      title: '5+ verified',
      icon: ArrowUpDown,
      tone: 'bg-[var(--green-soft)] text-[var(--green)]',
      earned: helperActionsCount >= 5,
    },
    {
      id: 'b4',
      title: 'Line Hero',
      icon: ShieldCheck,
      tone: 'bg-[var(--pink-soft)] text-[var(--pink)]',
      earned: helperActionsCount >= 10,
    },
  ];

  // Real station activity aggregated purely from live Firestore reports & official replies
  const topStations = useMemo(() => {
    const counts = new Map<string, { id: string; name: string; tips: number }>();
    for (const r of liveReports) {
      const key = r.stationId || r.stationName;
      const prev = counts.get(key);
      if (prev) {
        prev.tips += Math.max(1, r.confirmations || 1);
      } else {
        counts.set(key, {
          id: r.stationId,
          name: r.stationName,
          tips: Math.max(1, r.confirmations || 1),
        });
      }
    }
    for (const rep of officialReplies) {
      const key = rep.stationId || rep.stationName;
      const prev = counts.get(key);
      if (prev) {
        prev.tips += 1;
      } else {
        counts.set(key, {
          id: rep.stationId,
          name: rep.stationName,
          tips: 1,
        });
      }
    }
    return Array.from(counts.values())
      .sort((a, b) => b.tips - a.tips)
      .slice(0, 3);
  }, [liveReports, officialReplies]);

  const getLocalizedMessage = (rep: (typeof officialReplies)[number]) => {
    if (lang === 'mr') return rep.messageMr || rep.messageEn;
    if (lang === 'hi') return rep.messageHi || rep.messageEn;
    return rep.messageEn;
  };

  const latestReply = officialReplies[0];

  return (
    <div className="h-full min-h-0 gt-page flex flex-col">
      {/* Calm Elevated Header */}
      <header className="shrink-0 bg-[var(--white)] border-b border-[var(--line)] px-4 py-3 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-[20px] font-extrabold text-[var(--ink)] leading-tight truncate">
            Pune Metro Helpers
          </h1>
          <div className="text-xs font-semibold text-[var(--muted)] leading-tight truncate">
            Anonymous community updates · live counts
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void enablePushNotifications()}
            aria-label={pushEnabled ? t.pushAlertsOn : t.pushAlertsBtn}
            title={pushEnabled ? t.pushAlertsOn : t.pushAlertsBtn}
            className={`min-h-[42px] px-3 rounded-[14px] border text-xs font-extrabold inline-flex items-center gap-1.5 shadow-[var(--shadow-hard-small)] active:scale-95 ${
              pushEnabled
                ? 'bg-[var(--green)] text-[var(--white)] border-[var(--green)]'
                : 'bg-[var(--cream)] text-[var(--ink)] border-[var(--line)]'
            }`}
          >
            <Bell className="w-4 h-4" />
            <span className="truncate max-w-[96px]">
              {pushEnabled ? t.pushAlertsOn : t.pushAlertsBtn}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setRepliesModalOpen(true)}
            aria-label="View official replies"
            className="gt-icon-btn"
          >
            <Trophy className="w-5 h-5 text-[var(--orange)]" />
          </button>
        </div>
      </header>

      {/* Scrollable Body */}
      <div className="gt-scroll-body gt-no-scrollbar px-4 py-3 flex flex-col gap-3.5">
        {/* Level & Points Card */}
        <section className="gt-card-dark p-4 shrink-0">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-[14px] bg-[var(--pink)] text-[var(--white)] flex items-center justify-center shrink-0">
                <Award className="w-5 h-5" />
              </div>
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-[var(--white)]/80 gt-num">
                  Level {level} · {helperActionsCount} Reports
                </div>
                <h2 className="text-[18px] font-extrabold leading-tight">{t.exitHeroLabel}</h2>
              </div>
            </div>
            <div className="text-right">
              <div className="text-[28px] font-extrabold text-[var(--yellow)] gt-num leading-none">
                {helperPoints}
              </div>
              <div className="text-[11px] font-bold text-[var(--white)]/85 mt-0.5">{t.pointsUnit}</div>
            </div>
          </div>

          <div className="mt-3 h-2.5 rounded-full bg-[var(--white)]/15 overflow-hidden">
            <div
              className="h-full bg-[var(--pink)] rounded-full transition-all"
              style={{ width: `${levelProgress}%` }}
            />
          </div>
          <div className="text-xs font-semibold text-[var(--white)]/85 mt-1.5 gt-num">
            {Math.max(0, nextMilestone - helperPoints)} points to Level {level + 1}
          </div>
        </section>

        {/* Real Progress Badges */}
        <section className="grid grid-cols-4 gap-2 shrink-0">
          {badges.map((b) => {
            const Icon = b.icon;
            return (
              <div
                key={b.id}
                className={`p-2.5 min-h-[76px] rounded-[16px] flex flex-col items-center justify-center text-center gap-1.5 ${
                  b.earned
                    ? 'bg-[var(--white)] border border-[var(--line)] shadow-[var(--shadow-hard-small)]'
                    : 'bg-[var(--track)] border border-[var(--line)] opacity-65'
                }`}
              >
                <span className={`w-8 h-8 rounded-full flex items-center justify-center ${b.tone}`}>
                  <Icon className="w-4 h-4" />
                </span>
                <span className="text-[11px] font-extrabold text-[var(--ink)] leading-tight">
                  {b.title}
                </span>
              </div>
            );
          })}
        </section>

        {/* Live Station Activity */}
        <section className="shrink-0">
          <div className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-[var(--muted)] mb-1.5">
            Active Stations (Live Reports)
          </div>
          <div className="gt-card overflow-hidden divide-y divide-[var(--line)]">
            {topStations.length === 0 ? (
              <div className="px-4 py-4 text-xs font-semibold text-[var(--muted)] text-center">
                No active station reports right now — tap Report to help riders.
              </div>
            ) : (
              topStations.map((st, idx) => (
                <button
                  key={st.id || st.name}
                  type="button"
                  onClick={() => {
                    if (st.id) setSelectedStationId(st.id);
                    navigate('/map');
                  }}
                  className={`w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between text-xs text-left ${
                    idx === 0 ? 'bg-[var(--pink-soft)]/45' : 'bg-[var(--white)]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-extrabold text-[var(--pink)] gt-num">{idx + 1}</span>
                    <span className="font-extrabold text-[var(--ink)] truncate">{st.name}</span>
                  </div>
                  <span className="text-xs font-extrabold text-[var(--ink)] shrink-0 gt-num">
                    {st.tips} {st.tips === 1 ? 'report' : 'reports'}
                  </span>
                </button>
              ))
            )}
          </div>
        </section>

        {/* Official Replies Card */}
        <button
          type="button"
          onClick={() => setRepliesModalOpen(true)}
          aria-live="polite"
          className="gt-card-green p-3.5 flex items-center gap-3 text-left shrink-0 active:scale-[0.99]"
        >
          <span className="w-9 h-9 rounded-[12px] bg-[var(--green)] text-[var(--white)] flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-[var(--green)]">
              {t.yourReportHeardTitle}
            </div>
            <div className="text-xs font-extrabold text-[var(--ink)] leading-snug line-clamp-2 mt-0.5">
              {latestReply
                ? getLocalizedMessage(latestReply)
                : 'Official agency updates on rider reports appear here.'}
            </div>
          </div>
        </button>
      </div>

      {/* All Official Replies Modal */}
      {repliesModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Official Agency Replies"
          className="fixed inset-0 z-50 bg-[var(--ink)]/65 flex items-center justify-center p-4"
        >
          <div className="gt-card bg-[var(--white)] w-full max-w-[380px] p-5 flex flex-col gap-3 max-h-[78dvh]">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold text-[var(--green)] gt-num">
                {t.yourReportHeardTitle} ({officialReplies.length})
              </h2>
              <button
                type="button"
                onClick={() => setRepliesModalOpen(false)}
                aria-label="Close replies"
                className="gt-icon-btn"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto flex flex-col gap-2 pr-0.5">
              {officialReplies.length === 0 ? (
                <p className="text-xs font-semibold text-[var(--muted)] py-4 text-center">
                  No official agency replies logged yet.
                </p>
              ) : (
                officialReplies.map((rep) => (
                  <button
                    key={rep.id}
                    type="button"
                    onClick={() => {
                      setSelectedStationId(rep.stationId);
                      setRepliesModalOpen(false);
                      navigate('/map');
                    }}
                    className="w-full text-left rounded-[14px] bg-[var(--cream)] border border-[var(--line)] hover:border-[var(--pink)] p-3"
                  >
                    <div className="flex items-center justify-between text-xs font-extrabold">
                      <span>
                        {rep.stationName} · {rep.exit}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--green-soft)] text-[var(--green)]">
                        {rep.status}
                      </span>
                    </div>
                    <p className="text-xs font-bold mt-1 text-[var(--ink)]">{getLocalizedMessage(rep)}</p>
                    <div className="text-[11px] font-semibold text-[var(--muted)] mt-1">
                      {rep.agency}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
