import React, { useState } from 'react';
import {
  ArrowLeft,
  ShieldCheck,
  Download,
  Trash2,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  Mail,
  AlertTriangle,
  Info,
  Lock,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Lang } from '../data/i18n';
import {
  LEGAL_META,
  LEGAL_SECTIONS,
  GRIEVANCE_OFFICER_PLACEHOLDER,
} from '../data/legalAndAbout';
import { buildPersonalDataPdfBlob } from '../lib/pdfExport';

const LANG_OPTIONS: Array<{ code: Lang; label: string }> = [
  { code: 'mr', label: 'मराठी' },
  { code: 'hi', label: 'हिंदी' },
  { code: 'en', label: 'ENG' },
];

export const PrivacySecurity: React.FC = () => {
  const {
    lang,
    setLang,
    t,
    navigate,
    goBack,
    dpdpConsent,
    updateDpdpConsent,
    exportLocalAppData,
    clearAllLocalAppData,
    showToast,
  } = useApp();

  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    dpdp: true,
    privacy: false,
    'it-rules': false,
    'transit-disclaimers': true,
    'open-data-licensing': true,
    grievance: true,
  });
  const [confirmEraseOpen, setConfirmEraseOpen] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);

  const toggleSection = (id: string) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const allExpanded = LEGAL_SECTIONS.every((s) => Boolean(openSections[s.id]));
  const toggleAllSections = () => {
    const nextState = !allExpanded;
    const map: Record<string, boolean> = {};
    for (const sec of LEGAL_SECTIONS) map[sec.id] = nextState;
    setOpenSections(map);
  };

  const handleDownloadPdf = () => {
    try {
      const payload = exportLocalAppData();
      const blob = buildPersonalDataPdfBlob(payload);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ghartak-my-data-${new Date().toISOString().slice(0, 10)}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast(t.privacyExportedToast);
    } catch {
      showToast('Could not generate PDF data report.');
    }
  };

  const handleConfirmClearAll = () => {
    clearAllLocalAppData();
    setConfirmEraseOpen(false);
    showToast(t.privacyClearedToast);
  };

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText(GRIEVANCE_OFFICER_PLACEHOLDER.email);
      setCopiedEmail(true);
      window.setTimeout(() => setCopiedEmail(false), 2500);
    } catch {
      showToast(GRIEVANCE_OFFICER_PLACEHOLDER.email);
    }
  };

  const formattedUpdatedAt = (() => {
    try {
      return new Date(dpdpConsent.updatedAtIso).toLocaleString(
        lang === 'mr' ? 'mr-IN' : lang === 'hi' ? 'hi-IN' : 'en-IN',
        { dateStyle: 'medium', timeStyle: 'short' }
      );
    } catch {
      return dpdpConsent.updatedAtIso;
    }
  })();

  const consentRows: Array<{
    key: 'gpsLocation' | 'cameraVoiceAi' | 'localHistory' | 'crowdReports';
    title: string;
    desc: string;
    checked: boolean;
  }> = [
    {
      key: 'gpsLocation',
      title: t.privacyToggleGpsTitle,
      desc: t.privacyToggleGpsSub,
      checked: dpdpConsent.gpsLocation,
    },
    {
      key: 'cameraVoiceAi',
      title: t.privacyToggleAiTitle,
      desc: t.privacyToggleAiSub,
      checked: dpdpConsent.cameraVoiceAi,
    },
    {
      key: 'localHistory',
      title: t.privacyToggleHistoryTitle,
      desc: t.privacyToggleHistorySub,
      checked: dpdpConsent.localHistory,
    },
    {
      key: 'crowdReports',
      title: t.privacyToggleReportsTitle,
      desc: t.privacyToggleReportsSub,
      checked: dpdpConsent.crowdReports,
    },
  ];

  return (
    <div className="h-full min-h-0 gt-page flex flex-col">
      {/* Sticky Header */}
      <header className="shrink-0 bg-[var(--white)] border-b border-[var(--line)] px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => goBack('/')}
            aria-label={t.backBtnLabel}
            className="gt-icon-btn"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-[18px] font-extrabold text-[var(--ink)] leading-tight truncate m-0">
              {t.privacyPageTitle}
            </h1>
            <p className="text-[11px] font-semibold text-[var(--muted)] truncate m-0 mt-0.5">
              {t.privacyPageSubtitle}
            </p>
          </div>
        </div>

        {/* Trilingual Eighth-Schedule Quick Selector */}
        <div
          role="group"
          aria-label={t.onboardLangTitle}
          className="flex items-center gap-1 bg-[var(--track)] p-1 rounded-[12px] border border-[var(--line)] shrink-0"
        >
          {LANG_OPTIONS.map((opt) => {
            const active = lang === opt.code;
            return (
              <button
                key={opt.code}
                type="button"
                onClick={() => setLang(opt.code)}
                aria-pressed={active}
                className={`min-h-[32px] px-2 rounded-[8px] text-[11px] font-extrabold transition-colors ${
                  active
                    ? 'bg-[var(--ink)] text-[var(--white)]'
                    : 'text-[var(--ink)] hover:bg-[var(--white)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Scrollable Body */}
      <div className="gt-scroll-body gt-no-scrollbar px-4 py-4 flex flex-col gap-4 pb-8">
        {/* 1. Interactive DPDP Consent & Data Controls */}
        <section
          aria-label={t.privacyConsentHeading}
          className="gt-card p-4 flex flex-col gap-3.5"
        >
          <div className="flex items-start gap-3">
            <span className="w-11 h-11 rounded-[13px] bg-[var(--teal-soft)] text-[var(--teal)] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[16px] font-extrabold text-[var(--ink)] leading-snug m-0">
                {t.privacyConsentHeading}
              </h2>
              <p className="text-xs font-medium text-[var(--muted)] mt-1 mb-0 leading-relaxed">
                {t.privacyConsentDesc}
              </p>
              <div className="text-[11px] font-bold text-[var(--teal)] mt-1.5 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {t.privacyConsentLastUpdated}: {formattedUpdatedAt}
                </span>
              </div>
            </div>
          </div>

          {/* Granular Consent Switches */}
          <div className="flex flex-col divide-y divide-[var(--line)] rounded-[14px] border border-[var(--line)] bg-[var(--cream)] overflow-hidden">
            {consentRows.map((row) => (
              <div
                key={row.key}
                className="p-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-extrabold text-[var(--ink)] leading-snug">
                    {row.title}
                  </div>
                  <div className="text-xs font-medium text-[var(--muted)] mt-0.5 leading-snug">
                    {row.desc}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={row.checked}
                  aria-label={row.title}
                  onClick={() => updateDpdpConsent({ [row.key]: !row.checked })}
                  className={`relative w-12 h-7 rounded-full border transition-colors shrink-0 flex items-center px-0.5 ${
                    row.checked
                      ? 'bg-[var(--teal)] border-[var(--teal)] justify-end'
                      : 'bg-[var(--line)] border-[var(--muted)]/40 justify-start'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="w-5 h-5 rounded-full bg-[var(--white)] shadow-[var(--shadow-hard-small)]"
                  />
                </button>
              </div>
            ))}
          </div>

          {/* Right to Access (PDF Report) & Right to Erasure (Clear All Data) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="gt-btn gt-btn-surface w-full text-xs"
            >
              <Download className="w-4 h-4 text-[var(--blue)] shrink-0" />
              <span>{t.privacyExportBtn}</span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmEraseOpen(true)}
              className="gt-btn gt-btn-surface w-full text-xs border-[var(--red)]/35 text-[var(--red)] hover:bg-[var(--red-soft)]"
            >
              <Trash2 className="w-4 h-4 text-[var(--red)] shrink-0" />
              <span>{t.privacyClearBtn}</span>
            </button>
          </div>

          {/* Inline Erasure Confirmation (Never window.confirm) */}
          {confirmEraseOpen && (
            <div
              role="alertdialog"
              aria-label={t.privacyClearBtn}
              className="rounded-[14px] bg-[var(--red-soft)] border border-[var(--red)]/35 p-3.5 flex flex-col gap-2.5"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-[var(--red)] shrink-0 mt-0.5" />
                <p className="text-xs font-bold text-[var(--ink)] m-0 leading-snug">
                  {t.privacyClearConfirmPrompt}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleConfirmClearAll}
                  className="gt-btn gt-btn-danger flex-1 text-xs min-h-[44px]"
                >
                  {t.privacyClearConfirmYes}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmEraseOpen(false)}
                  className="gt-btn gt-btn-surface flex-1 text-xs min-h-[44px]"
                >
                  {t.privacyClearConfirmCancel}
                </button>
              </div>
            </div>
          )}
        </section>

        {/* 2. Legal Policies Header + Expand All */}
        <div className="flex items-center justify-between gap-2 px-1">
          <div>
            <h2 className="text-sm font-extrabold text-[var(--ink)] m-0">
              {t.privacyPoliciesHeading}
            </h2>
            <p className="text-[11px] font-semibold text-[var(--muted)] m-0 mt-0.5">
              {LEGAL_META.effectiveDate} · {LEGAL_META.policyVersion}
            </p>
          </div>
          <button
            type="button"
            onClick={toggleAllSections}
            className="min-h-[36px] px-3 rounded-[10px] bg-[var(--white)] border border-[var(--line)] text-xs font-bold text-[var(--ink)] shrink-0 hover:bg-[var(--track)]"
          >
            {allExpanded ? 'Collapse all' : 'Expand all'}
          </button>
        </div>

        {/* 3. Comprehensive India & Pune Statutory Policy Sections */}
        {LEGAL_SECTIONS.map((section) => {
          const isOpen = Boolean(openSections[section.id]);
          return (
            <section
              key={section.id}
              aria-label={section.title[lang]}
              className="gt-card-compact overflow-hidden"
            >
              <button
                type="button"
                onClick={() => toggleSection(section.id)}
                aria-expanded={isOpen}
                className="w-full p-4 text-left flex items-start justify-between gap-3 hover:bg-[var(--cream)]/70 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--blue)]">
                    {section.badge}
                  </div>
                  <h3 className="text-[15px] font-extrabold text-[var(--ink)] leading-snug mt-0.5 m-0">
                    {section.title[lang]}
                  </h3>
                  <p className="text-xs font-medium text-[var(--muted)] mt-1 mb-0 leading-relaxed">
                    {section.summary[lang]}
                  </p>
                </div>
                <span className="w-9 h-9 rounded-[10px] bg-[var(--track)] text-[var(--ink)] flex items-center justify-center shrink-0 mt-0.5">
                  {isOpen ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </span>
              </button>

              {isOpen && (
                <div className="px-4 pb-4 pt-2 border-t border-[var(--line)] bg-[var(--white)] flex flex-col gap-3.5 selectable-copy">
                  {section.clauses.map((clause) => (
                    <div key={clause.heading} className="flex flex-col gap-1.5">
                      <h4 className="text-[13px] font-extrabold text-[var(--ink)] m-0">
                        {clause.heading}
                      </h4>
                      <p className="text-[12.5px] font-normal text-[var(--slate)] m-0 leading-relaxed">
                        {clause.body}
                      </p>
                      {clause.points && clause.points.length > 0 && (
                        <ul className="m-0 pl-4 flex flex-col gap-1.5 text-[12px] text-[var(--slate)] leading-relaxed list-disc">
                          {clause.points.map((pt) => (
                            <li key={pt}>{pt}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}

                  {/* Grievance Officer Action Strip */}
                  {section.id === 'grievance' && (
                    <div className="rounded-[14px] bg-[var(--yellow-soft)] border border-[var(--yellow)] p-3.5 flex flex-col gap-2.5 mt-1">
                      <div className="flex items-start gap-2">
                        <Info className="w-4 h-4 text-[var(--ink)] shrink-0 mt-0.5" />
                        <div className="text-xs font-bold text-[var(--ink)] leading-snug">
                          {GRIEVANCE_OFFICER_PLACEHOLDER.designation}
                          <div className="font-semibold text-[var(--muted)] mt-0.5">
                            {GRIEVANCE_OFFICER_PLACEHOLDER.email}{' '}
                            {GRIEVANCE_OFFICER_PLACEHOLDER.emailPlaceholderNote}
                          </div>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopyEmail()}
                          className="gt-btn gt-btn-surface text-xs min-h-[44px]"
                        >
                          {copiedEmail ? (
                            <Check className="w-4 h-4 text-[var(--green)]" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                          <span>
                            {copiedEmail ? t.copiedLabel : 'Copy Grievance Email'}
                          </span>
                        </button>
                        <a
                          href={`mailto:${GRIEVANCE_OFFICER_PLACEHOLDER.email}?subject=GharTak%20Privacy%20%2F%20Grievance%20Notice`}
                          className="gt-btn gt-btn-ink text-xs min-h-[44px] no-underline"
                        >
                          <Mail className="w-4 h-4" />
                          <span>{t.sendViaEmailBtn}</span>
                        </a>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          );
        })}

        {/* Cross-Navigation Footer */}
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => navigate('/about')}
            className="gt-btn gt-btn-surface text-xs"
          >
            {t.menuAboutTitle}
          </button>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="gt-btn gt-btn-ink text-xs"
          >
            {t.privacyBackHomeBtn}
          </button>
        </div>
      </div>
    </div>
  );
};
