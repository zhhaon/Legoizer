import { useState } from 'react';
import { CircleHelp, Info } from 'lucide-react';
import { ComponentDetail } from '@/components/ComponentDetail';
import { ComponentExplanation } from '@/components/ComponentExplanation';
import { explanationFor } from '@/explanations/catalog';
import { tr, useLocale } from '@/i18n';
import type { ComponentSpec } from '@/types/catalog';

export function NodeHelpActions({ component, nodeId }: { component: ComponentSpec; nodeId?: string }) {
  useLocale();
  const [dialog, setDialog] = useState<'details' | 'explanation' | null>(null);
  const explanation = explanationFor(component.id);
  return <>
    <div className="node-help-actions nodrag nopan" data-help-component={component.id}
      onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
      <button type="button" draggable={false} title={tr('explain.details')} aria-label={tr('explain.details')}
        onDragStart={event => { event.preventDefault(); event.stopPropagation(); }}
        onClick={() => setDialog('details')}><Info size={14} /></button>
      {explanation && <button type="button" draggable={false} data-explain-component={component.id}
        title={tr('explain.open')} aria-label={tr('explain.open')}
        onDragStart={event => { event.preventDefault(); event.stopPropagation(); }}
        onClick={() => setDialog('explanation')}><CircleHelp size={14} /></button>}
    </div>
    {dialog === 'details' && <ComponentDetail component={component} targetNodeId={nodeId} onClose={() => setDialog(null)} />}
    {dialog === 'explanation' && explanation && <ComponentExplanation component={component} explanation={explanation}
      onClose={() => setDialog(null)} onDetails={() => setDialog('details')} />}
  </>;
}
