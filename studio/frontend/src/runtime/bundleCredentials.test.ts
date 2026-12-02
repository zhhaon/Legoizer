import { expect, it } from 'vitest';
import { bundleFilesWithCredentials } from './bundle';
import { sha256 } from './checksum';
const files = { 'manifest.json': JSON.stringify({ format_version: 1, files: { 'graph.json': 'original' } }), 'graph.json': '{}' };
it('adds a separately checksummed credential without mutating configuration or previews', () => {
  const token = 'hf_TestExport123456';
  const output = bundleFilesWithCredentials(files, ` ${token} `);
  expect(JSON.parse(output['credentials.json'])).toEqual({ hf_token: token });
  expect(JSON.parse(output['manifest.json']).files['credentials.json']).toBe(sha256(output['credentials.json']));
  expect(output['graph.json']).toBe(files['graph.json']);
  expect(files).not.toHaveProperty('credentials.json');
  expect(JSON.parse(files['manifest.json']).files).not.toHaveProperty('credentials.json');
});
it('keeps packages without tokens compatible and rejects invalid tokens without echoing them', () => {
  expect(bundleFilesWithCredentials(files, '  ')).toBe(files);
  const invalid = 'secret-invalid-token';
  expect(() => bundleFilesWithCredentials(files, invalid)).toThrow();
  try { bundleFilesWithCredentials(files, invalid); } catch (e) { expect(String(e)).not.toContain(invalid); }
});
