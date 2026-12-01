import type { GraphJson } from '@/types/graph';
import type { buildBundle } from './bundle';
import { tr } from '@/i18n';
export interface RunOptions { project: string; archive: string; profile?: 'training' | 'studio' | 'existing' }
export const shellQuote = (value: string) => "'" + value.replace(/'/g, "'\\''") + "'";
export const shellPath = (value: string) => value.startsWith('~/') ? '"$HOME"/' + shellQuote(value.slice(2)) : shellQuote(value);
export function serverPath(value: string): boolean {
  const path = value.startsWith('~/') ? value.slice(1) : value;
  return path.startsWith('/') && value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value)
    && path.split('/').filter(Boolean).length > 0 && !path.split('/').some(p => p === '.' || p === '..');
}
export function makeRunGuide(bundle: Awaited<ReturnType<typeof buildBundle>>, graph: GraphJson, options: RunOptions) {
  if (!serverPath(options.project) || !serverPath(options.archive)) throw new Error(tr('guide.pathError'));
  const project = options.project.replace(/\/+$/, '');
  const directory = options.archive.slice(0, options.archive.lastIndexOf('/')) || '/';
  const script = `${directory}/legoizer-launch.sh`.replace(/^\/\//, '/');
  const entry = `bash ${shellPath(script)}`;
  const location = `--project ${shellPath(project)}`;
  const inputs = `${location} --bundle ${shellPath(options.archive)}`;
  const flavor = graph.train.device === 'cpu' ? 'cpu' : graph.train.device === 'cuda' ? 'cu128' : 'auto';
  const url = `https://raw.githubusercontent.com/zhhaon/Legoizer/main/studio/scripts/launch.sh`;
  const download = `curl --fail --location --retry 2 --output ${shellPath(script)} ${shellQuote(url)}`;
  const existing = options.profile === 'existing';
  const runner = `cd ${shellPath(project)} && .venv/bin/python -m studio.backend.executor.job`;
  const install = existing ? '' : `${download} && \\\n${entry} install ${location} --profile ${options.profile || 'training'} --torch ${flavor}`;
  const train = existing ? `${runner} train --bundle ${shellPath(options.archive)}` : `${entry} train ${inputs}`;
  const commands = (install ? `${install} && \\\n${train}` : train) + '\n';
  const manage = ['status', 'logs', 'cancel', 'result'].map(action => `${existing ? runner : entry} ${action} ${existing ? '' : location + ' '}RUN_ID${action === 'logs' ? ' --follow' : ''}`).join('\n');
  const guide = `# ${tr('guide.title')}\n\n${tr(existing ? 'guide.existingIntro' : 'guide.offlineIntro')}\n\n${tr('guide.downloadHelp')}\n\n` +
    (existing ? '' : `## ${tr('guide.install')}\n\n\`\`\`bash\n${install}\n\`\`\`\n\n`) +
    `## ${tr(existing ? 'guide.trainExisting' : 'guide.train')}\n\n\`\`\`bash\n${train}\n\`\`\`\n\n` +
    `${tr('guide.manageHelp')}\n\n\`\`\`bash\n${manage}\n\`\`\`\n\n${tr('guide.resources')}\n`;
  return { install, train, manage, commands, files: { ...bundle.files, 'RUN_GUIDE.md': guide, 'commands.txt': commands, 'README.txt': guide } as Record<string, string> };
}
