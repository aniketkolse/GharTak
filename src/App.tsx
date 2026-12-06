import React, { useEffect } from 'react';
import {
  CheckCircle2,
  Smartphone,
  LayoutDashboard,
  ShieldCheck,
  Bell,
  X,
  AlertTriangle,
} from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { BottomNav } from './components/BottomNav';
import { MetroAiOverlay } from './components/MetroAiOverlay';
import { OnboardingLanguage } from './pages/OnboardingLanguage';
import { Home } from './pages/Home';
import { LiveMap } from './pages/LiveMap';
import { MyTrips } from './pages/MyTrips';
import { Helpers } from './pages/Helpers';
import { PlanVoice } from './pages/PlanVoice';
import { TripPlanResult } from './pages/TripPlanResult';
import { GuideCamera } from './pages/GuideCamera';
import { ReportProblem } from './pages/ReportProblem';
import { ReportThanks } from './pages/ReportThanks';
import { ComplaintReady } from './pages/ComplaintReady';
import { DeskLogin } from './pages/desk/DeskLogin';
import { WeeklyReportCard } from './pages/desk/WeeklyReportCard';
import { ExitDetail } from './pages/desk/ExitDetail';
import { ReplyToRiders } from './pages/desk/ReplyToRiders';
import { TeamConsole } from './pages/team/TeamConsole';
import { PrivacySecurity } from './pages/PrivacySecurity';
import { About } from './pages/About';
import { Settings } from './pages/Settings';
import { NotFound404 } from './pages/NotFound404';
import { readTokenColor } from './lib/tokens';

function getThemeColorToken(routePath: string): string {
  if (routePath === '/onboarding/language') return '--pink';
  if (routePath === '/plan') return '--blue';
  if (routePath === '/report') return '--orange';
  if (routePath === '/report/thanks') return '--green';
  if (routePath === '/guide') return '--slate';
  if (routePath === '/trip/arrived') return '--pink-soft';
  if (routePath === '/helpers') return '--yellow';
  return '--cream';
}

