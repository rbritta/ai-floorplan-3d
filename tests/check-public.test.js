// The publication guard flags Portuguese and personal data, and lets the pt-BR locale through.
// The samples are split so that this file passes the guard itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanText } from '../scripts/check-public.mjs';

test('English text passes', () => {
  assert.deepEqual(
    scanText('a', 'The living room is 4.8 m wide.\nSee https://example.com and someone@example.com.'),
    [],
  );
});

test('accents, Portuguese words, drive paths, real emails and private words fail', () => {
  const p = scanText(
    'a',
    [
      'ag' + 'ora tu' + 'do',
      'cozinha \u00e9 grande',
      'C:\\Users\\x',
      'someone' + '@realmail.com',
      'the Smith house',
    ].join('\n'),
    { privates: ['smith'] },
  );
  assert.ok(p.some(x => x.includes('Portuguese word')));
  assert.ok(p.some(x => x.includes('accented letter')));
  assert.ok(p.some(x => x.includes('drive-letter path')));
  assert.ok(p.some(x => x.includes('real-looking email')));
  assert.ok(p.some(x => x.includes('private list')));
});

test('a locale file skips only the language checks', () => {
  assert.deepEqual(scanText('a', 'cozinha \u00e9 grande', { language: false }), []);
  assert.equal(scanText('a', 'cozinha da Smith', { language: false, privates: ['smith'] }).length, 1);
});
