import type { NeuralGraph, Neuron } from './neuronMath';

export interface ComponentInstance {
  id: string;
  index: number;
  label?: 'time' | 'window' | 'adapter';
  nodeIds: string[];
}
export interface NeuronPoint { x: number; y: number }
export interface ComponentFrame extends ComponentInstance { x: number; y: number; width: number; height: number }
interface NeuralLayout {
  points: Map<string, NeuronPoint>;
  columns: Map<number, Neuron[]>;
  depths: Map<string, number>;
  membership: Map<string, ComponentInstance>;
  frames: ComponentFrame[];
  width: number;
  height: number;
}

/** Separate repeated applications of the current component from their inputs and readout context. */
export function componentInstances(kind: string, graph: NeuralGraph): ComponentInstance[] {
  const core = graph.nodes.filter(node => node.op !== 'input' && !(node.kind === 'output' && node.op === 'affine'));
  const repeated = (count: number, label: ComponentInstance['label'], select: (node: Neuron, index: number) => boolean) =>
    Array.from({ length: count }, (_, i) => ({ id: `${kind}-${i + 1}`, index: i + 1, label,
      nodeIds: core.filter(node => select(node, i + 1)).map(node => node.id) })).filter(instance => instance.nodeIds.length);
  if (kind === 'gru') return repeated(3, 'time', (node, index) =>
    new RegExp(`^(?:r|z|Wh|Wx|reset|n|1-z|new|keep|h)${index}(?:\\.|\\[)`).test(node.label));
  if (kind === 'cnn' || kind === 'cnncat') return repeated(3, 'window', (node, index) => node.label === `c${index}`);
  if (kind === 'iisan') return repeated(2, 'adapter', (node, index) =>
    new RegExp(`^(?:μ|1-μ|fuse|old|next|SANup|SANdown|SANres|SANnorm)${index}(?:$|\\.|\\[)`).test(node.label));
  return core.length ? [{ id: kind, index: 1, nodeIds: core.map(node => node.id) }] : [];
}

/** Display depths keep every recurrent cell in its own region without changing the executable graph. */
export function arrangeNeuralGraph(graph: NeuralGraph, kind: string): NeuralLayout {
  const instances = componentInstances(kind, graph);
  const membership = new Map(instances.flatMap(instance => instance.nodeIds.map(id => [id, instance] as const)));
  const depths = new Map<string, number>();
  const starts = new Map<number, number>();
  const ends = new Map<number, number>();
  const sequential = kind === 'gru' || kind === 'iisan';
  const contextEnd = Math.max(0, ...graph.nodes.filter(node => node.stage === 0 && !membership.has(node.id)).map(node => node.depth));
  for (const node of graph.nodes) {
    const instance = membership.get(node.id);
    if (sequential && instance && !starts.has(instance.index)) starts.set(instance.index, (ends.get(instance.index - 1) ?? contextEnd) + 1);
    const dependencyDepth = node.terms.length ? Math.max(...node.terms.map(term => depths.get(term.id)!)) + 1 : 0;
    const depth = Math.max(node.depth, dependencyDepth, sequential && instance ? starts.get(instance.index)! : 0);
    depths.set(node.id, depth);
    if (instance) ends.set(instance.index, Math.max(ends.get(instance.index) ?? 0, depth));
  }
  const columns = new Map<number, Neuron[]>();
  for (const node of graph.nodes) {
    const depth = depths.get(node.id)!;
    columns.set(depth, [...(columns.get(depth) || []), node]);
  }
  const spacing = kind === 'cnn' || kind === 'cnncat' ? 96 : 66;
  // Keep canvas padding around the component frames and local connection routes.
  const contentHeight = Math.max(...[...columns.values()].map(nodes => nodes.length)) * spacing + 90;
  const height = contentHeight + 64;
  const width = Math.max(...columns.keys()) * 120 + 150;
  const points = new Map<string, NeuronPoint>();
  for (const [depth, nodes] of columns) nodes.forEach((node, i) => points.set(node.id,
    { x: 65 + depth * 120, y: 64 + (contentHeight - (nodes.length - 1) * spacing) / 2 + i * spacing }));
  const frames: ComponentFrame[] = instances.map(instance => {
    const ps = instance.nodeIds.map(id => points.get(id)!);
    const topPadding = 38;
    return { ...instance, x: Math.min(...ps.map(p => p.x)) - 57, y: Math.min(...ps.map(p => p.y)) - topPadding,
      width: Math.max(...ps.map(p => p.x)) - Math.min(...ps.map(p => p.x)) + 114,
      height: Math.max(...ps.map(p => p.y)) - Math.min(...ps.map(p => p.y)) + topPadding + 43 };
  });
  const layout = { points, columns, depths, membership, frames, width, height };
  // Fit the roof to the actual internal routes instead of reserving 100px for
  // every frame with a skip edge. Keep room for the heading above the curves.
  const tops = new Map(frames.map(frame => [frame.id, frame.y]));
  let contentTop = Math.min(...[...points.values()].map(point => point.y - 34));
  graph.nodes.forEach((node, nodeIndex) => node.terms.forEach((term, termIndex) => {
    const instance = membership.get(node.id);
    const coordinates = neuronConnectionPath(layout, term.id, node.id, nodeIndex + termIndex).match(/-?\d+(?:\.\d+)?/g)!.map(Number);
    const pathTop = Math.min(...coordinates.filter((_, i) => i % 2));
    contentTop = Math.min(contentTop, pathTop);
    if (!instance || membership.get(term.id) !== instance) return;
    tops.set(instance.id, Math.min(tops.get(instance.id)!, pathTop - 16));
  }));
  for (const frame of frames) {
    const top = Math.max(0, tops.get(frame.id)!);
    frame.height += frame.y - top;
    frame.y = top;
  }
  // Trim the old routing gutter, moving the entire drawing together so node,
  // frame, focus and connection coordinates stay aligned. Include frame titles.
  contentTop = Math.min(contentTop, ...frames.map(frame => frame.y - 10));
  const trimTop = Math.max(0, contentTop - 12);
  for (const point of points.values()) point.y -= trimTop;
  for (const frame of frames) frame.y -= trimTop;
  layout.height -= trimTop;
  return layout;
}

