import { describe, expect, it } from 'vitest';
import { buildNeuralGraph, defaultExample, type ExampleOptions } from './neuronModels';
import { arrangeNeuralGraph, neuronConnectionPath } from './neuronInstances';
import en from '@/i18n/locales/en.json';
import zh from '@/i18n/locales/zh-CN.json';

const kinds = ['cnn', 'cnncat', 'ada', 'attention', 'polyattention', 'gru', 'pooling', 'transformer', 'flattentransformer', 'fastformer', 'flattenfastformer', 'lm', 'iisan', 'externalhf', 'nullsimple', 'nullconcat', 'scsimple', 'scflatten', 'dot', 'dnn', 'pnn', 'deepfm', 'dcn', 'dcnv2', 'gdcn', 'autoint', 'din', 'miner', 'masknet', 'finalmlp', 'matching_task', 'ranking_task'];
const modes: Partial<ExampleOptions>[] = [{}, { reverse: true, pooling: 'max', hf: 'tokens', reducer: 'max', context: 'recipe', label: 0, candidate: 'cooking' }, { reducer: 'mean' }];

describe('persistent component instance frames', () => {
  for (const kind of kinds) it(`${kind}: every example frames its own computation and preserves dependencies and values`, () => {
    for (const overrides of modes) {
      const graph = buildNeuralGraph(kind, `item.${kind}`, { ...defaultExample, ...overrides });
      const snapshot = structuredClone(graph);
      const layout = arrangeNeuralGraph(graph, kind);
      expect(layout.frames.length).toBe(['gru', 'cnn', 'cnncat'].includes(kind) ? 3 : kind === 'iisan' ? 2 : 1);
      for (const node of graph.nodes) for (const term of node.terms) expect(layout.depths.get(term.id)).toBeLessThan(layout.depths.get(node.id)!);
      expect(graph).toEqual(snapshot);
      const members = layout.frames.flatMap(frame => frame.nodeIds);
      expect(new Set(members).size).toBe(members.length);
      for (const frame of layout.frames) {
        expect(frame.nodeIds.length).toBeGreaterThan(0);
        expect(frame.x).toBeGreaterThanOrEqual(0); expect(frame.y).toBeGreaterThanOrEqual(0);
        expect(frame.x + frame.width).toBeLessThanOrEqual(layout.width);
        expect(frame.y + frame.height).toBeLessThanOrEqual(layout.height);
        for (const id of frame.nodeIds) {
          const node = graph.nodes.find(n => n.id === id)!, point = layout.points.get(id)!;
          expect(node.op).not.toBe('input');
          expect(point.x - 23).toBeGreaterThan(frame.x);
          expect(point.x + 23).toBeLessThan(frame.x + frame.width);
          expect(point.y - 23).toBeGreaterThan(frame.y);
          expect(point.y + 36).toBeLessThan(frame.y + frame.height);
        }
        // A Bezier curve stays within its control-point hull, so checking every path
        // coordinate also covers the entire rendered internal connection, not just endpoints.
        graph.nodes.forEach((node, nodeIndex) => node.terms.forEach((term, termIndex) => {
          if (!frame.nodeIds.includes(node.id) || !frame.nodeIds.includes(term.id)) return;
          const coordinates = neuronConnectionPath(layout, term.id, node.id, nodeIndex + termIndex).match(/-?\d+(?:\.\d+)?/g)!.map(Number);
          for (let i = 0; i < coordinates.length; i += 2) {
            expect(coordinates[i], `${kind}: internal edge x in ${frame.id}`).toBeGreaterThanOrEqual(frame.x + 3);
            expect(coordinates[i]).toBeLessThanOrEqual(frame.x + frame.width - 3);
            expect(coordinates[i + 1], `${kind}: internal edge y in ${frame.id}`).toBeGreaterThanOrEqual(frame.y + 3);
            expect(coordinates[i + 1]).toBeLessThanOrEqual(frame.y + frame.height - 3);
          }
        }));
        for (const locale of [en, zh]) {
          expect(locale).toHaveProperty('neuron.kind.component');
          if (frame.label) expect(locale).toHaveProperty(`neuron.instance.${frame.label}`);
        }
      }
      if (layout.frames.length > 1) {
        layout.frames.forEach((frame, i) => layout.frames.slice(i + 1).forEach(other => {
          expect(frame.x + frame.width <= other.x || other.x + other.width <= frame.x || frame.y + frame.height <= other.y || other.y + other.height <= frame.y).toBe(true);
        }));
        for (const frame of layout.frames) for (const node of graph.nodes.filter(n => !frame.nodeIds.includes(n.id))) {
          const point = layout.points.get(node.id)!;
          expect(point.x < frame.x || point.x > frame.x + frame.width || point.y < frame.y || point.y > frame.y + frame.height, `${kind}: ${node.label} outside ${frame.id}`).toBe(true);
        }
      }
    }
  });
  it('puts every GRU gate, candidate and hidden state into its own time step, excluding readout', () => {
    const graph = buildNeuralGraph('gru', 'user.gru', defaultExample), layout = arrangeNeuralGraph(graph, 'gru');
    for (let t = 1; t <= 3; t++) {
      const labels = layout.frames[t - 1].nodeIds.map(id => graph.nodes.find(n => n.id === id)!.label);
      for (const prefix of ['r', 'z', 'Wh', 'Wx', 'reset', 'n', '1-z', 'new', 'keep', 'h']) expect(labels.some(label => label.startsWith(`${prefix}${t}`))).toBe(true);
      expect(labels.some(label => label.startsWith('Wout'))).toBe(false);
    }
  });
});

