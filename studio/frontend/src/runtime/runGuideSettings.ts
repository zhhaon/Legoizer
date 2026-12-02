import type { RunOptions } from './runGuide';

export interface RunGuideSettings {
  project: string;
  archive: string;
  folder: string;
  profile: NonNullable<RunOptions['profile']>;
}

const storageKey = 'studio-run-guide-settings';
const defaults: RunGuideSettings = {
  project: '~/legoizer',
  archive: '~/legoizer-export.zip',
  folder: 'my_model',
  profile: 'training',
};

export function loadRunGuideSettings(): RunGuideSettings {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      const value = saved as Record<string, unknown>;
      return {
        project: typeof value.project === 'string' ? value.project : defaults.project,
        archive: typeof value.archive === 'string' ? value.archive : defaults.archive,
        folder: typeof value.folder === 'string' ? value.folder : defaults.folder,
        profile: value.profile === 'training' || value.profile === 'studio' || value.profile === 'existing'
          ? value.profile : defaults.profile,
      };
    }
  } catch { /* Storage is optional; keep the dialog usable. */ }
  return { ...defaults };
}

export function saveRunGuideSettings(settings: RunGuideSettings): void {
  try { localStorage.setItem(storageKey, JSON.stringify(settings)); }
  catch { /* The mounted parent still preserves settings when storage is unavailable. */ }
}
