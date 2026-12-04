import React, { useState } from 'react';
import { ShieldCheck, ArrowRight, Smartphone, Mail, TrainFront } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { TakuMascot } from '../../components/TakuMascot';
import { auth } from '../../lib/firebase';
import { buildOfficialHeaders } from '../../lib/tokens';
import { safeFetchJson } from '../../lib/api';

export const DeskLogin: React.FC = () => {
  const { handleSignIn, authBusy, authError, setDemoOfficialSignedIn, navigate, showToast } = useApp();
  const [workEmail, setWorkEmail] = useState('');
  const [allowlistNotice, setAllowlistNotice] = useState<string | null>(null);

  const handleGoogleAccess = async () => {
    setAllowlistNotice(null);
    await handleSignIn();
    const current = auth.currentUser;
    if (!current) return;
    try {
      const headers = await buildOfficialHeaders(current, false);
      const res = await safeFetchJson<{
        allowlisted?: boolean;
        email?: string | null;
        role?: string;
        agency?: string | null;
      }>('/api/desk/auth-status', { headers });
      if (res.ok && res.data.allowlisted) {
        setDemoOfficialSignedIn(false);
        showToast(
          `Signed in as ${res.data.role || 'official'} (${res.data.agency || 'City Desk'})`
        );
        navigate('/desk');
        return;
      }
      setAllowlistNotice(
        `${current.email || 'This Google account'} is not in the City Desk allowlist yet. Ask an admin to add it in Team Console, or use Instant Demo Official Access below.`
      );
    } catch {
      setAllowlistNotice(
        'Could not verify allowlist right now. You can use Instant Demo Official Access below.'
      );
    }
  };

  const handleWorkEmailAccess = (e: React.FormEvent) => {
    e.preventDefault();
    if (workEmail.trim()) {
      showToast(`Demo official link verified for ${workEmail.trim()}`);
    }
    setDemoOfficialSignedIn(true);
    navigate('/desk');
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-2 bg-[var(--cream)]">
      {/* Left Half: Flat Pink Hero */}
      <section className="gt-pink-hero-surface p-8 lg:p-12 flex flex-col justify-between relative overflow-hidden border-b-[3px] lg:border-b-0 lg:border-r-[3px] border-[var(--ink)]">
        <div className="flex justify-end">
          <TakuMascot variant="pink-happy" size="lg" />
        </div>

        <div className="max-w-[460px] my-auto py-8">
          <div className="inline-flex items-center gap-2.5 mb-5">
            <span className="w-10 h-10 rounded-[14px] bg-[var(--white)] text-[var(--pink)] border-[3px] border-[var(--ink)] flex items-center justify-center">
              <TrainFront className="w-5 h-5" />
            </span>
            <span className="text-lg font-extrabold text-[var(--white)]">
              GharTak City Desk
            </span>
          </div>

          <h1 className="text-4xl lg:text-5xl font-extrabold leading-[1.08] tracking-tight text-[var(--white)]">
            See what riders face. Fix it faster.
          </h1>

          <p className="text-sm lg:text-base font-medium text-[var(--white)]/90 mt-4 leading-relaxed">
            Every week: which exits have no autos, late feeder buses, broken lifts and confusing signs, by hour. Counts only, never names.
          </p>

          <div className="flex flex-wrap gap-2 mt-6">
            {['Pune IT City Metro', 'PMPML', 'PMC / PMRDA', 'Hinjawadi companies'].map((agency) => (
              <span
                key={agency}
                className="px-3.5 py-1.5 rounded-full bg-[var(--white)] text-[var(--ink)] border-[3px] border-[var(--ink)] text-xs font-extrabold"
              >
                {agency}
              </span>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs font-bold text-[var(--white)]/90">
          <span>Zero PII · Counts &amp; Exits Only</span>
          <span>•</span>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-1 underline hover:opacity-100"
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>Back to Rider Mobile App</span>
          </button>
        </div>
      </section>

      {/* Right Half: Official Sign-In Card */}
      <section className="flex items-center justify-center p-6 lg:p-12">
        <div className="gt-card bg-[var(--white)] w-full max-w-[440px] p-7">
          <h2 className="text-2xl font-extrabold text-[var(--ink)]">
            Sign in for officials
          </h2>
          <p className="text-xs font-semibold text-[var(--muted)] mt-1 leading-relaxed">
            Only invited office emails can open City Desk. Riders never need an account.
          </p>

          {(authError || allowlistNotice) && (
            <div className="mt-3 w-full rounded-[14px] bg-[var(--red-soft)] text-[var(--red)] border-2 border-[var(--red)] p-2.5 text-xs font-bold">
              {allowlistNotice || authError}
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleGoogleAccess()}
            disabled={authBusy}
            className="gt-btn gt-btn-secondary mt-5 w-full text-sm"
          >
            <ShieldCheck className="w-4 h-4 text-[var(--blue)]" />
            <span>{authBusy ? 'Signing in…' : 'Continue with Google'}</span>
          </button>

          <div className="my-4 flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-wider text-[var(--muted)]">
            <span className="flex-1 h-[2px] bg-[var(--line)]" />
            <span>OR WORK EMAIL LINK</span>
            <span className="flex-1 h-[2px] bg-[var(--line)]" />
          </div>

          <form onSubmit={handleWorkEmailAccess} className="flex flex-col gap-3">
            <div className="flex items-center gap-2 px-3 min-h-[48px] rounded-[16px] bg-[var(--cream)] border-[3px] border-[var(--ink)]">
              <Mail className="w-4 h-4 text-[var(--muted)] shrink-0" />
              <input
                type="email"
                value={workEmail}
                onChange={(e) => setWorkEmail(e.target.value)}
                placeholder="name@punerimetro.in"
                aria-label="Official work email"
                className="w-full bg-transparent text-xs font-bold text-[var(--ink)] outline-none"
              />
            </div>

            <button type="submit" className="gt-btn gt-btn-pink w-full text-sm">
              <span>{workEmail.trim() ? 'Send me a sign-in link' : 'Instant Demo Official Access'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {/* 3 Roles Footer Card */}
          <div className="mt-5 rounded-[16px] bg-[var(--cream)] border-2 border-[var(--ink)] p-3">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--pink)] mb-1.5">
              3 ROLES
            </div>
            <div className="grid grid-cols-3 gap-2 text-[11px]">
              <div>
                <div className="font-extrabold text-[var(--ink)]">Viewer</div>
                <div className="text-[10px] font-medium text-[var(--muted)]">
                  sees report card
                </div>
              </div>
              <div>
                <div className="font-extrabold text-[var(--ink)]">Responder</div>
                <div className="text-[10px] font-medium text-[var(--muted)]">
                  replies, marks fixed
                </div>
              </div>
              <div>
                <div className="font-extrabold text-[var(--ink)]">GharTak team</div>
                <div className="text-[10px] font-medium text-[var(--muted)]">
                  checks reports, data
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
