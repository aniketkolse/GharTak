import React, { useEffect, useRef } from 'react';
import {
  X,
  ShieldCheck,
  Info,
  Heart,
  ChevronRight,
  Lock,
  Languages,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Lang } from '../data/i18n';
import { LEGAL_META } from '../data/legalAndAbout';

interface HomeMenuDrawerProps {
  open: boolean;
  onClose: () => void;
}

const LANG_SWITCH_ITEMS: Array<{ code: Lang; label: string }> = [
  { code: 'mr', label: 'मराठी' },
  { code: 'hi', label: 'हिंदी' },
  { code: 'en', label: 'English' },
];

export const HomeMenuDrawer: React.FC<HomeMenuDrawerProps> = ({ open, onClose }) => {
  const { t, lang, setLang, navigate } = useApp();
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleGo = (path: string) => {
    onClose();
    navigate(path);
  };

  return (
    <div
      id="home-settings-drawer"
      role="dialog"
      aria-modal="true"
      aria-label={t.menuDrawerTitle}
      className="fixed inset-0 z-50 flex justify-end"
    >
      {/* Backdrop scrim */}
      <button
        type="button"
        aria-label={t.menuCloseLabel}
        onClick={onClose}
        className="absolute inset-0 bg-[var(--ink)]/50 backdrop-blur-[2px] border-0 cursor-pointer"
      />

      {/* Slide-over sheet */}
      <aside className="relative z-10 w-[min(88vw,360px)] h-full bg-[var(--cream)] border-l border-[var(--line)] shadow-[var(--shadow-hard)] flex flex-col overflow-hidden gt-drawer-in">
        {/* Top Navy Accent Header */}
        <div className="gt-navy-header px-4 pt-5 pb-4 shrink-0 relative overflow-hidden">
          <div
            aria-hidden="true"
            className="absolute -right-8 -top-8 w-28 h-28 rounded-full bg-[var(--pink)] opacity-20 pointer-events-none"
          />
          <div className="relative z-10 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--yellow)]">
                {t.brandName}
              </div>
              <h2 className="text-[18px] font-extrabold text-[var(--white)] leading-snug mt-0.5 m-0">
                {t.menuDrawerTitle}
              </h2>
              <p className="text-xs font-medium text-[var(--navy-muted)] mt-0.5 mb-0">
                {t.menuDrawerSub}
              </p>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label={t.menuCloseLabel}
              className="w-11 h-11 rounded-[12px] bg-[var(--navy-surface)] border border-[var(--navy-line)] text-[var(--white)] flex items-center justify-center shrink-0 active:scale-95 transition-transform"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div
            aria-hidden="true"
            className="absolute bottom-0 inset-x-0 h-[3px] grid grid-cols-3 pointer-events-none"
          >
            <span className="bg-[var(--violet)]" />
            <span className="bg-[var(--pink)]" />
            <span className="bg-[var(--aqua-line)]" />
          </div>
        </div>

        {/* Navigation Actions */}
        <div className="gt-scroll-body gt-no-scrollbar p-4 flex flex-col gap-3">
          <button
            type="button"
            onClick={() => handleGo('/privacy')}
            className="gt-card-compact p-4 w-full text-left flex items-start gap-3.5 min-h-[76px] hover:bg-[var(--blue-soft)]/50 active:scale-[0.99] transition-all"
          >
            <span className="w-11 h-11 rounded-[13px] bg-[var(--teal-soft)] text-[var(--teal)] flex items-center justify-center shrink-0 mt-0.5">
              <ShieldCheck className="w-5 h-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-extrabold text-[var(--ink)] leading-snug">
                {t.menuPrivacyTitle}
              </div>
              <div className="text-xs font-medium text-[var(--muted)] mt-0.5 leading-snug">
                {t.menuPrivacySub}
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--muted)] shrink-0 mt-1" />
          </button>

          <button
            type="button"
            onClick={() => handleGo('/about')}
            className="gt-card-compact p-4 w-full text-left flex items-start gap-3.5 min-h-[76px] hover:bg-[var(--violet-soft)]/50 active:scale-[0.99] transition-all"
          >
            <span className="w-11 h-11 rounded-[13px] bg-[var(--violet-soft)] text-[var(--violet)] flex items-center justify-center shrink-0 mt-0.5">
              <Info className="w-5 h-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-extrabold text-[var(--ink)] leading-snug">
                {t.menuAboutTitle}
              </div>
              <div className="text-xs font-medium text-[var(--muted)] mt-0.5 leading-snug">
                {t.menuAboutSub}
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--muted)] shrink-0 mt-1" />
          </button>

          <button
            type="button"
            onClick={() => handleGo('/helpers')}
            className="gt-card-compact p-4 w-full text-left flex items-start gap-3.5 min-h-[76px] hover:bg-[var(--pink-soft)]/55 active:scale-[0.99] transition-all"
          >
            <span className="w-11 h-11 rounded-[13px] bg-[var(--pink-soft)] text-[var(--pink)] flex items-center justify-center shrink-0 mt-0.5">
              <Heart className="w-5 h-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-extrabold text-[var(--ink)] leading-snug">
                {t.menuSupportTitle}
              </div>
              <div className="text-xs font-medium text-[var(--muted)] mt-0.5 leading-snug">
                {t.menuSupportSub}
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--muted)] shrink-0 mt-1" />
          </button>

          {/* Inline Language Selector inside Drawer */}
          <div className="gt-card-compact p-3.5 mt-1">
            <div className="flex items-center gap-2 text-xs font-bold text-[var(--muted)] mb-2.5">
              <Languages className="w-4 h-4 text-[var(--ink)]" />
              <span>{t.onboardLangTitle}</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {LANG_SWITCH_ITEMS.map((item) => {
                const active = lang === item.code;
                return (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => setLang(item.code)}
                    aria-pressed={active}
                    className={`min-h-[44px] px-2 rounded-[12px] text-xs font-extrabold transition-colors ${
                      active
                        ? 'bg-[var(--ink)] text-[var(--white)]'
                        : 'bg-[var(--track)] text-[var(--ink)] hover:bg-[var(--line)]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Compact Legal Footer */}
        <div className="shrink-0 px-4 py-3.5 border-t border-[var(--line)] bg-[var(--white)]">
          <div className="flex items-center gap-2 text-[11px] font-bold text-[var(--teal)]">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>{t.menuZeroLoginNote}</span>
          </div>
          <div className="text-[11px] font-medium text-[var(--muted)] mt-1">
            {LEGAL_META.policyVersion} · {LEGAL_META.jurisdiction}
          </div>
        </div>
      </aside>
    </div>
  );
};
