import { useState } from 'react';
import { act, busyWhy, engine, go, launch, notify, question, runLocal, set, shell, useSnap } from '../store';
import { Btn, count, Head, plural, Tag, usePlace } from '../ui';

const OK = /\.(epub|docx|txt|pdf)$/i;

export function ImportView() {
  const s = useSnap();
  const place = usePlace();
  const [over, setOver] = useState(false);
  const id = s.meta.id;
  const b = s.book;
  const busy = busyWhy(s);
  const read = s.records.units.some((u) => u.readAt);
  const replaceWhy = busy ?? (read ? 'This book has already been read. Create a new project for a different book, so the two never mix.' : undefined);
  const open = s.issues.filter((i) => !i.resolution);
  const settled = s.issues.filter((i) => i.resolution);
  const scans = (b?.imagePages.length ?? 0) - (b?.ocrPages.length ?? 0);
  const start = async (file: string | null) => {
    if (!file) return;
    if (!OK.test(file)) return notify('error', 'That kind of file cannot be imported.', 'Use an EPUB, a Word file (.docx), a text file or a PDF.');
    if (b && (await question({ title: 'Replace the imported book?', body: `"${b.title}" will be replaced by the new file. Corrections you made to its text are lost.`, confirm: 'Replace', danger: true })) === null) return;
    await runLocal('ingest', { file });
  };
  const choose = async () => { const r = await act(() => shell.chooseBook()); if (r) await start(r.value); };
  const settle = async (iid: string, blocking: boolean) => {
    const note = await question({ title: blocking ? 'Accept this problem?' : 'Mark as checked?', body: blocking ? 'Look at the passage first. The book will be treated as whole from here on, and your reason goes into the report of outstanding issues.' : 'Your note goes into the report.', input: { label: blocking ? 'Why this is acceptable' : 'Note (optional)', required: blocking, long: true }, confirm: blocking ? 'Accept' : 'Mark as checked' });
    if (note !== null) await act(() => engine.resolveIssue(id, iid, note));
  };
  return (
    <>
      <Head title="Book import" note="The file is copied into the project folder and stays on this computer until you start AI work.">
        {b && <Btn why={replaceWhy} onClick={choose}>Replace book</Btn>}
        {b && s.status.stages.find((x) => x.key === 'reading')?.state !== 'done' && <Btn onClick={() => launch('read')} why={busy ?? (open.some((i) => i.severity === 'blocking') ? 'Settle the problems listed on this page first.' : undefined)}>Only read the book</Btn>}
        {b && s.status.stages.find((x) => x.key === 'reading')?.state !== 'done' && <Btn kind="primary" testid="start" why={busy ?? (open.some((i) => i.severity === 'blocking') ? 'Settle the problems listed on this page first. The book is not read as though it were whole while they are open.' : undefined)} onClick={() => launch('prepare')}>Start the adaptation</Btn>}
      </Head>
      <div
        className={`pad${over ? ' over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (replaceWhy) notify('why', replaceWhy); else if (f) void start(window.desktop.pathOf(f)); }}
      >
        {!b && (
          <div className="drop">
            <h2>Drop a book here</h2>
            <p>EPUB, Word (.docx), text or PDF. Scanned PDFs are recognized and can be turned into text on this computer.</p>
            <Btn kind="primary" why={busy} testid="choose-book" onClick={choose}>Choose a file</Btn>
          </div>
        )}
        {b && (
          <>
            <section className="facts">
              <div><strong>{b.title}</strong><span>{b.author || 'Author not found'} <Btn small kind="quiet" why={busy} onClick={async () => { const title = await question({ title: 'Book title', input: { label: 'Title', value: b.title, required: true }, confirm: 'Next' }); if (title === null) return; const author = await question({ title: 'Author', input: { label: 'Author', value: b.author }, confirm: 'Save' }); if (author !== null) await act(() => engine.setBookDetails(id, { title, author })); }}>Edit</Btn></span></div>
              <div><strong>{count(b.words)}</strong><span>words of story</span></div>
              <div><strong>{b.chapters.filter((c) => !c.excluded).length}</strong><span>sections, {b.chapters.filter((c) => c.excluded).length} left out</span></div>
              {b.pageCount && <div><strong>{b.pageCount}</strong><span>pages{b.imagePages.length ? `, ${b.imagePages.length} scanned` : ''}</span></div>}
              <div><strong>{b.format.toUpperCase()}</strong><span title={b.fileName}>{b.fileName}</span></div>
            </section>
            {scans > 0 && (
              <section className="callout amber row between">
                <p><strong>{plural(scans, 'page')} {scans === 1 ? 'is a picture' : 'are pictures'} of text.</strong> Text recognition runs on this computer and marks the words it is unsure of. It reads English.</p>
                <Btn kind="primary" why={replaceWhy} onClick={() => runLocal('ocr')}>Recognize scanned pages</Btn>
              </section>
            )}
            <h2>Checks</h2>
            {!open.length && <p>{settled.length ? 'Nothing is left to settle.' : 'No gaps, repeated passages or cut-off text were found.'} <span className="muted">The checks look for missing chapters and pages, unreadable text, repeats and sudden endings. They cannot notice a passage that is missing without a trace.</span></p>}
            <ul className="issues">
              {[...open].sort((x, y) => x.severity.localeCompare(y.severity)).map((i) => (
                <li key={i.id} className={i.severity}>
                  <div>
                    <Tag tone={i.severity === 'blocking' ? 'red' : 'amber'}>{i.severity === 'blocking' ? 'Must be settled' : 'Worth a look'}</Tag> {i.message}
                    <div className="row">{i.pids.slice(0, 6).map((p) => <button key={p} type="button" className="link" onClick={() => set({ peek: p })}>{place(p)}</button>)}</div>
                  </div>
                  <Btn small why={busy} onClick={() => settle(i.id, i.severity === 'blocking')}>{i.severity === 'blocking' ? 'Accept with a reason' : 'Mark as checked'}</Btn>
                </li>
              ))}
              {settled.map((i) => (
                <li key={i.id} className="settled"><div><Tag tone="green">Settled</Tag> {i.message}{i.resolution!.note && <p className="hint">{i.resolution!.note}</p>}</div><Btn small kind="quiet" why={busy} onClick={() => act(() => engine.resolveIssue(id, i.id, null))}>Reopen</Btn></li>
              ))}
            </ul>
            <h2>Sections</h2>
            <table>
              <thead><tr><th>Section</th><th className="num">Paragraphs</th><th className="num">Words</th><th>Reading</th><th>In the story</th></tr></thead>
              <tbody>
                {b.chapters.map((c) => (
                  <tr key={c.id} className={c.excluded ? 'out' : ''}>
                    <td><button type="button" className="link" onClick={() => go('reader', { pid: `${c.id}.p0001` })}>{c.title}</button></td>
                    <td className="num">{count(c.count)}</td><td className="num">{count(c.words)}</td>
                    <td>{c.excluded ? c.excludeReason : s.derived.readChapters[c.id] === 1 ? 'Read' : s.derived.readChapters[c.id] ? `${Math.floor(s.derived.readChapters[c.id] * 100)}% read` : 'Not read'}</td>
                    <td><Btn small kind="quiet" why={busy} onClick={() => act(() => engine.setIncluded(id, c.id, !!c.excluded))}>{c.excluded ? 'Include' : 'Leave out'}</Btn></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </>
  );
}
