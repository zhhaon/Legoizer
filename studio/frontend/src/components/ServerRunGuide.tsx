import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { zipSync, strToU8 } from 'fflate';
import { useStudio } from '@/store/graphStore';
import { useLocale, tr } from '@/i18n';
import { rt } from '@/runtime/messages';
import { copyText } from '@/utils/clipboard';
import { downloadText } from '@/api/client';
import { useTrainingCredentials } from '@/components/TrainingCredentials';
import { buildBundle, bundleFilesWithCredentials } from '@/runtime/bundle';
import { makeRunGuide, serverPath } from '@/runtime/runGuide';
import { loadRunGuideSettings, saveRunGuideSettings, type RunGuideSettings } from '@/runtime/runGuideSettings';

export function ServerRunGuide() {
  const open = useStudio(s => s.runGuideOpen);
  const [settings, setSettings] = useState(loadRunGuideSettings);
  useEffect(() => { saveRunGuideSettings(settings); }, [settings]);
  return open ? <GuideDialog settings={settings} setSettings={setSettings} /> : null;
}
function GuideDialog({ settings, setSettings }: {
  settings: RunGuideSettings;
  setSettings: Dispatch<SetStateAction<RunGuideSettings>>;
}) {
  const locale = useLocale();
  const { token } = useTrainingCredentials();
  const graph = useStudio(s => s.graph);
  const { profile, project, archive, folder } = settings;
  const updateSetting = <K extends keyof RunGuideSettings,>(key: K, value: RunGuideSettings[K]) =>
    setSettings(previous => ({ ...previous, [key]: value }));
  const [selected, select] = useState('model.yaml');
  const [base, setBase] = useState<Awaited<ReturnType<typeof buildBundle>> | null>(null);
  const [error, setError] = useState(''), [copyError, setCopyError] = useState('');
  const closeButton = useRef<HTMLButtonElement>(null);
  const identity = JSON.stringify([graph, folder, locale]);
  const [source, setSource] = useState('');
  const close = () => useStudio.setState({ runGuideOpen: false });
  useEffect(() => {
    const active = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    return () => active?.focus();
  }, []);
  useEffect(() => {
    let active = true;
    setError(''); setBase(null);
    void buildBundle(graph, folder).then(result => { if (active) { setBase(result); setSource(identity); } })
      .catch(e => { if (active) setError(String(e)); });
    return () => { active = false; };
  }, [identity]);
  const result = useMemo(() => {
    if (!base || source !== identity || !serverPath(project) || !serverPath(archive)) return null;
    try { return { guide: makeRunGuide(base, graph, { project, archive, profile }), error: '' }; }
    catch (e) { return { guide: null, error: String(e) }; }
  }, [base, source, identity, project, archive, profile]);
  const guide = result?.guide;
  const pathIssue = (project !== '' && !serverPath(project)) || (archive !== '' && !serverPath(archive));
  const copy = async (value: string) => {
    setCopyError('');
    try { await copyText(value); useStudio.getState().toast('success', rt('copied')); }
    catch (e) { setCopyError(String(e)); }
  };
  const download = () => {
    if (!guide || !base) return;
    let files: Record<string, string>;
    try { files = bundleFilesWithCredentials(guide.files, token); setCopyError(''); }
    catch (e) { setCopyError(String(e)); return; }
    const bytes = zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [`${base.folder}/${name}`, strToU8(text)])));
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/zip' }));
    const link = document.createElement('a'); link.href = url; link.download = 'legoizer-export.zip'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const actions: ReadonlyArray<'install' | 'train'> = profile === 'existing' ? ['train'] : ['install', 'train'];
  return createPortal(<div className="modal-backdrop fixed inset-0 z-[100] grid place-items-center p-3" onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="run-guide-title" className="flex max-h-[92vh] w-full max-w-4xl flex-col rounded-xl border border-line bg-surface shadow-xl"
      onKeyDown={e => {
        e.stopPropagation();
        if (e.key === 'Escape') close();
        if (e.key === 'Tab') {
          const nodes = [...e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select, textarea, [tabindex="0"]')];
          const first = nodes[0], last = nodes.at(-1);
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
          if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
        }
      }}>
      <header className="flex shrink-0 items-center justify-between border-b border-line p-3">
        <h2 id="run-guide-title" className="text-lg font-bold">{tr('guide.title')}</h2>
        <button ref={closeButton} type="button" className="tool-btn !h-7 !px-2" aria-label={tr('guide.close')} title={tr('guide.close')} onClick={close}><X size={14} /></button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 text-sm space-y-4">
        <p className="text-muted">{tr(profile === 'existing' ? 'guide.existingIntro' : 'guide.offlineIntro')}</p>
        <details open className="rounded border border-line p-3">
          <summary className="cursor-pointer font-semibold">{tr('guide.settings')}</summary>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <label className="field-label">{tr('guide.project')}<input className="field-input" placeholder="~/legoizer" value={project} onChange={e => updateSetting('project', e.target.value)} /></label>
            <label className="field-label">{tr('guide.archive')}<input className="field-input" placeholder="~/legoizer-export.zip" value={archive} onChange={e => updateSetting('archive', e.target.value)} /></label>
            <label className="field-label">{tr('guide.folder')}<input className="field-input" value={folder} onChange={e => updateSetting('folder', e.target.value)} /></label>
            <label className="field-label">{tr('guide.profile')}<select className="field-input" value={profile} onChange={e => updateSetting('profile', e.target.value as typeof profile)}><option value="training">{tr('guide.trainingOnly')}</option><option value="studio">{tr('guide.fullStudio')}</option><option value="existing">{tr('guide.useExisting')}</option></select></label>
          </div>
          <p className="mt-2 text-muted">{tr(profile === 'existing' ? 'guide.existingHelp' : 'guide.firstHelp')}</p>
        </details>
        {!guide && !error && <p role="status">{base ? tr('guide.pathsNeeded') : tr('guide.loading')}</p>}
        {error && <p role="alert" className="text-red-500">{error}</p>}
        {pathIssue && <p role="alert" className="text-red-500">{tr('guide.pathError')}</p>}
        {result?.error && <p role="alert" className="text-red-500">{result.error}</p>}
        {copyError && <p role="alert" className="text-red-500">{copyError}</p>}
        <article className="space-y-3 rounded border border-line p-3">
          <h3 className="font-bold">{tr('guide.download')}</h3>
          <p className="text-muted">{tr('guide.downloadHelp')}</p>
          {token.trim() && <p role="note" className="text-amber-600">{rt('tokenExport')}</p>}
          <div className="flex flex-wrap gap-2">
            <button className="tool-btn primary" disabled={!guide} onClick={download}>{tr('guide.zip')}</button>
          </div>
        </article>
        {actions.map(action => <article key={action} className="space-y-3 rounded border border-line p-3">
          <div className="flex items-center justify-between gap-2"><h3 className="font-bold">{tr(action === 'train' && profile === 'existing' ? 'guide.trainExisting' : `guide.${action}`)}</h3>
            <button className="tool-btn outline" disabled={!guide} onClick={() => guide && void copy(guide[action])}>{tr('guide.copyStep')}</button></div>
          <p className="text-muted">{tr(action === 'install' ? 'guide.prerequisites' : 'guide.trainHelp')}</p>
          {guide && <pre tabIndex={0} data-testid={`guide-${action}-code`} className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded border border-line p-3">{guide[action]}</pre>}
        </article>)}
        {guide && <details className="rounded border border-line p-3">
          <summary className="cursor-pointer font-semibold">{tr('guide.manage')}</summary>
          <p className="my-2 text-muted">{tr('guide.manageHelp')}</p>
          <pre tabIndex={0} className="overflow-auto whitespace-pre-wrap break-words">{guide.manage}</pre>
        </details>}
        {guide && <details className="rounded border border-line p-3">
          <summary className="cursor-pointer">{tr('guide.files')}</summary>
          <div className="my-2 flex flex-wrap gap-2">
            <select aria-label={tr('guide.files')} className="field-input !w-auto" value={selected} onChange={e => select(e.target.value)}>{Object.keys(guide.files).map(name => <option key={name}>{name}</option>)}</select>
            <button className="tool-btn outline" onClick={() => void copy(guide.files[selected])}>{tr('guide.copyFile')}</button>
            <button className="tool-btn outline" onClick={() => downloadText(selected, guide.files[selected])}>{tr('guide.downloadFile')}</button>
          </div>
          <pre tabIndex={0} className="max-h-64 overflow-auto whitespace-pre-wrap break-words">{guide.files[selected]}</pre>
        </details>}
        <p className="text-muted">{tr('guide.resources')}</p>
      </div>
      <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-line p-3">
        <button className="tool-btn outline" disabled={!guide} onClick={() => guide && void copy(guide.commands)}>{tr(profile === 'existing' ? 'guide.copyTrain' : 'guide.copyAll')}</button>
        <button className="tool-btn primary" onClick={close}>{tr('guide.close')}</button>
      </footer>
    </section>
  </div>, document.body);
}
