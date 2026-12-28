import Anthropic from '@anthropic-ai/sdk';
import type { ProviderSettings } from '../../shared/types';
import { UserError } from '../util';

/** A page that the service found or opened while it answered. `text` is there only for a page it opened. */
export interface WebPage { url: string; title: string; text?: string }

export interface Completion {
  text: string;
  /** What was looked up, for a request that was allowed to. */
  web?: { searches: number; pages: WebPage[] };
  stop: 'done' | 'too-long' | 'refused' | 'schema';
  detail?: string;
  input: number;
  cachedInput: number;
  cacheWrite: number;
  output: number;
  model: string;
}

export interface Request {
  system: string;
  /** Stable material first. Parts marked cache are reused cheaply by later calls. */
  parts: { text: string; cache?: boolean }[];
  schema: object;
  maxTokens: number;
  effort: ProviderSettings['effort'];
  signal: AbortSignal;
  /** Lets the service search the web and open what it finds. Never set for a request that carries book text. */
  web?: { searches: number; opens: number };
  /** Each new piece of the answer, as it arrives. */
  onOutput?: (text: string) => void;
  /** sent: it is on its way. accepted: the service has started on it. refused: it was turned down or never left. */
  onState?: (state: 'sent' | 'accepted' | 'refused', about?: { requestId?: string; input?: number }) => void;
}

export interface Provider {
  /** Whether this service can look things up on the web. */
  readonly web: boolean;
  complete(r: Request): Promise<Completion>;
  /** Cheapest call that proves the key, address and model name work. */
  test(): Promise<string>;
}

/** Failure of the service rather than of this app or its data. */
export class ServiceError extends UserError {
  constructor(message: string, help: string, readonly transient: boolean) {
    super(message, help);
  }
}

export const CLAUDE_MODELS = [
  { id: 'claude-opus-5-6', name: 'Claude Opus 5.6', note: 'Recommended for reading, planning and writing', input: 4, output: 20, cached: 0.2 },
  { id: 'claude-fable-5-2', name: 'Claude Fable 5.2', note: 'Most capable, about twice the price', input: 8, output: 40, cached: 0.2 },
  { id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6', note: 'About half the price of Opus', input: 2, output: 10, cached: 0.1 },
] as const;

export const defaultProvider = (): ProviderSettings => ({
  kind: 'anthropic', baseUrl: 'https://api.anthropic.com', model: CLAUDE_MODELS[0].id, effort: 'high',
  contextTokens: 1_000_000, maxOutputTokens: 64_000,
  priceInput: CLAUDE_MODELS[0].input, priceOutput: CLAUDE_MODELS[0].output, priceCachedInput: CLAUDE_MODELS[0].cached,
});

export function providerHost(s: ProviderSettings): string {
  try {
    const u = new URL(s.baseUrl);
    if (!['https:', 'http:'].includes(u.protocol)) throw new Error();
    return u.host;
  } catch {
    throw new UserError('The AI service address in Settings is not valid.', 'It should start with https://');
  }
}

export const isLocal = (s: ProviderSettings) => /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(providerHost(s));

function serviceError(status: number | undefined, detail: string): ServiceError {
  const d = detail ? ` The service said: ${detail.slice(0, 300)}` : '';
  switch (status) {
    case 401: return new ServiceError('The AI service rejected your API key.', 'Enter a valid key in Settings, then resume.', false);
    case 402: return new ServiceError('The AI service reports a billing problem on your account.', 'Check your balance with the service, then resume.', false);
    case 403: return new ServiceError(`Your account may not use this model or service.${d}`, 'Choose another model in Settings, or check your account.', false);
    case 404: return new ServiceError(`The model or service address was not found.${d}`, 'Check the model name and address in Settings.', false);
    case 413: return new ServiceError('The request was too large for the AI service.', 'Choose a model with a larger context window in Settings.', false);
    case 429: return new ServiceError('The AI service is limiting requests, or you reached a spending cap there.', 'Wait a few minutes, then resume. Finished work is saved.', true);
    case undefined: return new ServiceError('The AI service could not be reached.', 'Check your internet connection, then resume. Finished work is saved.', true);
    default:
      return status >= 500
        ? new ServiceError('The AI service had a problem on its side.', 'Wait a little, then resume. Finished work is saved.', true)
        : new ServiceError(`The AI service rejected the request (${status}).${d}`, 'Check the model settings. If it continues, try another model.', false);
  }
}

const LOST = () => new ServiceError('The connection to the AI service broke before the answer was complete.', 'Check your internet connection, then resume. The app first tells you what may have been billed.', true);

/** True only when the request certainly never reached the service. */
function neverSent(e: unknown): boolean {
  for (let x = e as { code?: string; cause?: unknown } | undefined, i = 0; x && i < 5; x = x.cause as typeof x, i++) {
    if (['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT'].includes(x.code ?? '')) return true;
  }
  return false;
}

/** Waits before another try of a request that the service turned down, and so did not work on. */
function pause(i: number, retryAfter: string | null | undefined, signal?: AbortSignal) {
  const wait = Math.min(60, Number(retryAfter) || 2 ** i) * 1000;
  return new Promise<void>((ok, no) => {
    const t = setTimeout(ok, wait);
    signal?.addEventListener('abort', () => { clearTimeout(t); no(signal.reason); }, { once: true });
  });
}

/** Anthropic bills each search on top of the tokens. Opening a page costs only the tokens it adds. */
export const SEARCH_PRICE = 0.01;

type Blocks = Anthropic.Beta.Messages.BetaMessage['content'];
function pagesIn(blocks: Blocks): WebPage[] {
  return blocks.flatMap((b): WebPage[] => {
    if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) return b.content.map((x) => ({ url: x.url, title: x.title }));
    if (b.type === 'web_fetch_tool_result' && b.content.type === 'web_fetch_result') {
      const d = b.content.content;
      return [{ url: b.content.url, title: d.title ?? '', ...(d.source.type === 'text' ? { text: d.source.data } : {}) }];
    }
    return [];
  });
}

