import { afterEach, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import launcher from '../../../scripts/launch.sh?raw';
import { makeRunGuide, serverPath, shellPath, shellQuote } from './runGuide';
import { sha256 } from './checksum';
import { emptyGraph } from '@/types/graph';
import { setLocale } from '@/i18n';
const base = { folder: 'config/exported/my_model', commands: '', revision: 'a'.repeat(40), files: {
  'prepare.json': '{"external_hf":false}', 'model.yaml': 'name: test\n',
  'exp.yaml': '', 'data.yaml': '', 'embed.yaml': '', 'graph.json': '{}', 'README.txt': 'old commands',
} };
const options = { project: "/srv/my project's Legoizer", archive: '/tmp/my export.zip' };
afterEach(async () => { await setLocale('en'); });
it('generates safe standalone install and train commands plus task management', () => {
  const graph = emptyGraph(); graph.train.device = 'cuda'; graph.train.cuda_index = 3;
  const result = makeRunGuide(base, graph, options);
  for (const text of [launcher, result.commands, result.install, result.train, result.manage]) {
    expect(spawnSync('bash', ['-n'], { input: text }).status).toBe(0);
  }
  expect(result.install).toContain(`https://raw.githubusercontent.com/zhhaon/Legoizer/main/studio/scripts/launch.sh`);
  expect(result.install).toContain('curl --fail --location --retry 2');
  expect(result.install).toContain('--torch cu128');
  expect(result.install).not.toContain('--revision');
  expect(result.install).not.toContain(base.revision);
  expect(result.install).toContain('--profile training');
  expect(result.train).toContain(shellQuote(options.archive));
  expect(result.train).not.toContain('trainer.py');
  expect(result.commands).toContain('&&');
  expect(result.manage).toContain('--follow');
  expect(result.files['RUN_GUIDE.md']).not.toContain('old commands');
});
it('supports CPU, auto detection and full Studio installation', () => {
  const graph = emptyGraph(); graph.train.device = 'cpu';
  expect(makeRunGuide(base, graph, { ...options, profile: 'studio' }).install).toContain('--profile studio --torch cpu');
  graph.train.device = 'auto';
  expect(makeRunGuide(base, graph, options).install).toContain('--torch auto');
});
it('rejects missing paths and traversal', () => {
  for (const path of ['', '/', '~', '~/', '~someone/project', '~/../project', 'relative', '/srv/../x', '/tmp/x\ncmd', '/tmp/x\0']) expect(serverPath(path)).toBe(false);
  expect(() => makeRunGuide(base, emptyGraph(), { ...options, project: '' })).toThrow();
  expect(makeRunGuide({ ...base, revision: '' }, emptyGraph(), options).install).toContain('/main/studio/scripts/launch.sh');
  expect(() => makeRunGuide(base, emptyGraph(), { project: '/srv/project', archive: '/srv/project/export.zip' })).not.toThrow();
  const evil = "/srv/project'; printf unsafe; '$(echo bad)";
  expect(execFileSync('bash', ['-c', `printf '%s' ${shellQuote(evil)}`], { encoding: 'utf8' })).toBe(evil);
});
it('does not execute a cached launcher or train when GitHub download fails', () => {
  const directory = mkdtempSync(join(tmpdir(), 'legoizer-download-'));
  try {
    mkdirSync(join(directory, 'bin'));
    writeFileSync(join(directory, 'bin', 'curl'), '#!/bin/sh\nexit 22\n', { mode: 0o755 });
    writeFileSync(join(directory, 'legoizer-launch.sh'), '#!/bin/sh\necho LAUNCHER_EXECUTED\n');
    const result = makeRunGuide(base, emptyGraph(), { ...options, archive: join(directory, 'job.zip') });
    const output = spawnSync('bash', ['-c', result.commands], { encoding: 'utf8', env: { ...process.env, PATH: join(directory, 'bin') + ':' + process.env.PATH } });
    expect(output.status).toBe(22);
    expect(output.stdout).not.toContain('LAUNCHER_EXECUTED');
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
it('hashes UTF-8 configuration bytes identically to Python and Node SHA-256', () => {
  for (const input of ['', 'abc', '模型配置\n', 'x'.repeat(10000)]) {
    expect(sha256(input)).toBe(createHash('sha256').update(input).digest('hex'));
  }
});
it('localizes offline guides into Chinese and English', async () => {
  await setLocale('zh-CN'); expect(makeRunGuide(base, emptyGraph(), options).files['RUN_GUIDE.md']).toContain('在服务器运行');
  await setLocale('en'); expect(makeRunGuide(base, emptyGraph(), options).files['RUN_GUIDE.md']).toContain('Run on your server');
});

it('expands home paths on the server without evaluating their contents', () => {
  const options = { project: '~/legoizer', archive: '~/legoizer-export.zip' };
  const graph = emptyGraph(); graph.train.device = 'auto';
  const result = makeRunGuide(base, graph, options);
  expect(serverPath(options.project)).toBe(true);
  expect(result.install).toContain('--project "$HOME"/\'legoizer\'');
  expect(result.install).toContain('--torch auto');
  expect(result.train).toContain('--bundle "$HOME"/\'legoizer-export.zip\'');
  expect(spawnSync('bash', ['-n'], { input: result.commands }).status).toBe(0);
  const literal = "~/a b'$(printf unsafe)";
  expect(execFileSync('bash', ['-c', `printf '%s' ${shellPath(literal)}`], { encoding: 'utf8' })).toBe(process.env.HOME + "/a b'$(printf unsafe)");
  expect(() => makeRunGuide(base, graph, { ...options, archive: '~/legoizer/job.zip' })).not.toThrow();
});

it('reuses the installed Python runner without downloading or installing anything', () => {
  const directory = mkdtempSync(join(tmpdir(), 'legoizer-existing-'));
  try {
    const project = join(directory, "installed project's path");
    mkdirSync(join(project, '.venv', 'bin'), { recursive: true });
    writeFileSync(join(project, '.venv', 'bin', 'python'), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 });
    const archive = join(directory, 'job $(printf unsafe).zip');
    const result = makeRunGuide(base, emptyGraph(), { project, archive, profile: 'existing' });
    expect(result.install).toBe('');
    expect(result.commands).toBe(result.train + '\n');
    for (const text of [result.commands, result.manage, result.files['RUN_GUIDE.md']]) {
      expect(text).not.toContain('curl ');
      expect(text).not.toContain('legoizer-launch.sh');
      expect(text).not.toContain('--profile');
    }
    const output = execFileSync('bash', ['-c', result.commands], { encoding: 'utf8' });
    expect(output.trim().split('\n')).toEqual(['-m', 'studio.backend.executor.job', 'train', '--bundle', archive]);
    expect(spawnSync('bash', ['-n'], { input: result.manage }).status).toBe(0);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
