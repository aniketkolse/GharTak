import type { Lang } from '../data/i18n';
import { safeFetchJson } from './api';

let activeAudio: HTMLAudioElement | null = null;

export function stopActiveSpeech(): void {
  if (activeAudio) {
    activeAudio.pause();
    activeAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

/**
 * Creates a browser AudioContext safely, falling back to native hardware sample rate
 * if the browser/OS rejects a custom sampleRate (e.g. 16000Hz on Safari/Linux/Windows).
 */
export function createSafeAudioContext(preferredSampleRate?: number): AudioContext {
  const AudioCtxCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

  if (!AudioCtxCtor) {
    throw new Error('Web Audio API is not supported in this browser.');
  }

  if (preferredSampleRate) {
    try {
      return new AudioCtxCtor({ sampleRate: preferredSampleRate });
    } catch {
      // Fall back to default hardware sample rate
    }
  }
  return new AudioCtxCtor();
}

/**
 * Calls server-side Gemini 3.8 Flash Lite TTS (/api/speak) returning natural WAV audio
 * in Marathi, Hindi, or English, falling back seamlessly to browser SpeechSynthesis if offline.
 */
export async function speakWithGeminiTts(params: {
  text: string;
  lang: Lang;
  extraHelp?: boolean;
}): Promise<{ usedGeminiTts: boolean }> {
  stopActiveSpeech();

  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      const { ok, data } = await safeFetchJson<{ audioBase64?: string; mimeType?: string }>(
        '/api/speak',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: params.text,
            lang: params.lang,
            extraHelp: Boolean(params.extraHelp),
          }),
        }
      );

      if (ok && data.audioBase64) {
        const audio = new Audio(
          `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`
        );
        activeAudio = audio;
        await audio.play();
        return { usedGeminiTts: true };
      }
    } catch {
      // Graceful offline fallback below
    }
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    const utter = new SpeechSynthesisUtterance(params.text);
    utter.lang = params.lang === 'mr' ? 'mr-IN' : params.lang === 'hi' ? 'hi-IN' : 'en-IN';
    utter.rate = params.extraHelp ? 0.85 : 1.0;
    window.speechSynthesis.speak(utter);
  }
  return { usedGeminiTts: false };
}

export const speakWithGeminiOrBrowser = speakWithGeminiTts;

/**
 * Resamples Float32 audio from inputSampleRate to 16000Hz if needed and encodes
 * as base64 16-bit little-endian PCM for Gemini Live API.
 */
export function float32ToPcm16Base64(
  float32: Float32Array,
  inputSampleRate = 16000
): string {
  const targetRate = 16000;
  let samples = float32;

  if (inputSampleRate > 0 && Math.abs(inputSampleRate - targetRate) > 100) {
    const ratio = inputSampleRate / targetRate;
    const targetLength = Math.max(1, Math.round(float32.length / ratio));
    const resampled = new Float32Array(targetLength);
    for (let i = 0; i < targetLength; i += 1) {
      const srcIdx = i * ratio;
      const low = Math.floor(srcIdx);
      const high = Math.min(float32.length - 1, low + 1);
      const frac = srcIdx - low;
      resampled[i] = float32[low] * (1 - frac) + float32[high] * frac;
    }
    samples = resampled;
  }

  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Decodes 24kHz PCM16 little-endian base64 audio from Gemini Live API into an AudioBuffer.
 */
export function decodePcm24kToBuffer(
  ctx: AudioContext,
  base64: string
): AudioBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const sampleCount = Math.floor(bytes.length / 2);
  const floatData = new Float32Array(sampleCount);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < sampleCount; i += 1) {
    floatData[i] = view.getInt16(i * 2, true) / 32768;
  }
  const audioBuffer = ctx.createBuffer(1, sampleCount, 24000);
  audioBuffer.copyToChannel(floatData, 0);
  return audioBuffer;
}