it('covers every component that exposes a principle demo in the catalog', async () => {
  const { readFileSync } = await import('node:fs');
  const { explanationFor } = await import('./catalog');
  const catalog = JSON.parse(readFileSync('public/catalog.json', 'utf8')).catalog.components as { id: string }[];
  const covered = catalog.filter(component => explanationFor(component.id));
  expect(covered.length).toBeGreaterThan(32);
  for (const component of covered) for (const options of modes) {
    const kind = explanationFor(component.id)!.key;
    const graph = buildNeuralGraph(kind, component.id, { ...defaultExample, ...options });
    const layout = arrangeNeuralGraph(graph, kind);
    expect(layout.frames.length, component.id).toBeGreaterThan(0);
    expect(layout.frames.every(frame => frame.nodeIds.every(id => graph.nodes.some(node => node.id === id))), component.id).toBe(true);
  }
});


describe('compact smooth connection routing', () => {
  const fixture = (points: [string, { x: number; y: number }][]) => ({
    ...arrangeNeuralGraph(buildNeuralGraph('dnn', 'predictor.dnn', defaultExample), 'dnn'),
    points: new Map(points),
    height: 500,
  });
  it('connects clear skipped columns directly without lifting above the endpoints', () => {
    const layout = fixture([['a', { x: 65, y: 300 }], ['b', { x: 425, y: 330 }], ['other', { x: 185, y: 80 }]]);
    const path = neuronConnectionPath(layout, 'a', 'b', 4);
    expect(path.match(/[CLQ]/g)).toEqual(['C']);
    const coordinates = path.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
    expect(coordinates.filter((_, i) => i % 2)).toEqual([300, 300, 330, 330]);
  });
  it('bypasses a blocking neuron locally with two smooth curves', () => {
    const layout = fixture([['a', { x: 65, y: 300 }], ['b', { x: 425, y: 300 }], ['blocker', { x: 185, y: 300 }], ['high', { x: 305, y: 80 }]]);
    const path = neuronConnectionPath(layout, 'a', 'b', 0);
    expect(path.match(/[CLQ]/g)).toEqual(['C', 'L', 'C']);
    const ys = path.match(/-?\d+(?:\.\d+)?/g)!.map(Number).filter((_, i) => i % 2);
    expect(Math.min(...ys)).toBe(248);
  });
  it('routes lower connections below blockers when that is shorter', () => {
    const layout = fixture([['a', { x: 65, y: 300 }], ['b', { x: 425, y: 300 }], ['blocker', { x: 185, y: 300 }], ['upper', { x: 305, y: 240 }]]);
    const ys = neuronConnectionPath(layout, 'a', 'b', 0).match(/-?\d+(?:\.\d+)?/g)!.map(Number).filter((_, i) => i % 2);
    expect(Math.max(...ys)).toBe(352);
    expect(Math.min(...ys)).toBe(300);
  });
  it('keeps bypass lanes clear of nodes above the original connection', () => {
    const layout = fixture([['a', { x: 65, y: 300 }], ['b', { x: 425, y: 300 }], ['blocker', { x: 185, y: 300 }], ['upper', { x: 305, y: 240 }]]);
    layout.height = 340;
    const ys = neuronConnectionPath(layout, 'a', 'b', 0).match(/-?\d+(?:\.\d+)?/g)!.map(Number).filter((_, i) => i % 2);
    expect(Math.min(...ys)).toBeLessThanOrEqual(240 - 44);
  });
});