class AnthropicProvider implements Provider {
  readonly web = true;
  private client: Anthropic;
  constructor(private s: ProviderSettings, key: string) {
    this.client = new Anthropic({ apiKey: key, baseURL: s.baseUrl.replace(/\/+$/, ''), maxRetries: 0, timeout: 30 * 60_000 });
  }

  /**
   * Tries again only after a clear refusal. When the connection breaks, the service may have done the work,
   * so asking a second time is left to the user.
   */
  private async start<T extends { withResponse(): Promise<{ request_id: string | null | undefined }> }>(r: Request, open: () => T): Promise<T> {
    for (let i = 0; ; i++) {
      r.onState?.('sent');
      const stream = open();
      try {
        const { request_id } = await stream.withResponse();
        r.onState?.('accepted', request_id ? { requestId: request_id } : {});
        return stream;
      } catch (e) {
        if (r.signal.aborted || !(e instanceof Anthropic.APIError) || (!e.status && !neverSent(e))) throw e;
        r.onState?.('refused');
        const again = (!e.status || e.status === 429 || e.status >= 500) && e.headers?.get('x-should-retry') !== 'false';
        if (!again || i >= 4) throw e;
        await pause(i, e.headers?.get('retry-after'), r.signal);
      }
    }
  }

  private wrap(e: unknown, signal?: AbortSignal): never {
    if (signal?.aborted) throw e;
    if (e instanceof Anthropic.AnthropicError && !(e instanceof Anthropic.APIError && e.status)) throw neverSent(e) ? serviceError(undefined, '') : LOST();
    if (e instanceof Anthropic.APIError) {
      const body = e.error as { error?: { message?: string } } | undefined;
      throw serviceError(e.status, body?.error?.message ?? '');
    }
    throw e;
  }

