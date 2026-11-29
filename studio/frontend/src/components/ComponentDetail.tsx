import { DatasetInputSummary } from './DatasetInputSummary';
import { visiblePropertyParameters } from '@/utils/propertyParameters';
import { tokenResources } from '@/utils/tokenResources';
import { componentText, paramLabel, parameterDefaultText } from '@/i18n/display';
import { text, tr, useLocale } from '@/i18n';
import { createPortal } from 'react-dom';
import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { useStudio } from '@/store/graphStore';
import type { ComponentSpec } from '@/types/catalog';
import { CATEGORY_COLORS, iconFor } from '@/utils/ui';

export function ComponentDetail({ component, onClose, targetNodeId }: { component: ComponentSpec; onClose: () => void; targetNodeId?: string }) {
  useLocale();
  const titleId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    close.current?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, []);
  const dropComponent = useStudio((s) => s.dropComponent);
  const hasSameRole = useStudio(s => s.graph.nodes.some(node => s.components[node.component]?.role === component.role));
  const item = useStudio(state => state.graph.nodes.find(node => node.component.startsWith('item.')));
  const itemSpec = useStudio(state => state.components[item?.component || '']);
  const { managedByItem } = tokenResources(undefined, component, item, itemSpec);
  const parameters = visiblePropertyParameters(component, managedByItem);
  const color = CATEGORY_COLORS[component.category];
  const Icon = iconFor(component.icon);
  const description = componentText(component, 'description')
    .replace(/\s+backed by `[A-Za-z_]\w*`\.$/, '.')
    .replace(/，使用 [A-Za-z_]\w*。$/, '。');
  return createPortal(
    <div className="modal-backdrop fixed inset-0 z-50 grid place-items-center p-6"
      onPointerDown={event => event.stopPropagation()}
      onClick={event => { event.stopPropagation(); if (event.target === event.currentTarget) onClose(); }}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.key === 'Escape') { event.preventDefault(); onClose(); }
        if (event.key === 'Tab') {
          const buttons = Array.from(dialog.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || []);
          const first = buttons[0], last = buttons[buttons.length - 1];
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
          if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
      }}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby={titleId} data-component-detail={component.id}
        className="w-[460px] max-h-[80vh] overflow-y-auto rounded-xl border border-line bg-surface shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3 border-b border-line p-4" style={{ background: `${color}12` }}>
          <div className="icon-tile !h-9 !w-9" style={{ background: color }}><Icon size={18} /></div>
          <div className="min-w-0 flex-1">
            <h3 id={titleId} className="text-sm font-bold">{componentText(component, 'name')}</h3>
            <p className="text-[10px] uppercase tracking-wide" style={{ color }}>{tr('componentDetail.category.' + component.category, {}, component.category.replace(/_/g, ' '))} · {component.id}</p>
          </div>
          <button ref={close} type="button" className="tool-btn !h-7 !px-2" aria-label={tr("ui.close_bbfa77")} onClick={onClose}><X size={14} /></button>
        </div>
        <div className="space-y-3 p-4 text-[11px] leading-relaxed">
          <p>{description}</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="mb-1 font-semibold">{tr("ui.inputs_bbcf64")}</p>
              {component.inputs.length ? component.inputs.map((port) => (
                <p key={port.name} className="text-[10px] text-muted">· {tr('portNames.' + port.name, {}, port.name)}: {tr('portTypes.' + port.type, {}, port.type)}{port.required ? ' *' : ''}</p>
              )) : <p className="text-[10px] text-muted">{tr("ui.none_71f8e7")}</p>}
            </div>
            <div>
              <p className="mb-1 font-semibold">{tr("ui.outputs_7835db")}</p>
              {component.outputs.map((port) => (
                <p key={port.name} className="text-[10px] text-muted">· {tr('portNames.' + port.name, {}, port.name)}: {tr('portTypes.' + port.type, {}, port.type)}</p>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1 font-semibold">{tr("ui.parameters__86599e")}{parameters.length})</p>
            {!parameters.length && <p className="text-[10px] text-muted">{tr('componentDetail.noParameters')}</p>}
            {parameters.length > 0 && <div className="max-h-32 overflow-y-auto rounded-md border border-line">
              {parameters.map((param) => (
                <div key={param.name} data-param-name={param.name} data-property-parameter={param.name} className="flex justify-between gap-2 border-b border-line px-2 py-1 last:border-0">
                  <span className="font-mono text-[10px]">{component.role === 'dataset' && param.name === 'item_inputs' ? tr('ui.dataset_item_inputs_368dcb') : paramLabel(param.name)}</span>
                  {component.role === 'dataset' && param.name === 'item_inputs'
                    ? <DatasetInputSummary component={component} />
                    : <span className="text-[10px] text-muted">{text(param.type)} {tr("ui._default_0044b4")} <span data-default-value>{parameterDefaultText(component, param)}</span></span>}
                </div>
              ))}
            </div>}
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-line p-3">
          <button className="tool-btn outline" onClick={onClose}>{tr("ui.close_bbfa77")}</button>
          <button className="tool-btn primary" onClick={() => {
            const state = useStudio.getState();
            const matches = state.graph.nodes.filter(node => state.components[node.component]?.role === component.role);
            const target = matches.find(node => node.id === targetNodeId) || matches.find(node => node.id === state.selectedNodeId) || matches[0];
            dropComponent(component.id, { x: 260 + Math.random() * 100, y: 160 + Math.random() * 100 }, target?.id);
            onClose();
          }}>{hasSameRole ? tr("ui.replace_component_46b0df") : tr("ui.add_to_canvas_d9ac65")}</button>
        </div>
      </div>
    </div>, document.body,
  );
}
