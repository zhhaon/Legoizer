import { ComponentDetail } from './ComponentDetail';
import { ComponentExplanation } from './ComponentExplanation';
import { explanationFor } from '@/explanations/catalog';
import { categoryLabel, componentText } from '@/i18n/display';
import { tr, useLocale } from '@/i18n';
import i18next from '@/i18n';
import { ResourceButton } from './ResourceButton';
import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, CircleHelp, Info, Search, X } from 'lucide-react';
import { useStudio } from '@/store/graphStore';
import type { ComponentSpec } from '@/types/catalog';
import { iconFor } from '@/utils/ui';

export function ComponentLibrary() {
  const locale = useLocale();
  const components = useStudio((s) => s.catalog?.components || []);
  const categories = useStudio((s) => s.categories);
  const collapsed = useStudio((s) => s.libraryCollapsed);
  const toggleCategory = useStudio((s) => s.toggleCategory);
  const [query, setQuery] = useState('');
  const [detail, setDetail] = useState<ComponentSpec | null>(null);
  const [learning, setLearning] = useState<ComponentSpec | null>(null);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return components;
    return components.filter((component) =>
      `${component.name} ${i18next.getFixedT("zh-CN")("catalog." + component.id + ".name", { defaultValue: component.name })} ${componentText(component, 'name')} ${component.id} ${componentText(component, 'description')} ${component.category}`.toLowerCase().includes(needle),
    );
  }, [components, query, locale]);

  const grouped = useMemo(() => {
    const byCategory: Record<string, ComponentSpec[]> = {};
    for (const component of filtered) (byCategory[component.category] ||= []).push(component);
    return byCategory;
  }, [filtered]);

  return (
    <aside data-tour-target="library" className="panel flex min-h-0 flex-col border-r">
      <div className="border-b border-line px-3 py-2.5">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-[11px] font-bold uppercase tracking-wider text-muted">{tr("ui.component_library_edbe6c")}</h2>
          <span className="badge">{components.length}</span>
        </div>
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={tr("ui.search_components__e05390")}
            className="field-input !pl-8 !pr-7"
            aria-label={tr("ui.search_components_8834df")}
          />
          {query && (
            <button className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-ink" onClick={() => setQuery('')}>
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {categories.map((category) => {
          const items = grouped[category.id] || [];
          if (!items.length) return null;
          const isOpen = !!query.trim() || !collapsed[category.id];
          return (
            <section key={category.id} className="mb-2">
              <button
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-[var(--hover)]"
                onClick={() => toggleCategory(category.id)}
              >
                {isOpen ? <ChevronDown size={13} className="text-muted" /> : <ChevronRight size={13} className="text-muted" />}
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: category.color }} />
                <span className="flex-1 text-[11px] font-semibold">{categoryLabel(category.id)}</span>
                <span className="text-[10px] text-muted">{items.length}</span>
              </button>
              {isOpen && (
                <div className="mt-0.5 space-y-0.5">
                  {items.map((component) => {
                    const Icon = iconFor(component.icon);
                    const explanation = explanationFor(component.id);
                    return (
                      <div
                        key={component.id}
                        data-component-id={component.id}
                        className="lib-item group"
                        draggable
                        onDragStart={(event) => {
                          event.dataTransfer.setData('application/legommenders-component', component.id);
                          event.dataTransfer.effectAllowed = 'copy';
                        }}
                        onClick={() => setDetail(component)}
                        title={tr("ui.drag_onto_the_canvas_click_for_details_381990")}
                      >
                        <div className="icon-tile" style={{ background: category.color }}>
                          <Icon size={14} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[11.5px] font-semibold leading-tight">{componentText(component, 'name')}</span>
                            {component.conceptual && <span className="badge !px-1 !py-0 !text-[8px] text-amber-600">{tr("ui.concept_04923d")}</span>}
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-[9.5px] leading-snug text-muted">{componentText(component, 'description')}</p>
                        </div>
                        {['dataset', 'item_encoder'].includes(component.category) && <ResourceButton component={component.id} />}
                        <div className="lib-help-actions">
                          <button type="button" draggable={false} title={tr('explain.details')} aria-label={tr('explain.details')}
                            onDragStart={e => { e.preventDefault(); e.stopPropagation(); }}
                            onClick={e => { e.stopPropagation(); setDetail(component); }}><Info size={13} /></button>
                          {explanation && <button type="button" draggable={false} data-explain-component={component.id}
                            title={tr('explain.open')} aria-label={tr('explain.open')}
                            onDragStart={e => { e.preventDefault(); e.stopPropagation(); }}
                            onClick={e => { e.stopPropagation(); setLearning(component); }}><CircleHelp size={14} /></button>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
        {!filtered.length && (
          <div className="px-3 py-8 text-center text-[11px] text-muted"> {tr("ui.no_components_match__4ebc48")}{query}”.
          </div>
        )}
      </div>

      {learning && explanationFor(learning.id) && <ComponentExplanation key={learning.id} component={learning} explanation={explanationFor(learning.id)!}
        onClose={() => setLearning(null)} onDetails={() => { setDetail(learning); setLearning(null); }} />}
      {detail && <ComponentDetail component={detail} onClose={() => setDetail(null)} />}
    </aside>
  );
}
