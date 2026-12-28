import http from 'node:http';
import type { AddressInfo } from 'node:net';

/** What the app sent, reduced to what tests need. */
export interface Seen { system: string; text: string; schema: Record<string, any>; key: string; web?: boolean }
export type Responder = (r: Seen, n: number) => unknown | Promise<unknown>;
export class Fail { constructor(readonly status: number, readonly message = 'test failure', readonly retry = false) {} }
/** Sends the beginning of an answer, then breaks the connection, or leaves it hanging. */
export class Cut { constructor(readonly text: string, readonly how: 'drop' | 'hang' = 'drop') {} }
/** Sends this exact text and stop reason instead of a JSON answer. */
export class Raw { constructor(readonly text: string, readonly stop = 'end_turn') {} }
/** An answer after a web search, with the pages that were opened. */
export class Looked { constructor(readonly answer: unknown, readonly pages: { url: string; title: string; text: string }[]) {} }

/**
 * A stand-in for the AI service that speaks the same streaming protocol over HTTP. It lives only in the
 * tests; the app contains no simulated answers.
 */
export async function fakeService(respond: Responder, fixed = 0) {
  const seen: Seen[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', async () => {
      try {
        const b = JSON.parse(body);
        const auth = String(req.headers['x-api-key'] ?? req.headers.authorization ?? '').replace('Bearer ', '');
        const compat = req.url!.endsWith('/chat/completions');
        const s: Seen = compat
          ? { system: b.messages[0].content, text: b.messages.at(-1).content, schema: b.response_format?.json_schema?.schema ?? {}, key: auth }
          : { system: (b.system ?? []).map((x: any) => x.text).join('\n'), text: b.messages[0].content.map?.((x: any) => x.text).join('\n\n') ?? b.messages[0].content, schema: b.output_config?.format?.schema ?? {}, key: auth };
        if (!b.stream) {
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(compat ? { model: b.model, choices: [{ message: { content: 'ready' } }] } : { id: 'm', type: 'message', role: 'assistant', model: b.model, content: [{ type: 'text', text: 'ready' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }));
          return;
        }
        if (b.tools?.some((t: any) => String(t.type).startsWith('web_search'))) s.web = true;
        seen.push(s);
        const a = await respond(s, seen.length);
        if (a instanceof Fail) {
          res.statusCode = a.status;
          res.setHeader('content-type', 'application/json');
          if (!a.retry) res.setHeader('x-should-retry', 'false');
          else res.setHeader('retry-after', '0.01');
          res.end(JSON.stringify({ type: 'error', error: { type: 'test', message: a.message } }));
          return;
        }
        const text = a instanceof Raw || a instanceof Cut ? a.text : JSON.stringify(a instanceof Looked ? a.answer : a);
        const stop = a instanceof Raw ? a.stop : 'end_turn';
        res.setHeader('content-type', 'text/event-stream');
        const usage = { input_tokens: Math.ceil((s.system.length + s.text.length) / 4), output_tokens: Math.ceil(text.length / 4) };
        if (compat) {
          for (let i = 0; i < text.length; i += 4000) res.write(`data: ${JSON.stringify({ model: b.model, choices: [{ delta: { content: text.slice(i, i + 4000) } }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: stop === 'max_tokens' ? 'length' : 'stop' }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: usage.input_tokens, completion_tokens: usage.output_tokens } })}\n\n`);
          res.end('data: [DONE]\n\n');
          return;
        }
        const ev = (type: string, d: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`);
        ev('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: b.model, content: [], stop_reason: null, stop_sequence: null, usage: { ...usage, output_tokens: 1 } } });
        let at = 0;
        if (a instanceof Looked) for (const [i, p] of a.pages.entries()) {
          for (const content_block of [
            { type: 'server_tool_use', id: `srvtoolu_${i}`, name: 'web_fetch', input: { url: p.url } },
            { type: 'web_fetch_tool_result', tool_use_id: `srvtoolu_${i}`, content: { type: 'web_fetch_result', url: p.url, retrieved_at: null, content: { type: 'document', title: p.title, citations: null, source: { type: 'text', media_type: 'text/plain', data: p.text } } } },
          ]) { ev('content_block_start', { index: at, content_block }); ev('content_block_stop', { index: at++ }); }
        }
        ev('content_block_start', { index: at, content_block: { type: 'text', text: '' } });
        for (let i = 0; i < text.length; i += 4000) ev('content_block_delta', { index: at, delta: { type: 'text_delta', text: text.slice(i, i + 4000) } });
        if (a instanceof Cut) {
          if (a.how === 'drop') setTimeout(() => res.destroy(), 60);
          return;
        }
        ev('content_block_stop', { index: at });
        ev('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: usage.output_tokens } });
        ev('message_stop', {});
        res.end();
      } catch (e) {
        // A fault in a test's own answers, not something the app did.
        console.error('The stand-in service has no answer:', e);
        res.setHeader('x-should-retry', 'false');
        res.statusCode = 500;
        res.end(String(e));
      }
    });
  });
  await new Promise<void>((r) => server.listen(fixed, '0.0.0.0', r));
  const { port } = server.address() as AddressInfo;
  // The second address reaches the same server, but the app takes only 127.0.0.1 for a model on this computer.
  return { url: `http://127.0.0.1:${port}`, remote: `http://127.0.0.2:${port}`, seen, close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }) };
}