  async complete(r: Request): Promise<Completion> {
    // On a safety refusal, Anthropic's own service may answer with another of its models instead.
    const official = providerHost(this.s) === 'api.anthropic.com' && /^claude-(opus-5|sonnet-5-[56]|fable-5-[12])/.test(this.s.model);
    const sum = { input: 0, cachedInput: 0, cacheWrite: 0, output: 0, searches: 0 };
    const asked = r.parts.map((p) => ({ type: 'text' as const, text: p.text, ...(p.cache ? { cache_control: { type: 'ephemeral' as const } } : {}) }));
    // Direct use keeps the results in plain sight of the app, which checks every address and quotation against them.
    const tools = r.web ? [
      { type: 'web_search_20260318' as const, name: 'web_search' as const, max_uses: r.web.searches, allowed_callers: ['direct' as const] },
      { type: 'web_fetch_20260318' as const, name: 'web_fetch' as const, max_uses: r.web.opens, max_content_tokens: 12_000, allowed_callers: ['direct' as const] },
    ] : undefined;
    const pages: WebPage[] = [];
    let so: Blocks = [];
    try {
      // A long search can pause. What it has so far is sent back unchanged, and it carries on from there.
      for (let turn = 0; ; turn++) {
      const stream = await this.start(r, () => this.client.beta.messages.stream({
        model: this.s.model,
        max_tokens: r.maxTokens,
        system: [{ type: 'text', text: r.system, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: asked }, ...(so.length ? [{ role: 'assistant' as const, content: so }] : [])],
        ...(tools ? { tools } : {}),
        output_config: { effort: r.effort, format: { type: 'json_schema', schema: r.schema as Record<string, unknown> } },
        ...(official ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      }, { signal: r.signal }));
      stream.on('streamEvent', (ev) => {
        if (ev.type !== 'message_start') return;
        const u = ev.message.usage;
        r.onState?.('accepted', { input: u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) });
      });
      stream.on('text', (d) => r.onOutput?.(d));
      const m = await stream.finalMessage();
      const reason = m.stop_reason as string;
      sum.input += m.usage.input_tokens;
      sum.cachedInput += m.usage.cache_read_input_tokens ?? 0;
      sum.cacheWrite += m.usage.cache_creation_input_tokens ?? 0;
      sum.output += m.usage.output_tokens;
      sum.searches += m.usage.server_tool_use?.web_search_requests ?? 0;
      pages.push(...pagesIn(m.content));
      if (reason === 'pause_turn' && turn < 4) { so = [...so, ...m.content]; continue; }
      const said = m.content.flatMap((b) => (b.type === 'text' ? [b.text] : []));
      return {
        // With tools there may be remarks before the answer. The answer is the last thing said.
        text: r.web ? said.at(-1) ?? '' : said.join(''),
        ...(r.web ? { web: { searches: sum.searches, pages } } : {}),
        stop: reason === 'max_tokens' ? 'too-long' : reason === 'refusal' ? 'refused' : reason === 'schema_enforcement_failed' ? 'schema' : 'done',
        input: sum.input, cachedInput: sum.cachedInput, cacheWrite: sum.cacheWrite, output: sum.output, model: m.model,
      };
      }
    } catch (e) {
      return this.wrap(e, r.signal);
    }
  }

  async test() {
    try {
      const m = await this.client.messages.create({ model: this.s.model, max_tokens: 256, messages: [{ role: 'user', content: 'Reply with the word ready.' }] });
      return m.model;
    } catch (e) {
      return this.wrap(e);
    }
  }
}

/** Any service or local program that speaks the common chat-completions format. */
class CompatibleProvider implements Provider {
  readonly web = false;
  private format: 'schema' | 'object' | 'none' = 'schema';
  constructor(private s: ProviderSettings, private key: string) {}

