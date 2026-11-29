import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import { modelConfig, expConfig, resources, validateLocal, type Snapshot } from './local';
import { safeFolder } from './bundle';
const s: Snapshot = JSON.parse(readFileSync('public/catalog.json', 'utf8'));
const parity = JSON.parse(readFileSync('src/runtime/parity.json', 'utf8'));
describe('static catalog and compiler', () => {
  for (const t of s.templates.filter(t => t.available && t.graph)) {
    it(`compiles ${t.id} with Python-equivalent model, experiment and resource configs`, () => {
      const g = structuredClone(t.graph!);
      expect(validateLocal(g, s).errors).toEqual([]);
      expect(modelConfig(g, s)).toEqual(parity[t.id].model);
      expect(expConfig(g)).toEqual(parity[t.id].exp);
      const r = resources(g, s);
      expect(r.data).toEqual(parity[t.id].data);
      expect(r.embed).toEqual(parity[t.id].embed);
      expect(parse(stringify(modelConfig(g, s)))).toEqual(parity[t.id].model);
    });
  }
  it('rejects broken connections, cycles, unknown components and invalid training values', () => {
    const g = structuredClone(s.templates.find(t => t.graph)!.graph!);
    g.edges.push({ id: 'bad', source: g.nodes[0].id, target: g.nodes[0].id, sourceHandle: 'bad', targetHandle: 'bad' });
    g.nodes[0].component = 'unknown'; g.train.batch_size = 0;
    expect(validateLocal(g, s).valid).toBe(false);
  });
  it('rejects shell syntax and traversal in export directory', () => {
    for (const p of ['../bad', '/tmp/x', 'a;echo', 'a b', 'x/../y', 'a\nb']) expect(() => safeFolder(p)).toThrow();
    expect(safeFolder('my_model/v2')).toBe('my_model/v2');
  });
});

it('preserves explicit page sizes for every item encoder and falls back only when absent', () => {
  for (const c of s.catalog.components.filter(c => c.role === 'item_encoder')) {
    const page = c.parameters.find(p => p.name === 'item_page_size');
    if (!page) continue;
    const g = structuredClone(s.templates.find(t => t.graph?.nodes.some(n => n.component === 'item.cnn'))!.graph!);
    const item = g.nodes.find(n => n.component.startsWith('item.'))!;
    item.component = c.id; item.params = {};
    for (const value of [0, 1, 32, 128]) {
      item.params.item_page_size = value;
      expect(modelConfig(g, s).config.item_page_size, c.id).toBe(value);
    }
    delete item.params.item_page_size;
    expect(modelConfig(g, s).config.item_page_size, c.id).toBe(page.default);
  }
});

it('exports external HF LoRA settings and rejects token-only LoRA in Pages mode', () => {
  const g = structuredClone(s.templates.find(t => t.graph?.nodes.some(n => n.component === 'item.cnn'))!.graph!);
  const item = g.nodes.find(n => n.component === 'item.cnn')!;
  item.component = 'item.externalhf';
  item.params = { hidden_size: g.train.hidden_size, model_id: 'hf-internal-testing/tiny-random-bert',
    encoding_mode: 'contextual', use_lora: true, lora_r: 8, lora_alpha: 16, lora_dropout: 0.05, tune_from: -2,
    lora_target_modules: 'query,value', freeze_backbone: true, freeze_token_embeddings: false, item_page_size: 0 };
  expect(validateLocal(g, s).errors).toEqual([]);
  const config = modelConfig(g, s).config.item_config;
  for (const key of ['use_lora', 'lora_r', 'lora_alpha', 'lora_dropout', 'tune_from', 'lora_target_modules', 'freeze_backbone', 'freeze_token_embeddings']) {
    expect(config[key]).toEqual(item.params[key]);
  }
  item.params.encoding_mode = 'token_embeddings';
  expect(validateLocal(g, s).errors).toContainEqual(expect.objectContaining({ code: 'external_lora_mode',
    translations: expect.objectContaining({ message: { key: 'validation.externalLora.message', params: {} } }) }));
  item.params.use_lora = false;
  expect(validateLocal(g, s).errors).toEqual([]);
});
