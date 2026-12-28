import { useEffect, useState } from 'react';
import type { AppSettings, ProviderSettings } from '../../shared/types';
import { act, engine, markUnsaved, question, reloadSettings, set, shell, use } from '../store';
import { Btn, Field, Head, Pick, Text } from '../ui';

export function SettingsView() {
  const st = use((s) => s.settings);
  const [info, setInfo] = useState<{ version: string; dataDir: string } | null>(null);
  useEffect(() => { void act(() => shell.info()).then((r) => r && setInfo(r.value)); }, []);
  return st ? <Form key={JSON.stringify(st)} st={st} info={info} /> : null;
}

function Form({ st, info }: { st: NonNullable<ReturnType<typeof useSt>>; info: { version: string; dataDir: string } | null }) {
  const [a, setA] = useState<AppSettings>(structuredClone(st.settings));
  const [key, setKey] = useState('');
  const [test, setTest] = useState('');
  const p = a.provider;
  const changed = JSON.stringify(a) !== JSON.stringify(st.settings);
  useEffect(() => { markUnsaved('settings', changed); return () => markUnsaved('settings', false); }, [changed]);
  const up = (x: Partial<ProviderSettings>) => setA({ ...a, provider: { ...p, ...x } });
  const num = (v: string) => (v.trim() === '' ? null : Number(v));
  const host = (() => { try { return new URL(p.baseUrl).host; } catch { return 'the address below'; } })();
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(host);
  const model = st.models.find((m) => m.id === p.model);
  const save = async () => { const r = await act(() => engine.saveSettings(a), 'Settings saved'); if (r) { markUnsaved('settings', false); set({ settings: r.value }); } };
  return (
    <>
      <Head title="Settings" note={info ? `Version ${info.version}` : ''}><Btn kind="primary" testid="save-settings" why={changed ? undefined : 'Nothing has changed.'} onClick={save}>Save settings</Btn></Head>
      <div className="pad cols scroll">
        <div>
          <h2>AI service</h2>
          <Pick<ProviderSettings['kind']> label="Service" value={p.kind} onChange={(kind) => up(kind === 'anthropic' ? { kind, baseUrl: 'https://api.anthropic.com', model: st.models[0].id, contextTokens: 1_000_000, maxOutputTokens: 64_000, priceInput: st.models[0].input, priceOutput: st.models[0].output, priceCachedInput: st.models[0].cached } : { kind, baseUrl: 'http://localhost:11434/v1', model: '', contextTokens: 128_000, maxOutputTokens: 16_000, priceInput: null, priceOutput: null, priceCachedInput: null })} options={[{ value: 'anthropic', label: 'Anthropic (Claude)' }, { value: 'openai-compatible', label: 'Another service, or a model on this computer' }]} />
          {p.kind === 'anthropic' ? (
            <Pick label="Model" value={model ? p.model : 'other'} hint={model?.note} onChange={(v) => { const m = st.models.find((x) => x.id === v); up(m ? { model: m.id, priceInput: m.input, priceOutput: m.output, priceCachedInput: m.cached } : { model: '', priceInput: null, priceOutput: null, priceCachedInput: null }); }} options={[...st.models.map((m) => ({ value: m.id as string, label: `${m.name}, $${m.input} in and $${m.output} out per million tokens` })), { value: 'other', label: 'Another model' }]} />
          ) : null}
          {(p.kind !== 'anthropic' || !model) && <Text label="Model name" value={p.model} onChange={(v) => up({ model: v.trim() })} hint="Exactly as the service names it." />}
          {p.kind !== 'anthropic' && <Text label="Address" value={p.baseUrl} testid="base-url" onChange={(v) => up({ baseUrl: v.trim() })} hint="The address of a service that accepts the chat completions format, such as Ollama or LM Studio. It must be https unless it runs on this computer." />}
          <Pick<ProviderSettings['effort']> label="Effort" value={p.effort} onChange={(effort) => up({ effort })} hint="How long the model thinks. Higher costs more and reads more closely. Services that do not support it ignore it." options={[{ value: 'high', label: 'High' }, { value: 'medium', label: 'Medium' }, { value: 'low', label: 'Low' }]} />
          <details>
            <summary>Limits and prices</summary>
            <div className="grid2">
              <Text label="Context size in tokens" type="number" value={String(p.contextTokens)} onChange={(v) => up({ contextTokens: Number(v) })} />
              <Text label="Longest answer in tokens" type="number" value={String(p.maxOutputTokens)} onChange={(v) => up({ maxOutputTokens: Number(v) })} />
              <Text label="Input price per million" type="number" value={p.priceInput === null ? '' : String(p.priceInput)} onChange={(v) => up({ priceInput: num(v) })} />
              <Text label="Output price per million" type="number" value={p.priceOutput === null ? '' : String(p.priceOutput)} onChange={(v) => up({ priceOutput: num(v) })} />
              <Text label="Cached input price per million" type="number" value={p.priceCachedInput === null ? '' : String(p.priceCachedInput)} onChange={(v) => up({ priceCachedInput: num(v) })} />
            </div>
            <p className="hint">Prices are in US dollars. They drive the estimates and the spending limit. Check them against the service's own price list.</p>
          </details>
          <h2>API key</h2>
          {changed ? <p className="muted">Save the settings above before you change the key or test it.</p> : (
            <>
              <p>{st.hasKey ? 'A key is saved, encrypted by Windows for your account on this computer.' : local ? 'A model on this computer usually needs no key.' : 'No key is saved.'}</p>
              <Field label={st.hasKey ? 'Replace the key' : 'Paste your key'} hint="It is never written to logs, exports or project folders. Choosing another service removes it.">{(id) => <input id={id} type="password" autoComplete="off" data-testid="key" value={key} onChange={(e) => setKey(e.target.value)} />}</Field>
              <div className="row">
                <Btn testid="save-key" why={!st.canStoreKey ? 'Windows cannot encrypt the key right now, so the app will not store it.' : !key.trim() ? 'Paste a key first.' : undefined} onClick={async () => { if (await act(() => engine.setKey(key), 'Key saved')) { setKey(''); await reloadSettings(); } }}>Save key</Btn>
                <Btn why={st.hasKey ? undefined : 'No key is saved.'} onClick={async () => { if ((await question({ title: 'Remove the saved key?', confirm: 'Remove', danger: true })) !== null && (await act(() => engine.clearKey(), 'Key removed'))) await reloadSettings(); }}>Remove key</Btn>
                <Btn testid="test" why={!st.hasKey && !local ? 'Save a key first.' : undefined} onClick={async () => { setTest('Testing'); const r = await act(() => engine.testConnection()); setTest(r?.value ?? ''); }}>Test the connection</Btn>
              </div>
              {test && <p role="status">{test}</p>}
              {p.kind === 'anthropic' && <p className="row"><Btn small kind="quiet" onClick={() => act(() => shell.openLink('anthropic-keys'))}>Get an Anthropic key in your browser</Btn><Btn small kind="quiet" onClick={() => act(() => shell.openLink('anthropic-pricing'))}>See current prices</Btn></p>}
            </>
          )}
        </div>
        <div>
          <h2>What leaves this computer</h2>
          <p>{local ? 'With these settings, nothing. The model runs here.' : <>When you start AI work, text from your book and the notes and scenes made from it go to <strong>{host}</strong> and nowhere else. Each start shows what is sent and asks once per project.</>}</p>
          <p>Importing, text recognition, editing and exporting all happen on this computer. The app collects no usage data.</p>
          {p.kind === 'anthropic' && <p className="muted">Anthropic may keep requests for up to 30 days, and Claude Opus 5.6 and Fable 5.2 require that. If the chosen model declines a passage, the service may answer with another Claude model instead.</p>}
          <h2>Projects</h2>
          <Field label="Projects folder" hint="Existing projects are not moved. Those left in the old folder no longer show in the library until you move them.">{(id) => <div className="row"><input id={id} readOnly value={a.projectsRoot} /><Btn onClick={async () => { const r = await act(() => shell.chooseFolder(a.projectsRoot)); if (r?.value) setA({ ...a, projectsRoot: r.value }); }}>Change</Btn></div>}</Field>
          <div className="grid2">
            <Text label="Spending limit for new projects, US$" type="number" value={String(a.defaultSpendLimit)} onChange={(v) => setA({ ...a, defaultSpendLimit: Math.max(0, Number(v)) })} hint="0 means no limit." />
            <Text label="Backups to keep per project" type="number" value={String(a.backupsToKeep)} onChange={(v) => setA({ ...a, backupsToKeep: Math.max(1, Math.round(Number(v))) })} />
          </div>
          <Pick<AppSettings['theme']> label="Appearance" value={a.theme} onChange={(theme) => setA({ ...a, theme })} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'Same as Windows' }]} />
          {info && <p className="hint">Settings are kept in {info.dataDir}</p>}
        </div>
      </div>
    </>
  );
}
const useSt = () => use((s) => s.settings);