/** Use a direct Bezier unless a skipped column blocks it; keep detours local to the edge. */
export function neuronConnectionPath(layout: ReturnType<typeof arrangeNeuralGraph>, source: string, target: string, laneIndex: number) {
  const a = layout.points.get(source)!, b = layout.points.get(target)!;
  const direct = `M${a.x + 23},${a.y} C${a.x + 62},${a.y} ${b.x - 62},${b.y} ${b.x - 25},${b.y}`;
  const between = [...layout.points.entries()].filter(([id, p]) => id !== source && id !== target && p.x > a.x && p.x < b.x).map(([, p]) => p);
  // Sample the direct curve against node bodies and their labels. Adjacent columns
  // have no intervening nodes and retain their existing smooth connection.
  const blocked = between.some(p => {
    const samples = Math.max(80, Math.ceil((b.x - a.x) / 8));
    for (let i = 1; i < samples; i++) {
      const t = i / samples, u = 1 - t;
      const x = u ** 3 * (a.x + 23) + 3 * u * u * t * (a.x + 62) + 3 * u * t * t * (b.x - 62) + t ** 3 * (b.x - 25);
      const y = u ** 3 * a.y + 3 * u * u * t * a.y + 3 * u * t * t * b.y + t ** 3 * b.y;
      if (Math.abs(x - p.x) < 34 && y > p.y - 33 && y < p.y + 44) return true;
    }
    return false;
  });
  if (!blocked) return direct;
  // Only clear nodes in this edge's span, rather than climbing to the frame or
  // canvas roof. Two tangent-continuous curves replace the four rounded turns.
  const offset = (laneIndex % 3) * 4;
  let upper = Math.min(a.y, b.y) - 40 - offset;
  while (between.some(p => Math.abs(p.y - upper) < 44)) upper -= 12;
  let lower = Math.max(a.y, b.y) + 52 + offset;
  while (between.some(p => Math.abs(p.y - lower) < 44)) lower += 12;
  const instance = layout.membership.get(source);
  const frame = instance && layout.membership.get(target) === instance ? layout.frames.find(f => f.id === instance.id) : undefined;
  const lowerFits = lower <= (frame ? frame.y + frame.height - 3 : layout.height - 3);
  const distance = (y: number) => Math.abs(a.y - y) + Math.abs(b.y - y);
  const lane = lowerFits && distance(lower) < distance(upper) ? lower : upper;
  return `M${a.x + 23},${a.y} C${a.x + 45},${a.y} ${a.x + 40},${lane} ${a.x + 62},${lane}
    L${b.x - 64},${lane} C${b.x - 42},${lane} ${b.x - 47},${b.y} ${b.x - 25},${b.y}`;
}