  private async post(body: object, signal?: AbortSignal, tell?: Request['onState']): Promise<Response> {
    for (let i = 0; ; i++) {
      let res: Response | null = null;
      tell?.('sent');
      try {
        res = await fetch(`${this.s.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
          method: 'POST', signal,
          headers: { 'content-type': 'application/json', ...(this.key ? { authorization: `Bearer ${this.key}` } : {}) },
          body: JSON.stringify(body),
        });
      } catch (e) {
        if (signal?.aborted) throw e;
        if (!neverSent(e)) throw LOST();
      }
      if (res?.ok) {
        tell?.('accepted', { requestId: res.headers.get('x-request-id') ?? undefined });
        return res;
      }
      tell?.('refused');
      const retry = !res || res.status === 429 || res.status >= 500;
      if (!retry || i >= 4) {
        const t = res ? await res.text().catch(() => '') : '';
        let detail = t;
        try {
          detail = (JSON.parse(t) as { error?: { message?: string } }).error?.message ?? t;
        } catch { /* plain text */ }
        throw serviceError(res?.status, detail);
      }
      await pause(i, res?.headers.get('retry-after'), signal);
    }
  }

  private body(r: Pick<Request, 'system' | 'parts' | 'schema' | 'maxTokens'>) {
    const official = providerHost(this.s) === 'api.openai.com';
    const system = this.format === 'schema' ? r.system : `${r.system}\n\nAnswer with one JSON object that follows this JSON Schema, and nothing else:\n${JSON.stringify(r.schema)}`;
    return {
      model: this.s.model,
      messages: [{ role: 'system', content: system }, { role: 'user', content: r.parts.map((p) => p.text).join('\n\n') }],
      [official ? 'max_completion_tokens' : 'max_tokens']: r.maxTokens,
      stream: true, stream_options: { include_usage: true },
      ...(this.format === 'schema' ? { response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema: r.schema } } }
        : this.format === 'object' ? { response_format: { type: 'json_object' } } : {}),
    };
  }

  async complete(r: Request): Promise<Completion> {
    let res: Response;
    for (;;) {
      try {
        res = await this.post(this.body(r), r.signal, r.onState);
        break;
      } catch (e) {
        // Services differ in which answer formats they accept; step down before giving up.
        if (e instanceof ServiceError && /\((400|422)\)/.test(e.message) && this.format !== 'none') this.format = this.format === 'schema' ? 'object' : 'none';
        else throw e;
      }
    }
    let text = '';
    let finish = '';
    let model = this.s.model;
    let u: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } } = {};
    const dec = new TextDecoder();
    let buf = '';
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        buf += dec.decode(chunk, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop()!;
        for (const l of lines) {
          const d = l.replace(/^data:\s*/, '').trim();
          if (!l.startsWith('data:') || d === '[DONE]') continue;
          const j = JSON.parse(d) as { model?: string; usage?: typeof u; choices?: { delta?: { content?: string; refusal?: string }; finish_reason?: string }[] };
          if (j.model) model = j.model;
          if (j.usage) u = j.usage;
          const c = j.choices?.[0];
          if (c?.delta?.content) {
            text += c.delta.content;
            r.onOutput?.(c.delta.content);
          }
          if (c?.delta?.refusal) finish = 'refusal';
          if (c?.finish_reason && finish !== 'refusal') finish = c.finish_reason;
        }
      }
    } catch (e) {
      if (r.signal.aborted) throw e;
      throw LOST();
    }
    if (!finish) throw new ServiceError('The AI service stopped answering partway through.', 'Resume to try that step again. Finished work is saved.', true);
    const cached = u.prompt_tokens_details?.cached_tokens ?? 0;
    return {
      text: text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ''),
      stop: finish === 'length' ? 'too-long' : finish === 'refusal' || finish === 'content_filter' ? 'refused' : 'done',
      input: (u.prompt_tokens ?? 0) - cached, cachedInput: cached, cacheWrite: 0, output: u.completion_tokens ?? 0, model,
    };
  }

  async test() {
    const res = await this.post({ model: this.s.model, messages: [{ role: 'user', content: 'Reply with the word ready.' }] });
    const j = (await res.json().catch(() => null)) as { model?: string; choices?: unknown[] } | null;
    if (!j?.choices) throw new ServiceError('The address answered, but not in the expected format.', 'Check the service address in Settings. It usually ends in /v1.', false);
    return j.model ?? this.s.model;
  }
}

export function createProvider(s: ProviderSettings, key: string | null): Provider {
  providerHost(s);
  if (!key && !(s.kind === 'openai-compatible' && isLocal(s))) throw new UserError('No API key is saved for the AI service.', 'Add your key in Settings.');
  return s.kind === 'anthropic' ? new AnthropicProvider(s, key!) : new CompatibleProvider(s, key ?? '');
}
