import { sha256 } from './checksum';
import requirements from '../../../../requirements.txt?raw';
import constraints from '../../../../constraints-python311.txt?raw';
import backendRequirements from '../../../backend/requirements.txt?raw';
import { stringify } from 'yaml';
import type { GraphJson } from '@/types/graph';
import { snapshot, modelConfig, expConfig, resources, validateLocal } from './local';
import { apiBase, localMode } from './mode';
import { rt } from './messages';

// Credentials are attached only when downloading, never to previews or graph state.
export function bundleFilesWithCredentials(files: Record<string, string>, token: string): Record<string, string> {
  token = token.trim();
  if (!token) return files;
  if (!/^hf_[A-Za-z0-9]{8,256}$/.test(token)) throw new Error(rt('invalidToken'));
  const credentials = JSON.stringify({ hf_token: token });
  const manifest = JSON.parse(files['manifest.json']);
  manifest.files['credentials.json'] = sha256(credentials);
  return { ...files, 'credentials.json': credentials, 'manifest.json': JSON.stringify(manifest, null, 2) };
}

export function safeFolder(folder: string) {
  if (!/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(folder)) throw new Error(rt('path'));
  return folder;
}
export async function buildBundle(g: GraphJson, folder: string) {
  safeFolder(folder);
  let model, exp, data, embed, plan, revision;
  if (localMode) {
    const s = await snapshot();
    if (!validateLocal(g, s).valid) throw new Error(rt('invalid'));
    model = modelConfig(g, s); exp = expConfig(g);
    ({ data, embed, plan } = resources(g, s)); revision = s.revision;
  } else {
    const response = await fetch(`${apiBase}/graph/export`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(g) });
    if (!response.ok) throw new Error(`${rt('error')}: ${await response.text()}`);
    ({ model, exp, data, embed, plan, revision } = await response.json());
  }
  const path = `config/exported/${folder}`;
  const autoCuda = `"$(python -c 'from studio.backend.executor.device import auto_device_index; print(auto_device_index())')"`;
  const cuda = g.train.device === 'auto' ? autoCuda : g.train.device === 'cpu' ? '-1' : String(g.train.cuda_index ?? 0);
  const modelName = plan.external_hf ? 'prepared-model.yaml' : 'model.yaml';
  const commands = `python -m studio.backend.executor.provision ${path}/prepare.json\n\npython trainer.py \\\n  --model ${path}/${modelName} \\\n  --exp ${path}/exp.yaml \\\n  --data ${path}/data.yaml \\\n  --embed ${path}/embed.yaml \\\n  --cuda ${cuda} \\\n  --seed ${g.train.seed}\n`;
  const files: Record<string, string> = {
    'model.yaml': stringify(model), 'exp.yaml': stringify(exp), 'data.yaml': stringify(data), 'embed.yaml': stringify(embed),
    'prepare.json': JSON.stringify(plan, null, 2), 'graph.json': JSON.stringify(g, null, 2),
    'README.txt': `${rt('version')}: ${revision}\n\n${rt('requirements')}\n\n${rt('folder')}: ${path}\n${rt('prepare')}\n\n${commands}`,
  };
  if (Object.values(files).slice(0, 4).some(text => text.includes('${') || text.includes('$$import'))) throw new Error(rt('imports'));
  files['manifest.json'] = JSON.stringify({
    format_version: 1, revision,
    files: Object.fromEntries(['model.yaml', 'exp.yaml', 'data.yaml', 'embed.yaml', 'prepare.json', 'graph.json'].map(name => [name, sha256(files[name])])),
    dependencies: { 'requirements.txt': sha256(requirements), 'constraints-python311.txt': sha256(constraints), 'studio/backend/requirements.txt': sha256(backendRequirements) },
    runtime: { python: '3.11', torch: '2.9.1', device: g.train.device, cuda_index: g.train.cuda_index, seed: g.train.seed },
  }, null, 2);
  return { files, commands, folder: path, revision };
}
