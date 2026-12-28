import { useEffect, useState } from 'react';
import type { LibraryItem } from '../../shared/types';
import { act, engine, get, openProject, question, set, shell, use } from '../store';
import { Btn, Empty, Head, Tag, when } from '../ui';

export function Library() {
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const load = async () => { const r = await act(() => engine.library()); setItems(r?.value ?? []); };
  useEffect(() => { void load(); }, []);
  const settings = use((s) => s.settings);
  const create = async () => {
    const name = await question({ title: 'New project', body: 'One project holds one book and its screenplay.', input: { label: 'Project name', required: true }, confirm: 'Create project' });
    if (name === null) return;
    const r = await act(() => engine.createProject(name));
    if (r) await openProject(r.value, 'import');
  };
  const example = async () => {
    const r = await act(() => engine.openExample());
    if (r) await openProject(r.value);
  };
  const file = async () => {
    const f = await act(() => shell.chooseProjectFile());
    if (!f?.value) return;
    const r = await act(() => engine.openProjectFile(f.value!));
    if (r) await openProject(r.value);
  };
  return (
    <>
      <Head title="Project library" note={settings ? `Kept on this computer in ${settings.settings.projectsRoot}` : ''}>
        <Btn testid="open-file" onClick={file}>Open a project file</Btn>
        <Btn testid="example" onClick={example}>Open the example</Btn>
        <Btn kind="primary" testid="new-project" onClick={create}>New project</Btn>
      </Head>
      <div className="pad">
        {items && !items.length && (
          <Empty title="Start with a book" action={<Btn kind="primary" onClick={create}>New project</Btn>}>
            Create a project and import an EPUB, Word, text or PDF file. To see where the work leads first, open the example, a short film adapted from an Ambrose Bierce story.
          </Empty>
        )}
        <ul className="shelf">
          {items?.map((p) => (
            <li key={p.dir}>
              <button type="button" className="card" disabled={!!p.broken} onClick={() => openProject(p.id)}>
                <strong>{p.name}</strong>
                <span className="muted">{p.broken ?? (p.title ? `${p.title}${p.author ? ` by ${p.author}` : ''}` : 'No book yet')}</span>
                <span className="stages" aria-hidden="true">{p.stages.map((s) => <i key={s.key} className={`dot ${s.state}`} title={`${s.label}: ${s.detail}`} />)}</span>
                <span className="row between"><Tag tone={p.broken ? 'red' : p.complete ? 'green' : 'ink'}>{p.headline}</Tag><span className="hint">{when(p.updatedAt)}</span></span>
              </button>
              <Btn
                small kind="quiet"
                onClick={async () => {
                  const r = await act(() => shell.trashProject(p.id, p.name));
                  if (!r?.value) return;
                  if (get().snap?.meta.id === p.id) set({ snap: null });
                  await load();
                }}
              >Delete</Btn>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