function GharTakRouterShell() {
  const {
    t,
    lang,
    routePath,
    activeView,
    navigate,
    globalToast,
    unreadReplyAlert,
    dismissReplyAlert,
    setSelectedStationId,
    setTargetStationId,
    mapsQuotaExceeded,
  } = useApp();

  const isDesktopPortal = routePath.startsWith('/desk') || routePath.startsWith('/team');

  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) return;
    const color = readTokenColor(getThemeColorToken(routePath));
    if (color) {
      meta.setAttribute('content', color);
    }
  }, [routePath]);

  const renderDesktopPortal = () => {
    if (routePath === '/desk/login') return <DeskLogin />;
    if (routePath === '/desk/replies') return <ReplyToRiders />;
    if (routePath.startsWith('/desk/exits/')) return <ExitDetail />;
    if (
      routePath === '/desk' ||
      routePath === '/desk/feeders' ||
      routePath === '/desk/lifts'
    ) {
      return <WeeklyReportCard />;
    }
    if (routePath.startsWith('/team')) return <TeamConsole />;
    return <WeeklyReportCard />;
  };

  const renderMobileScreen = () => {
    if (routePath === '/onboarding/language') return <OnboardingLanguage />;
    if (routePath === '/map') return <LiveMap />;
    if (routePath === '/trips') return <MyTrips />;
    if (routePath === '/helpers') return <Helpers />;
    if (routePath === '/plan') return <PlanVoice />;
    if (routePath === '/plan/result') return <TripPlanResult />;
    if (routePath === '/trip/arrived') return <LiveMap />;
    if (routePath === '/guide') return <GuideCamera />;
    if (routePath === '/report') return <ReportProblem />;
    if (routePath === '/report/thanks') return <ReportThanks />;
    if (routePath === '/complaint') return <ComplaintReady />;
    if (routePath === '/privacy') return <PrivacySecurity />;
    if (routePath === '/about') return <About />;
    if (routePath === '/settings') return <Settings />;
    if (activeView === 'not-found') return <NotFound404 />;
    return <Home />;
  };

  const localizedAlertMsg = unreadReplyAlert
    ? lang === 'mr'
      ? unreadReplyAlert.messageMr || unreadReplyAlert.messageEn
      : lang === 'hi'
        ? unreadReplyAlert.messageHi || unreadReplyAlert.messageEn
        : unreadReplyAlert.messageEn
    : '';

  return (
    <div className="h-[100dvh] w-full overflow-hidden bg-[var(--track)] text-[var(--ink)]">
      {/* Clean Desktop Mode Switcher */}
      {!isDesktopPortal && (
        <div className="hidden md:flex fixed top-3 right-4 z-50 items-center gap-1 bg-[var(--white)]/95 backdrop-blur-md p-1 rounded-[16px] border border-[var(--line)] shadow-[var(--shadow-hard)]">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="min-h-[36px] px-3 rounded-[12px] bg-[var(--pink)] text-[var(--white)] text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>Rider App</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/desk/login')}
            className="min-h-[36px] px-3 rounded-[12px] bg-transparent hover:bg-[var(--track)] text-[var(--ink)] text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
          >
            <LayoutDashboard className="w-3.5 h-3.5" />
            <span>City Desk</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/team')}
            className="min-h-[36px] px-3 rounded-[12px] bg-transparent hover:bg-[var(--track)] text-[var(--ink)] text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Team Console</span>
          </button>
        </div>
      )}

      {/* Polite Global Toast */}
      <div
        aria-live="polite"
        className="fixed top-3 left-1/2 -translate-x-1/2 z-[60] pointer-events-none w-full max-w-[390px] px-3 flex justify-center"
      >
        {globalToast && (
          <div className="pointer-events-auto gt-card-compact bg-[var(--white)] text-[var(--ink)] border border-[var(--pink)]/35 shadow-[var(--shadow-md)] px-3.5 py-2 flex items-center gap-2 text-xs font-bold">
            <CheckCircle2 className="w-4 h-4 text-[var(--pink)] shrink-0" />
            <span>{globalToast}</span>
          </div>
        )}
      </div>

      {isDesktopPortal ? (
        <div className="h-[100dvh] w-full overflow-y-auto overflow-x-hidden">
          {mapsQuotaExceeded && (
            <div
              role="status"
              className="sticky top-0 z-50 bg-[var(--yellow-soft)] text-[var(--ink)] border-b border-[var(--orange)] px-4 py-2 text-xs font-bold flex items-center justify-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-[var(--orange)] shrink-0" />
              <span>
                Google Maps Platform quota reached. If you are the app owner, visit{' '}
                <a
                  href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline font-extrabold text-[var(--blue)]"
                >
                  maps developer site
                </a>
                .
              </span>
            </div>
          )}
          {renderDesktopPortal()}
        </div>
      ) : (
        <div className="h-[100dvh] w-full md:py-3 md:flex md:items-center md:justify-center">
          <div
            id="app"
            className="gt-safe-shell w-full md:max-w-[430px] h-full md:h-[min(896px,calc(100dvh-1.5rem))] md:rounded-[34px] md:border md:border-[var(--line)] md:shadow-[0_20px_54px_rgba(22,22,34,0.12)] bg-[var(--cream)] flex flex-col overflow-hidden relative mx-auto"
          >
            {mapsQuotaExceeded && (
              <div
                role="status"
                className="sticky top-0 z-50 bg-[var(--yellow-soft)] text-[var(--ink)] border-b border-[var(--orange)] px-3 py-1.5 text-[11px] font-bold flex items-center gap-1.5 shrink-0"
              >
                <AlertTriangle className="w-3.5 h-3.5 text-[var(--orange)] shrink-0" />
                <span className="leading-tight">
                  Google Maps Platform quota reached. If you are the app owner, visit{' '}
                  <a
                    href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline font-extrabold text-[var(--blue)]"
                  >
                    maps developer site
                  </a>
                  .
                </span>
              </div>
            )}
            <OfflineIndicator />
            {unreadReplyAlert && (
              <div
                role="status"
                aria-live="polite"
                className="bg-[var(--pink)] text-[var(--white)] border-b border-[var(--pink-deep)] px-3 py-1.5 flex items-center justify-between gap-2 shrink-0"
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectedStationId(unreadReplyAlert.stationId);
                    setTargetStationId(unreadReplyAlert.stationId);
                    dismissReplyAlert();
                    navigate('/helpers');
                  }}
                  className="flex items-center gap-2 min-w-0 flex-1 text-left"
                >
                  <Bell className="w-4 h-4 text-[var(--white)] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--white)]/85 leading-none">
                      {t.yourReportHeardTitle} · {unreadReplyAlert.stationName}
                    </div>
                    <div className="text-[11px] font-bold truncate mt-0.5">{localizedAlertMsg}</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={dismissReplyAlert}
                  aria-label="Dismiss official reply alert"
                  className="w-6 h-6 rounded-full bg-[var(--white)]/20 flex items-center justify-center shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <main className="app-view flex-1 min-h-0 flex flex-col overflow-hidden">
              {renderMobileScreen()}
            </main>
            <MetroAiOverlay />
            <BottomNav />
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <GharTakRouterShell />
      </AppProvider>
    </ErrorBoundary>
  );
}
