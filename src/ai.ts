// L'insegnante AI: modello linguistico che gira sul dispositivo (WebLLM + WebGPU).
// Nessuna chiave, nessun costo: il modello si scarica una volta e resta nella cache del browser.
import { useEffect, useState } from 'react';
import type { WebWorkerMLCEngine } from '@mlc-ai/web-llm';

export interface AiModel {
  id: string;
  nome: string;
  peso: string;
  nota: string;
}
export const AI_MODELS: AiModel[] = [
  { id: 'gemma3-1b-it-q4f16_1-MLC', nome: 'Leggero', peso: '≈ 0,7 GB', nota: 'Gemma 3 1B · per il telefono, spiegazioni semplici' },
  { id: 'Qwen3.5-2B-q4f16_1-MLC', nome: 'Equilibrato', peso: '≈ 1,5 GB', nota: 'Qwen 3.5 2B · telefoni recenti e computer' },
  { id: 'gemma-4-E2B-it-q4f16_1-MLC', nome: 'Più bravo', peso: '≈ 3 GB', nota: 'Gemma 4 E2B · consigliato sul computer' },
];
export const DEFAULT_AI_MODEL = AI_MODELS[0].id;

export type AiPhase = 'spento' | 'carico' | 'pronto' | 'errore';
export interface AiStatus {
  phase: AiPhase;
  model: string | null;
  progress: number; // 0..1
  text: string;
}

let status: AiStatus = { phase: 'spento', model: null, progress: 0, text: '' };
const subs = new Set<(s: AiStatus) => void>();
function setStatus(p: Partial<AiStatus>) {
  status = { ...status, ...p };
  subs.forEach((f) => f(status));
}
export function useAi(): AiStatus {
  const [s, set] = useState(status);
  useEffect(() => {
    subs.add(set);
    set(status);
    return () => void subs.delete(set);
  }, []);
  return s;
}

export const aiSupported = () => typeof navigator !== 'undefined' && 'gpu' in navigator;

let engine: WebWorkerMLCEngine | null = null;
let loading: Promise<WebWorkerMLCEngine> | null = null;

/** carica (e se serve scarica) il modello; le chiamate successive riusano lo stesso */
export function aiLoad(modelId: string): Promise<WebWorkerMLCEngine> {
  if (engine && status.model === modelId && status.phase === 'pronto') return Promise.resolve(engine);
  if (loading && status.model === modelId) return loading;
  loading = (async () => {
    if (!aiSupported()) {
      setStatus({ phase: 'errore', text: 'Questo browser non supporta WebGPU: l’insegnante AI non può funzionare qui.' });
      throw new Error('webgpu');
    }
    setStatus({ phase: 'carico', model: modelId, progress: 0, text: 'Preparo l’insegnante…' });
    try {
      const webllm = await import('@mlc-ai/web-llm');
      const onProgress = (r: { progress: number; text: string }) =>
        setStatus({ progress: r.progress, text: /fetch|download|Fetching/i.test(r.text) ? `Scarico il modello… ${Math.round(r.progress * 100)}%` : `Carico il modello… ${Math.round(r.progress * 100)}%` });
      if (engine) {
        await engine.reload(modelId);
      } else {
        const worker = new Worker(new URL('./ai.worker.ts', import.meta.url), { type: 'module' });
        engine = await webllm.CreateWebWorkerMLCEngine(worker, modelId, { initProgressCallback: onProgress });
      }
      setStatus({ phase: 'pronto', progress: 1, text: 'L’insegnante è pronto.' });
      return engine;
    } catch (e) {
      console.error(e);
      loading = null;
      setStatus({ phase: 'errore', text: `Il modello non si è caricato: ${(e as Error).message ?? e}` });
      throw e;
    }
  })();
  return loading;
}

export async function aiCached(modelId: string) {
  try {
    const webllm = await import('@mlc-ai/web-llm');
    return await webllm.hasModelInCache(modelId);
  } catch {
    return false;
  }
}
export async function aiDelete(modelId: string) {
  const webllm = await import('@mlc-ai/web-llm');
  if (status.model === modelId && engine) {
    await engine.unload();
    setStatus({ phase: 'spento', model: null, progress: 0, text: '' });
  }
  await webllm.deleteModelAllInfoInCache(modelId);
}

// ---------- domande al modello (una alla volta) ----------
export interface ChatMsg {
  role: 'user' | 'assistant';
  content: string;
}
let chain: Promise<unknown> = Promise.resolve();
let ticket = 0;

/** Chiede al modello. `system` va nel primo messaggio (alcuni modelli non accettano il ruolo system).
 *  Una nuova richiesta con `interrompi` ferma quella in corso. */
export function aiAsk(
  modelId: string,
  system: string,
  messages: ChatMsg[],
  opts: { onText?: (t: string) => void; maxTokens?: number; interrompi?: boolean } = {},
): Promise<string> {
  const my = ++ticket;
  if (opts.interrompi && engine) engine.interruptGenerate();
  const run = async () => {
    if (opts.interrompi && my !== ticket) return '';
    const eng = await aiLoad(modelId);
    const msgs = messages.map((m, i) => (i === 0 && m.role === 'user' ? { ...m, content: `${system}\n\n${m.content}` } : m));
    const stream = await eng.chat.completions.create({
      messages: msgs,
      stream: true,
      max_tokens: opts.maxTokens ?? 220,
      temperature: 0.7,
      extra_body: /qwen/i.test(modelId) ? { enable_thinking: false } : undefined,
    });
    let out = '';
    for await (const chunk of stream) {
      out += chunk.choices[0]?.delta?.content ?? '';
      opts.onText?.(pulisci(out));
    }
    return pulisci(out);
  };
  const p = chain.then(run, run);
  chain = p.catch(() => undefined);
  return p;
}

/** toglie eventuali blocchi di "ragionamento" e asterischi di markdown */
function pulisci(t: string) {
  return t
    .replace(/<think>[\s\S]*?(<\/think>|$)/g, '')
    .replace(/\*\*?([^*]+)\*\*?/g, '$1')
    .replace(/^#+\s*/gm, '')
    .trim();
}
