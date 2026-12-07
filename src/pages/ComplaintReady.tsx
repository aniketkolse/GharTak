import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Mail,
  Copy,
  Check,
  Sparkles,
  Mic,
  CheckCircle2,
  AtSign,
  MessageCircle,
  Info,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { safeFetchJson } from '../lib/api';

const AGENCIES = [
  'Pune Metro Line 3',
  'PMPML',
  'PMC / PMRDA',
];

export const ComplaintReady: React.FC = () => {
  const { lang, setLang, t, goBack, complaintTarget, nearestStation, showToast } = useApp();

  const station =
    complaintTarget?.station || nearestStation?.name[lang] || nearestStation?.name.en || 'Pune Metro Station';
  const stationId = complaintTarget?.stationId || nearestStation?.id || '';
  const exit = complaintTarget?.exit || nearestStation?.exits[0] || 'Exit 1';
  const problemType = complaintTarget?.problemType || 'NO_AUTOS';
  const count = complaintTarget?.count ?? 1;
  const timeWindow = complaintTarget?.timeWindow;

  const [selectedAgencies, setSelectedAgencies] = useState<string[]>(['Pune Metro Line 3', 'PMPML']);
  const [recipientEmail, setRecipientEmail] = useState('support@punerimetro.in');
  const [subject, setSubject] = useState(
    `${t.problemLabels[problemType] || problemType} at ${station} (${exit})`
  );
  const [emailBody, setEmailBody] = useState(
    `Dear Sir/Madam, commuters using ${exit} at ${station} experienced ${
      t.problemLabels[problemType] || problemType
    }. Please review passenger feedback at this station exit. Thank you.`
  );
  const [xDraft, setXDraft] = useState(
    `@MetroPuneri @PMPMLPune Reporting ${problemType} at ${station} (${exit}). Requesting commuter support.`
  );
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const fetchDraft = async (opts?: { rewriteInstruction?: string }) => {
    setBusy(true);
    try {
      const { ok, data } = await safeFetchJson<{
        complaint?: {
          recipient_email: string;
          subject: string;
          email_body: string;
          x_post_draft: string;
        };
      }>('/api/complaint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stationId: stationId || undefined,
          station,
          exit,
          problemType,
          count,
          summary: complaintTarget?.summary,
          agencies: selectedAgencies,
          rewriteInstruction: opts?.rewriteInstruction,
          lang,
        }),
      });
      if (ok && data.complaint) {
        setRecipientEmail(data.complaint.recipient_email);
        setSubject(data.complaint.subject);
        setEmailBody(data.complaint.email_body);
        setXDraft(data.complaint.x_post_draft);
      }
    } catch {
      showToast('Updated local draft template.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void fetchDraft();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  const toggleAgency = (ag: string) => {
    setSelectedAgencies((prev) =>
      prev.includes(ag)
        ? prev.length > 1
          ? prev.filter((a) => a !== ag)
          : prev
        : [...prev, ag]
    );
  };

  const handleVoiceRewrite = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      void fetchDraft({ rewriteInstruction: 'Make polite and clear for commuters' });
      return;
    }

    try {
      const rec = new SpeechRec() as {
        lang: string;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        start: () => void;
      };
      rec.lang = lang === 'mr' ? 'mr-IN' : lang === 'hi' ? 'hi-IN' : 'en-IN';
      rec.onresult = (ev) => {
        const spoken = ev.results?.[0]?.[0]?.transcript;
        if (spoken) void fetchDraft({ rewriteInstruction: spoken });
      };
      rec.start();
    } catch {
      void fetchDraft({ rewriteInstruction: 'Make clearer and concise' });
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(`${subject}\n\n${emailBody}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast('Ready to copy manually.');
    }
  };

  const mailtoHref = `mailto:${encodeURIComponent(recipientEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(emailBody)}`;
  const xIntentHref = `https://twitter.com/intent/tweet?text=${encodeURIComponent(xDraft)}`;
  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(`${subject}\n\n${emailBody}`)}`;

  return (
    <div className="h-full min-h-0 gt-page flex flex-col">
      {/* Crisp Elevated Header */}
      <header className="shrink-0 bg-[var(--white)] border-b border-[var(--line)] px-4 py-2.5 lg:px-8 lg:py-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => goBack('/report/thanks')}
          aria-label={t.backBtnLabel}
          className="gt-icon-btn"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[var(--pink)]" />
            <h1 className="text-[17px] font-extrabold text-[var(--ink)] leading-tight truncate">
              {t.complaintModalTitle}
            </h1>
          </div>
          <p className="text-xs font-semibold text-[var(--muted)] leading-tight">
            Read it, edit if needed, then send
          </p>
        </div>
      </header>

      {/* Scrollable Body */}
      <div className="gt-scroll-body gt-no-scrollbar px-4 py-3 flex flex-col gap-3 lg:max-w-[980px] lg:mx-auto lg:w-full lg:px-8 lg:py-6 lg:gap-4">
        {/* Language + Agency Chips */}
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-3 rounded-full bg-[var(--white)] border border-[var(--line)] p-1">
            {(['en', 'mr', 'hi'] as const).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setLang(code)}
                className={`min-h-[36px] rounded-full text-xs font-extrabold transition-colors ${
                  lang === code
                    ? 'bg-[var(--pink-soft)] text-[var(--pink-active)] border border-[var(--pink-border-soft)]'
                    : 'text-[var(--ink)]'
                }`}
              >
                {code === 'en' ? 'English' : code === 'mr' ? 'मराठी' : 'हिंदी'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto gt-no-scrollbar">
            {AGENCIES.map((ag) => {
              const active = selectedAgencies.includes(ag);
              return (
                <button
                  key={ag}
                  type="button"
                  onClick={() => toggleAgency(ag)}
                  className={`min-h-[36px] px-3 rounded-full text-xs font-extrabold border whitespace-nowrap ${
                    active
                      ? ag.includes('Metro')
                        ? 'bg-[var(--pink-soft)] text-[var(--pink)] border-[var(--pink)]'
                        : 'bg-[var(--blue-soft)] text-[var(--blue)] border-[var(--blue)]'
                      : 'bg-[var(--white)] text-[var(--ink)] border-[var(--line)]'
                  }`}
                >
                  {ag}
                </button>
              );
            })}
          </div>
        </div>

        {/* Editable Subject + Letter Card */}
        <section className="gt-card p-3.5 flex flex-col gap-2.5">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--muted)]">
            Subject
          </div>
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="gt-input !min-h-[42px] text-xs"
          />
          <textarea
            value={emailBody}
            onChange={(e) => setEmailBody(e.target.value)}
            rows={5}
            className="w-full min-h-[110px] p-3 rounded-[14px] bg-[var(--cream)] border border-[var(--line)] text-xs font-semibold text-[var(--ink)] leading-relaxed resize-none focus:border-[var(--pink)] focus:outline-none"
          />

          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="px-2.5 py-0.5 rounded-full bg-[var(--red-soft)] text-[var(--red)] border border-[var(--red)]/25 text-[11px] font-extrabold gt-num">
              {count} {count === 1 ? 'report' : 'reports'}
            </span>
            {timeWindow && (
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--orange-soft)] text-[var(--orange-ink)] border border-[var(--orange)]/25 text-[11px] font-extrabold gt-num">
                {timeWindow}
              </span>
            )}
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--green-soft)] text-[var(--green)] border border-[var(--green)]/25 text-[11px] font-extrabold">
              <ShieldCheck className="w-3 h-3" />
              <span>No names</span>
            </span>
          </div>
        </section>

        {/* Rewrite Row + Closed-Loop Notice */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleVoiceRewrite}
            disabled={busy}
            className="min-h-[42px] rounded-[14px] bg-[var(--white)] text-[var(--ink)] border border-[var(--line)] text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
          >
            <Mic className="w-4 h-4 text-[var(--blue)]" />
            <span>Change by voice</span>
          </button>
          <button
            type="button"
            onClick={() => void fetchDraft({ rewriteInstruction: 'shorter' })}
            disabled={busy}
            className="min-h-[42px] rounded-[14px] bg-[var(--white)] text-[var(--ink)] border border-[var(--line)] text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
          >
            <Sparkles className="w-4 h-4 text-[var(--pink)]" />
            <span>{busy ? 'Updating…' : 'Make shorter'}</span>
          </button>
        </div>

        <div className="rounded-[14px] bg-[var(--green-soft)] border border-[var(--green)]/25 px-3 py-2 flex items-center gap-2 text-xs font-bold text-[var(--ink)]">
          <CheckCircle2 className="w-4 h-4 text-[var(--green)] shrink-0" />
          <span>When the office replies, you&apos;ll see &ldquo;Your report was heard&rdquo;.</span>
        </div>
      </div>

      {/* Sticky 4-Button Send Footer */}
      <footer className="shrink-0 bg-[var(--white)] border-t border-[var(--line)] px-4 py-2.5 lg:px-8 lg:py-3.5">
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--muted)] mb-1.5">
          Send It Your Way
        </div>
        <div className="grid grid-cols-4 gap-2 lg:max-w-[620px]">
          <a
            href={mailtoHref}
            className="min-h-[54px] rounded-[14px] bg-[var(--blue-soft)] text-[var(--blue-deep)] border border-[var(--blue-border-soft)] shadow-[var(--shadow-hard-small)] flex flex-col items-center justify-center gap-0.5 text-[11px] font-extrabold"
          >
            <Mail className="w-4 h-4" />
            <span>Email</span>
          </a>
          <a
            href={xIntentHref}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[54px] rounded-[14px] bg-[var(--pink-soft)] text-[var(--pink-active)] border border-[var(--pink-border-soft)] shadow-[var(--shadow-hard-small)] flex flex-col items-center justify-center gap-0.5 text-[11px] font-extrabold"
          >
            <AtSign className="w-4 h-4" />
            <span>Post on X</span>
          </a>
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[54px] rounded-[14px] bg-[var(--white)] text-[var(--pink)] border border-[var(--pink)]/40 shadow-[var(--shadow-hard-small)] flex flex-col items-center justify-center gap-0.5 text-[11px] font-extrabold"
          >
            <MessageCircle className="w-4 h-4" />
            <span>WhatsApp</span>
          </a>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="min-h-[54px] rounded-[14px] bg-[var(--white)] text-[var(--ink)] border border-[var(--line)] shadow-[var(--shadow-hard-small)] flex flex-col items-center justify-center gap-0.5 text-[11px] font-extrabold"
          >
            {copied ? <Check className="w-4 h-4 text-[var(--pink)]" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? t.copiedLabel : 'Copy'}</span>
          </button>
        </div>

        <div className="mt-2 flex items-center justify-center gap-1 text-[11px] font-semibold text-[var(--muted)]">
          <Info className="w-3.5 h-3.5 shrink-0" />
          <span>{t.complaintManualNote}</span>
        </div>
      </footer>
    </div>
  );
};
