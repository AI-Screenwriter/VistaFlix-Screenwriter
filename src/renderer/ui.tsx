import { type CSSProperties, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { BASIS_LABEL } from '../shared/labels';
import type { Basis, SourceRef } from '../shared/types';
import { dismiss, notify, set, use, useSnap } from './store';

/** A button that cannot be used stays clickable and says why. */
export function Btn({ children, onClick, why, kind = 'plain', small, title, testid, pressed }: {
  children: ReactNode; onClick(): unknown; why?: string | false | null; kind?: 'primary' | 'plain' | 'quiet' | 'danger'; small?: boolean; title?: string; testid?: string; pressed?: boolean;
}) {
  const [working, setWorking] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  return (
    <button
      type="button" className={`btn ${kind}${small ? ' small' : ''}`} aria-disabled={!!why || working} aria-pressed={pressed} title={why || title} data-testid={testid}
      onClick={async () => {
        if (working) return;
        if (why) return notify('why', why);
        setWorking(true);
        try { await onClick(); } finally { if (alive.current) setWorking(false); }
      }}
    >{children}</button>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children(id: string): ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}
export function Text({ label, value, onChange, hint, long, type = 'text', placeholder, disabled, testid }: { label: string; value: string; onChange(v: string): void; hint?: string; long?: boolean; type?: string; placeholder?: string; disabled?: boolean; testid?: string }) {
  return (
    <Field label={label} hint={hint}>
      {(id) => (long
        ? <textarea id={id} value={value} disabled={disabled} placeholder={placeholder} data-testid={testid} onChange={(e) => onChange(e.target.value)} />
        : <input id={id} type={type} value={value} disabled={disabled} placeholder={placeholder} data-testid={testid} onChange={(e) => onChange(e.target.value)} />)}
    </Field>
  );
}
export function Pick<T extends string>({ label, value, onChange, options, hint }: { label: string; value: T; onChange(v: T): void; options: readonly { value: T; label: string }[]; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      {(id) => <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>}
    </Field>
  );
}
export function Check({ checked, onChange, children, why, testid }: { checked: boolean; onChange(v: boolean): void; children: ReactNode; why?: string; testid?: string }) {
  return (
    <label className="check" title={why}>
      <input type="checkbox" checked={checked} data-testid={testid} aria-disabled={!!why} onChange={(e) => (why ? notify('why', why) : onChange(e.target.checked))} />
      <span>{children}</span>
    </label>
  );
}

export function Tabs<T extends string>({ value, onChange, tabs, label }: { value: T; onChange(v: T): void; tabs: { key: T; label: string; count?: number }[]; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div
      className="tabs" role="tablist" aria-label={label} ref={ref}
      onKeyDown={(e) => {
        const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!d) return;
        const i = (tabs.findIndex((t) => t.key === value) + d + tabs.length) % tabs.length;
        onChange(tabs[i].key);
        (ref.current?.children[i] as HTMLElement | undefined)?.focus();
      }}
    >
      {tabs.map((t) => (
        <button key={t.key} type="button" role="tab" aria-selected={t.key === value} tabIndex={t.key === value ? 0 : -1} onClick={() => onChange(t.key)}>
          {t.label}{t.count ? <span className="count">{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export const Tag = ({ children, tone = 'ink', title }: { children: ReactNode; tone?: 'ink' | 'blue' | 'amber' | 'red' | 'green'; title?: string }) => <span className={`tag ${tone}`} title={title}>{children}</span>;
const BASIS_TONE = { explicit: 'ink', interpretation: 'blue', uncertain: 'amber', conflicting: 'red', proposal: 'green' } as const;
export const BasisTag = ({ basis }: { basis: Basis }) => <Tag tone={BASIS_TONE[basis]}>{BASIS_LABEL[basis]}</Tag>;

export const Empty = ({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) => (
  <div className="empty"><h2>{title}</h2>{children && <p>{children}</p>}{action}</div>
);

export function Head({ title, note, children }: { title: string; note?: ReactNode; children?: ReactNode }) {
  return (
    <header className="head">
      <div><h1>{title}</h1>{note && <p>{note}</p>}</div>
      <div className="row">{children}</div>
    </header>
  );
}

export const Row = ({ k, children }: { k: string; children: ReactNode }) => (children ? <div className="kv"><dt>{k}</dt><dd>{children}</dd></div> : null);

/** "Chapter 3, ¶12" for a paragraph id such as c03.p0012. */
export function usePlace() {
  const chapters = useSnap().book?.chapters;
  return (pid: string) => {
    const [c, p] = pid.split('.p');
    const t = chapters?.find((x) => x.id === c)?.title ?? c;
    return `${t.length > 26 ? `${t.slice(0, 25)}…` : t}, ¶${Number(p)}`;
  };
}
export function Refs({ refs }: { refs: SourceRef[] }) {
  const place = usePlace();
  if (!refs.length) return <p className="hint">No passage from the book is attached.</p>;
  return (
    <ul className="refs">
      {refs.map((r, i) => (
        <li key={`${r.pid}${i}`}>
          <button type="button" className="ref" onClick={() => set({ peek: r.pid })} title={`Show ${r.pid} in the book`}>
            <q>{r.quote}</q>
            <span>{place(r.pid)}{!r.verified && <Tag tone="amber" title="The app could not find these exact words in that paragraph.">Not verified</Tag>}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Passages typed by hand: the paragraph id, a bar, then the exact words, one per line. */
export const refLines = (refs: SourceRef[]) => refs.map((r) => `${r.pid} | ${r.quote}`).join('\n');
export const parseRefs = (t: string): SourceRef[] => t.split('\n').filter((l) => l.trim()).map((l) => { const [pid, ...q] = l.split('|'); return { pid: pid.trim(), quote: q.join('|').trim(), verified: false }; });
export const refProblem = (refs: SourceRef[]) => (refs.some((r) => !/^c\d+\.p\d+$/.test(r.pid) || !r.quote) ? 'A passage line is not in the form "c03.p0012 | the exact words".' : undefined);
export const RefsInput = ({ value, onChange }: { value: string; onChange(v: string): void }) => (
  <Text label="Passages from the book" long value={value} onChange={onChange} hint="One per line: the paragraph id shown in the source reader, a bar, then the exact words. For example c03.p0012 | the exact words. The app checks each quotation." />
);

export function Dialog({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose(): void; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'wide' : ''} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <h2>{title}</h2>
      {children}
    </dialog>
  );
}

export function QuestionDialog() {
  const q = use((s) => s.question);
  return q ? <Ask key={q.title} q={q} /> : null;
}
function Ask({ q }: { q: NonNullable<ReturnType<typeof useQuestion>> }) {
  const [v, setV] = useState(q.input?.value ?? '');
  const ok = () => q.done(v);
  return (
    <Dialog title={q.title} onClose={() => q.done(null)}>
      <form onSubmit={(e) => { e.preventDefault(); if (!q.input?.required || v.trim()) ok(); }}>
        {q.body && <p>{q.body}</p>}
        {q.input && <Text label={q.input.label} value={v} onChange={setV} long={q.input.long} testid="question-input" />}
        <div className="row end">
          <Btn onClick={() => q.done(null)}>{q.cancel ?? 'Cancel'}</Btn>
          <Btn kind={q.danger ? 'danger' : 'primary'} testid="question-ok" why={q.input?.required && !v.trim() ? `Fill in "${q.input.label}" first.` : undefined} onClick={ok}>{q.confirm}</Btn>
        </div>
      </form>
    </Dialog>
  );
}
const useQuestion = () => use((s) => s.question);

export function Notices() {
  const list = use((s) => s.notices);
  return (
    <div className="notices" popover="manual" ref={(el) => { if (el) { if (el.matches(':popover-open')) el.hidePopover(); if (list.length) el.showPopover(); } }}>
      {list.map((n) => (
        <div key={n.id} className={`notice ${n.kind}`} role={n.kind === 'error' ? 'alert' : 'status'}>
          <div><strong>{n.text}</strong>{n.help && <p>{n.help}</p>}</div>
          <button type="button" className="x" aria-label="Dismiss message" onClick={() => dismiss(n.id)}>×</button>
        </div>
      ))}
    </div>
  );
}

/** The film to scale: each scene as wide as it is long. */
export function Strip({ scenes, selected, onSelect }: { scenes: { id: string; heading: string; minutes: number; group: string; mark?: 'pending' | 'behind' | 'missing' }[]; selected?: string; onSelect(id: string): void }) {
  const groups = [...new Set(scenes.map((s) => s.group))];
  const total = scenes.reduce((n, s) => n + s.minutes, 0);
  return (
    <div className="strip-wrap">
      <div className="strip" role="group" aria-label="Scenes to scale">
        {scenes.map((s) => (
          <button
            key={s.id} type="button" aria-current={s.id === selected} className={`${groups.indexOf(s.group) % 2 ? 'odd' : ''} ${s.mark ?? ''}`} style={{ flexGrow: Math.max(0.15, s.minutes) } as CSSProperties}
            title={`${s.id}  ${s.heading}  ${s.minutes} min`} aria-label={`${s.id} ${s.heading}, ${s.minutes} minutes`} onClick={() => onSelect(s.id)}
          />
        ))}
      </div>
      <p className="hint">{scenes.length} {scenes.length === 1 ? 'scene' : 'scenes'}, {Math.round(total * 10) / 10} minutes planned. Each block is as wide as its scene is long.</p>
    </div>
  );
}

export const money = (n: number) => (n > 0 && n < 0.01 ? 'under $0.01' : `$${n.toFixed(2)}`);
export const count = (n: number) => n.toLocaleString('en-US');
export const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;
export const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export function clock(ms: number) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)}:` : ''}${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
