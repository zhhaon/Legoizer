import { useEffect, useState } from 'react';
import { tr, useLocale } from '@/i18n';
import { devicePatch, parseGpuIndex } from '@/utils/deviceOptions';
import type { TrainConfig } from '@/types/graph';
import type { EnvironmentReport } from '@/types/api';

type DeviceConfig = Pick<TrainConfig, 'device' | 'cuda_index'>;
export function DeviceSettings({ settings, environment, local, onChange }: {
  settings: DeviceConfig; environment: EnvironmentReport | null; local: boolean;
  onChange: (patch: DeviceConfig) => void;
}) {
  useLocale();
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => { setDraft(null); }, [settings.device, settings.cuda_index]);
  const manual = settings.device === 'cuda' && settings.cuda_index != null;
  const selection = manual ? 'cuda:manual' : settings.device;
  const shown = draft ?? String(settings.cuda_index ?? 0);
  const valid = parseGpuIndex(shown) !== null;
  const unavailable = manual && !local && environment !== null
    && settings.cuda_index! >= environment.cuda_device_count;
  return <>
    <div className="flex items-end gap-2">
      <label className="field-label min-w-0 flex-1">{tr('ui.device_a5a74a')}
        <select className="field-input" value={selection}
          onChange={event => {
            setDraft(null);
            onChange(event.target.value === 'cuda:manual'
              ? { device: 'cuda', cuda_index: settings.cuda_index ?? 0 } : devicePatch(event.target.value));
          }}>
          <option value="auto">{tr('ui.auto_c614ba')}</option>
          <option value="cpu">CPU</option>
          <option value="cuda">{tr('ui.cuda_auto__d8bb29')}</option>
          <option value="cuda:manual">{tr('device.manualCuda')}</option>
        </select>
      </label>
      {manual && <label className="field-label w-20 shrink-0">
        {tr('device.gpuIndex')}
        <input className="field-input" type="number" min={0} step={1} inputMode="numeric"
          value={shown} aria-invalid={!valid || unavailable}
          onChange={event => {
            const raw = event.target.value;
            setDraft(raw);
            const index = parseGpuIndex(raw);
            if (index !== null) onChange({ device: 'cuda', cuda_index: index });
          }} onBlur={() => setDraft(null)} />
      </label>}
    </div>
    {manual && <p className="field-help">{tr('device.gpuHint')}</p>}
    {manual && !valid && <p className="field-help text-red-500" role="alert">{tr('device.invalidIndex')}</p>}
    {unavailable && <p className="field-help !text-red-500" role="alert">{tr('device.unavailableIndex', {
      index: settings.cuda_index, count: environment!.cuda_device_count,
    })}</p>}
    {settings.device === 'cuda' && !manual && <p className="field-help">{tr('device.cudaAutoHint')}</p>}
    {settings.device === 'auto' && <p className="field-help">{tr('device.localAutoHint')}</p>}
  </>;
}
