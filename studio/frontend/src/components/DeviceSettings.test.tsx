import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it } from 'vitest';
import { DeviceSettings } from './DeviceSettings';
import { setLocale } from '@/i18n';
import type { EnvironmentReport } from '@/types/api';

afterEach(async () => { await setLocale('en'); });
it('offers the same four training choices and manual input in both modes and languages', async () => {
  for (const [locale, label] of [['en', 'GPU index'], ['zh-CN', '显卡编号']]) {
    await setLocale(locale);
    for (const local of [true, false]) {
      const html = renderToStaticMarkup(<DeviceSettings local={local} settings={{ device: 'cuda', cuda_index: 3 }} environment={null} onChange={() => {}} />);
      expect(html.match(/<option /g)).toHaveLength(4);
      expect(html).toContain(label);
      expect(html).toContain('min="0"');
      expect(html).toContain('value="3"');
      expect(html).toContain('value="cuda:manual" selected');
      expect(html).not.toContain('role="alert"');
    }
  }
});
it('warns for indices equal to or above server GPU count while preserving the exportable value', () => {
  const environment = { cuda_device_count: 2 } as EnvironmentReport;
  for (const index of [2, 99]) {
    const html = renderToStaticMarkup(<DeviceSettings local={false} settings={{ device: 'cuda', cuda_index: index }} environment={environment} onChange={() => {}} />);
    expect(html).toContain('role="alert"');
    expect(html).toContain('Export is still allowed');
    expect(html).toContain(`value="${index}"`);
    expect(html).not.toContain('disabled');
    const local = renderToStaticMarkup(<DeviceSettings local settings={{ device: 'cuda', cuda_index: index }} environment={environment} onChange={() => {}} />);
    expect(local).not.toContain('role="alert"');
  }
  const valid = renderToStaticMarkup(<DeviceSettings local={false} settings={{ device: 'cuda', cuda_index: 1 }} environment={environment} onChange={() => {}} />);
  expect(valid).not.toContain('role="alert"');
});
it('hides the manual GPU field for CPU, Auto and CUDA Auto', () => {
  for (const device of ['cpu', 'auto', 'cuda'] as const) {
    const html = renderToStaticMarkup(<DeviceSettings local settings={{ device, cuda_index: null }} environment={null} onChange={() => {}} />);
    expect(html).not.toContain('type="number"');
    expect(html).toContain(`value="${device}" selected`);
  }
});
