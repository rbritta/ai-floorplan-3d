// The publication guard flags Portuguese and personal data, and lets the pt-BR locale through.
// The samples are split so that this file passes the guard itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanText, scanSh3d } from '../scripts/check-public.mjs';
import { zip } from './make.js';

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

test('a Sweet Home 3D file is opened: its drawing passes the whole check, its models only the private words', () => {
  const scan = files => scanSh3d('flat.sh3d', zip(files), { privates: ['smith'] });
  const mail = 'someone' + '@realmail.com';
  assert.deepEqual(scan({ 'Home.xml': "<home name='flat'/>", 'm/bed.obj': `# by ${mail}`, 'm/a.jpg': 'Smith' }), []);
  assert.match(
    scan({ 'Home.xml': `<home name='${'coz' + 'inha'} \u00e9'/>` })[0],
    /flat\.sh3d > Home\.xml:1: an accented/,
  );
  assert.match(scan({ 'Home.xml': `<label text='${mail}'/>` })[0], /real-looking email/);
  assert.match(scan({ 'Home.xml': '<home/>', 'm/bed.mtl': 'newmtl Smith' })[0], /m\/bed\.mtl: a word from the private/);
  assert.match(scan({ 'Home.xml': '<home/>', 'smith/bed.obj': 'v 0 0 0' })[0], /private list/);
});
