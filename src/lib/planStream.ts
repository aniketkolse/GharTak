import { safeFetchJson } from './api';
import type { DoorToDoorPlan } from '../types/doorToDoor';

export type PlanProgressStep = 'intent' | 'routing' | 'summary' | 'ready';

export interface PlanStreamResult {
  plan?: unknown;
  replyText?: string;
  structuredPlan?: DoorToDoorPlan | null;
  error?: string;
}

export async function fetchPlanWithProgress(params: {
  body: Record<string, unknown>;
  onProgress?: (pct: number, step: PlanProgressStep) => void;
}): Promise<{ ok: boolean; data: PlanStreamResult }> {
  try {
    const res = await fetch('/api/plan/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params.body),
    });

    const contentType = res.headers.get('content-type') || '';
    if (res.ok && res.body && contentType.includes('ndjson')) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finalPayload: PlanStreamResult | null = null;
      let streamError: string | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newlineIdx = buffer.indexOf('\n');
        while (newlineIdx !== -1) {
          const line = buffer.slice(0, newlineIdx).trim();
          buffer = buffer.slice(newlineIdx + 1);
          if (line) {
            try {
              const event = JSON.parse(line) as {
                type?: string;
                pct?: number;
                step?: PlanProgressStep;
                payload?: PlanStreamResult;
                error?: string;
              };
              if (event.type === 'progress' && typeof event.pct === 'number' && event.step) {
                params.onProgress?.(event.pct, event.step);
              } else if (event.type === 'result' && event.payload) {
                finalPayload = event.payload;
              } else if (event.type === 'error' && event.error) {
                streamError = event.error;
              }
            } catch {
              // Ignore partial non-JSON chunk
            }
          }
          newlineIdx = buffer.indexOf('\n');
        }
      }

      if (buffer.trim()) {
        try {
          const event = JSON.parse(buffer.trim()) as {
            type?: string;
            payload?: PlanStreamResult;
            error?: string;
          };
          if (event.type === 'result' && event.payload) {
            finalPayload = event.payload;
          } else if (event.type === 'error' && event.error) {
            streamError = event.error;
          }
        } catch {
          // Ignore trailing noise
        }
      }

      if (streamError) {
        throw new Error(streamError);
      }
      if (finalPayload) {
        params.onProgress?.(100, 'ready');
        return { ok: true, data: finalPayload };
      }
    }
  } catch (err) {
    // Only rethrow explicit planning errors; fall back to standard JSON endpoint if stream unsupported
    if (err instanceof Error && !err.message.includes('Failed to fetch') && !err.message.includes('network')) {
      throw err;
    }
  }

  params.onProgress?.(30, 'routing');
  const fallback = await safeFetchJson<PlanStreamResult>('/api/plan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params.body),
  });
  if (fallback.ok && fallback.data?.plan) {
    params.onProgress?.(100, 'ready');
  }
  return { ok: fallback.ok, data: fallback.data };
}
