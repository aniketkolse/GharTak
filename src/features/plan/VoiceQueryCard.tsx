import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, MicOff, Send, Sparkles } from 'lucide-react';
import type { I18nStrings, Lang } from '../../data/i18n';
import { postVoiceQuery, type VoiceQueryResponse } from '../../lib/transitApi';

interface Props {
  t: I18nStrings;
  lang: Lang;
  fromStationId?: string;
  userCoords?: { lat: number; lng: number } | null;
  activeAlerts?: unknown[];
  initialQuery?: string;
}

/** Minimal shape of the browser SpeechRecognition API, which is not in lib.dom. */
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechResultEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

interface SpeechResultEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

const SPEECH_LANG: Record<Lang, string> = {
  en: 'en-IN',
  mr: 'mr-IN',
  hi: 'hi-IN',
};

function getSpeechRecognition(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const scope = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

export function VoiceQueryCard({ t, lang, fromStationId, userCoords, activeAlerts, initialQuery }: Props) {
  const [query, setQuery] = useState(initialQuery ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VoiceQueryResponse | null>(null);
  const [listening, setListening] = useState(false);
  const [micSupported, setMicSupported] = useState(true);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    setMicSupported(getSpeechRecognition() !== null);
  }, []);

  useEffect(
    () => () => {
      // Leaving the page while the mic is open must not leave it hot.
      recognitionRef.current?.stop();
      recognitionRef.current = null;
    },
    []
  );

  const runQuery = async (text: string) => {
    const trimmed = text.trim();
    if (trimmed.length < 2) return;
    setLoading(true);
    setError(null);
    try {
      const data = await postVoiceQuery({
        query: trimmed,
        lang,
        fromStationId,
        userCoords,
        activeAlerts,
      });
      setResult(data);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : 'Could not answer that right now.');
    } finally {
      setLoading(false);
    }
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    void runQuery(query);
  };

  const toggleMic = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const Ctor = getSpeechRecognition();
    if (!Ctor) {
      setMicSupported(false);
      setError(t.voiceQueryMicUnsupported);
      return;
    }

    setError(null);
    const recognition = new Ctor();
    recognition.lang = SPEECH_LANG[lang];
    recognition.continuous = false;
    recognition.interimResults = true;

    recognition.onresult = (event) => {
      let transcript = '';
      for (let i = 0; i < event.results.length; i += 1) {
        transcript += event.results[i][0]?.transcript ?? '';
      }
      setQuery(transcript);
    };
    recognition.onerror = () => {
      setListening(false);
    };
    recognition.onend = () => {
      setListening(false);
      setQuery((current) => {
        void runQuery(current);
        return current;
      });
    };

    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  };

  return (
    <section className="gt-card p-5 space-y-3" aria-label={t.voiceQueryHeading}>
      <h2 className="text-base font-bold gt-text-primary m-0 inline-flex items-center gap-2">
        <Sparkles className="w-4 h-4 gt-text-pink shrink-0" aria-hidden="true" />
        {t.voiceQueryHeading}
      </h2>

      <form onSubmit={submit} className="flex gap-2">
        <label htmlFor="voice-query-input" className="sr-only">
          {t.voiceQueryHeading}
        </label>
        <input
          id="voice-query-input"
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.voiceQueryPlaceholder}
          className="gt-input flex-1 text-sm min-w-0"
        />
        {micSupported && (
          <button
            type="button"
            onClick={toggleMic}
            aria-pressed={listening}
            aria-label={listening ? t.voiceQueryMicStop : t.voiceQueryMicStart}
            className={`gt-btn min-h-[48px] px-3.5 shrink-0 ${
              listening ? 'gt-btn-danger' : 'gt-btn-surface'
            }`}
          >
            {listening ? (
              <MicOff className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Mic className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        )}
        <button
          type="submit"
          disabled={loading || query.trim().length < 2}
          className="gt-btn gt-btn-plan px-4 shrink-0"
          aria-label={t.voiceQueryAskBtn}
        >
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : (
            <Send className="w-4 h-4" aria-hidden="true" />
          )}
        </button>
      </form>

      {listening && (
        <p className="text-xs font-semibold gt-text-pink m-0" role="status">
          {t.voiceQueryListening}
        </p>
      )}

      {loading && (
        <p className="text-xs gt-text-secondary m-0" role="status">
          {t.voiceQueryAsking}
        </p>
      )}

      {error && (
        <p role="alert" className="text-xs font-semibold gt-text-danger m-0">
          {error}
        </p>
      )}

      {result && (
        <div className="space-y-2">
          <p className="text-sm gt-text-primary m-0 leading-relaxed whitespace-pre-line">
            {result.reply}
          </p>
          <p className="text-[11px] gt-text-tertiary m-0">{t.voiceQueryToolNote}</p>
        </div>
      )}
    </section>
  );
}
