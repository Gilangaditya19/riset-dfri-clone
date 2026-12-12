import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

export function mockBuiltInWorkbook(mock) {
  const template = new URL('../../public/kwitanku/template_kwitansi.xlsx', import.meta.url);
  mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, '/kwitanku/template_kwitansi.xlsx');
    return new Response(await readFile(template));
  });
}
