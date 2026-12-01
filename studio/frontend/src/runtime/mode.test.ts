import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
const catalog = JSON.parse(readFileSync('public/catalog.json', 'utf8'));
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });
describe('explicit local mode', () => {
  it('initializes and exports without any backend request', async () => {
    vi.stubEnv('VITE_STUDIO_MODE', 'local');
    const fetcher = vi.fn(async (url: string) => { expect(url).not.toContain('/api'); return { ok: true, json: async () => catalog }; });
    vi.stubGlobal('fetch', fetcher);
    const { api } = await import('@/api/client');
    expect((await api.components()).components.length).toBeGreaterThan(50);
    expect(await api.environment()).toBeNull();
    expect((await api.runs()).runs).toEqual([]);
    const { buildBundle } = await import('./bundle');
    const g = catalog.templates.find((t: any) => t.id === 'naml').graph;
    const bundle = await buildBundle(g, 'test_run');
    const manifest = JSON.parse(bundle.files['manifest.json']);
    expect(manifest.format_version).toBe(1);
    expect(manifest.revision).toBe(catalog.revision);
    const { sha256 } = await import('./checksum');
    for (const [name, hash] of Object.entries(manifest.files)) expect(sha256(bundle.files[name])).toBe(hash);
    expect(Object.keys(manifest.dependencies)).toHaveLength(3);
    expect(bundle.commands).toContain('studio.backend.executor.provision');
    expect(bundle.commands).toContain('--seed 2023');
    await expect(api.train(g)).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('exports the selected remote GPU index and rejects invalid imported indices', async () => {
    vi.stubEnv('VITE_STUDIO_MODE', 'local');
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => catalog })));
    const { buildBundle } = await import('./bundle');
    const g = structuredClone(catalog.templates.find((t: any) => t.id === 'naml').graph);
    for (const index of [0, 3, 12]) {
      g.train.device = 'cuda'; g.train.cuda_index = index;
      const bundle = await buildBundle(g, 'gpu_test');
      expect(bundle.commands).toContain(`--cuda ${index} \\`);
      expect(JSON.parse(bundle.files['graph.json']).train.cuda_index).toBe(index);
    }
    g.train.cuda_index = -1;
    await expect(buildBundle(g, 'gpu_test')).rejects.toThrow();
    g.train.device = 'cpu'; g.train.cuda_index = null;
    expect((await buildBundle(g, 'cpu_test')).commands).toContain('--cuda -1');
    g.train.device = 'auto';
    const automatic = await buildBundle(g, 'auto_test');
    expect(automatic.commands).toContain('from studio.backend.executor.device import auto_device_index');
    expect(automatic.commands).not.toContain('--cuda 0');
    expect(JSON.parse(automatic.files['graph.json']).train.device).toBe('auto');
  });
  it('opens the local server-run guide instead of submitting training', async () => {
    vi.stubEnv('VITE_STUDIO_MODE', 'local');
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    const { useStudio } = await import('@/store/graphStore');
    useStudio.setState({ runGuideOpen: false });
    await useStudio.getState().train();
    expect(useStudio.getState().runGuideOpen).toBe(true);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('switches new messages between Chinese and English', async () => {
    const { rt } = await import('./messages');
    const i18n = (await import('@/i18n')).default;
    await i18n.changeLanguage('zh-CN'); expect(rt('zip')).toBe('下载 ZIP');
    await i18n.changeLanguage('en'); expect(rt('zip')).toBe('Download ZIP');
  });
});
