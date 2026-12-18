// Overlay scenarios: a renovation kept as changes on top of another scenario, which follows what changes in it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../bin/cli.js';
import { applyOverlay, diffOverlay, open } from '../src/house.js';

const FIXTURE = fileURLToPath(new URL('./fixtures/small-house', import.meta.url));
let tmp;
before(() => (tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'floorplan3d-overlay-'))));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('applyOverlay and diffOverlay undo each other', () => {
  const base = [
    { id: 'a', type: 'object', x: 1, y: 1, w: 1, h: 1, color: '#ffffff' },
    { id: 'b', type: 'object', x: 2, y: 2, w: 1, h: 1 },
    { id: 'c', type: 'object', x: 3, y: 3, w: 1, h: 1 },
  ];
  const mine = [
    { id: 'a', type: 'object', x: 1.5, y: 1, w: 1, h: 1, facing: 'y-' }, // moved, colour taken away, turned
    { id: 'c', type: 'object', x: 3, y: 3, w: 1, h: 1 }, // as it was
    { id: 'd', type: 'object', x: 4, y: 4, w: 1, h: 1 }, // new
  ];
  const d = diffOverlay(base, mine);
  assert.deepEqual(d, [
    { id: 'a', change: { x: 1.5, color: null, facing: 'y-' } },
    { id: 'd', type: 'object', x: 4, y: 4, w: 1, h: 1 },
    { id: 'b', removed: true },
  ]);
  assert.deepEqual(
    applyOverlay(base, d).sort((p, q) => p.id.localeCompare(q.id)),
    mine.sort((p, q) => p.id.localeCompare(q.id)),
  );
  // the base moves on: what the overlay did not touch follows it; a change to an item it no longer has is left out
  const later = [
    { ...base[0], y: 9 },
    { ...base[2], x: 7 },
  ];
  const got = applyOverlay(later, [...d, { id: 'gone', change: { x: 1 } }]);
  assert.deepEqual(
    got.map(i => [i.id, i.x, i.y]),
    [
      ['a', 1.5, 9],
      ['c', 7, 3],
      ['d', 4, 4],
    ],
  );
});

test('copy --overlay keeps only the changes and follows the base', async () => {
  const d = path.join(tmp, 'house');
  fs.cpSync(FIXTURE, d, { recursive: true });
  const run = async (...a) => {
    const lines = [];
    await main([...a, '--folder', d], t => lines.push(t));
    return lines.join('\n');
  };
  const H = () => open(d);
  const base = H().scenario('current');
  const [room] = base.items.filter(i => i.type !== 'door' && i.type !== 'window' && i.type !== 'object');
  assert.match(await run('copy', 'reno', 'Renovation', '--overlay'), /created as an overlay on current/);
  assert.match(await run('scenarios'), /reno .* \(overlay on current\)/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(d, 'scenarios', 'reno.json'), 'utf8')).items, []);
  // a change to the overlay: its file holds that change only
  await run('add', 'object', 'island', 'kind=counter', 'x=2', 'y=5', 'w=2', 'h=0.9', '--scenario', 'reno');
  await run('set', room.id, 'ceilingHeight=3.1', '--scenario', 'reno');
  const raw = JSON.parse(fs.readFileSync(path.join(d, 'scenarios', 'reno.json'), 'utf8'));
  assert.deepEqual(
    raw.items.map(i => (i.change ? `${i.id} changed` : i.removed ? `${i.id} removed` : `${i.id} added`)),
    [`${room.id} changed`, 'island added'],
  );
  assert.equal(raw.items[0].change.ceilingHeight, 3.1);
  // a fix to the base shows in the overlay; what the overlay changed stays its own
  const other = base.items.find(i => i.id !== room.id && i.type !== 'door' && i.type !== 'window');
  await run('set', other.id, 'name=Fixed on site');
  await run('set', room.id, 'name=Renamed in the base');
  const reno = H().scenario('reno');
  assert.equal(reno.items.find(i => i.id === other.id).name, 'Fixed on site');
  assert.equal(reno.items.find(i => i.id === room.id).name, 'Renamed in the base');
  assert.equal(reno.items.find(i => i.id === room.id).ceilingHeight, 3.1);
  assert.ok(reno.items.some(i => i.id === 'island'));
  assert.deepEqual(reno.removedItems, []);
  // removing in the overlay takes the item away there only
  await run('remove', 'island', '--scenario', 'reno');
  await run('remove', other.id, '--scenario', 'reno');
  assert.ok(
    H()
      .scenario('current')
      .items.some(i => i.id === other.id),
  );
  assert.deepEqual(
    H()
      .scenario('reno')
      .removedItems.map(i => i.id),
    [other.id],
  );
  // restore brings an earlier version of the overlay back on top of the base as it is now
  await run('restore', 'v3', '--scenario', 'reno');
  const back = H().scenario('reno');
  assert.ok(back.items.some(i => i.id === 'island'));
  assert.equal(back.items.find(i => i.id === other.id).name, 'Fixed on site');
  // the base cannot go while an overlay stands on it
  await run('copy', 'spare');
  await run('house-set', 'defaultScenario=spare');
  await assert.rejects(run('scenario-remove', 'current'), /reno is an overlay on current/);
});

test('what an overlay says about an item its base lost waits for the item to come back', async () => {
  const d = path.join(tmp, 'waiting');
  fs.cpSync(FIXTURE, d, { recursive: true });
  const run = async (...a) => {
    const lines = [];
    await main([...a, '--folder', d], t => lines.push(t));
    return lines.join('\n');
  };
  const entries = () =>
    JSON.parse(fs.readFileSync(path.join(d, 'scenarios', 'reno.json'), 'utf8')).items.map(i =>
      i.change ? `${i.id} changed` : i.removed ? `${i.id} removed` : `${i.id} added`,
    );
  await run('copy', 'reno', 'Renovation', '--overlay');
  await run('set', 'table', 'name=Island', '--scenario', 'reno');
  await run('remove', 'd-bedroom', '--scenario', 'reno');
  // the base loses both (by mistake, or on the way to a restore), and the overlay is written meanwhile
  await run('remove', 'table');
  await run('remove', 'd-bedroom');
  assert.ok(
    !open(d)
      .scenario('reno')
      .items.some(i => i.id === 'table'),
    'not in the overlay while the base lacks it',
  );
  await run('set', 'living', 'ceilingHeight=3', '--scenario', 'reno');
  assert.deepEqual(entries().sort(), ['d-bedroom removed', 'living changed', 'table changed']);
  // the base gets them back: the renovation still renames one and takes the other away
  await run('restore', 'v1');
  const reno = open(d).scenario('reno');
  assert.equal(reno.items.find(i => i.id === 'table').name, 'Island');
  assert.ok(!reno.items.some(i => i.id === 'd-bedroom'));
  assert.equal(reno.items.find(i => i.id === 'living').ceilingHeight, 3);
  // an item the overlay makes anew under that id settles it: nothing is left waiting
  await run('remove', 'table');
  await run('add', 'object', 'table', 'kind=table', 'x=7', 'y=7', 'w=1', 'h=1', '--scenario', 'reno');
  assert.deepEqual(entries().sort(), ['d-bedroom removed', 'living changed', 'table added']);
  // an earlier version of the overlay comes back whole, with what it changed
  await run('restore', 'v2', '--scenario', 'reno');
  assert.deepEqual(entries(), ['table changed']);
});

test('an overlay that was removed comes back only onto its base', async () => {
  const d = path.join(tmp, 'orphan');
  fs.cpSync(FIXTURE, d, { recursive: true });
  const run = async (...a) => {
    const lines = [];
    await main([...a, '--folder', d], t => lines.push(t));
    return lines.join('\n');
  };
  await run('copy', 'alt', 'Alt');
  await run('copy', 'sub', 'Sub', '--overlay', '--scenario', 'alt');
  await run('set', 'table', 'name=Island', '--scenario', 'sub');
  await run('scenario-remove', 'sub');
  await run('scenario-remove', 'alt');
  await assert.rejects(run('restore', 'v2', '--scenario', 'sub'), e => {
    assert.match(e.message, /sub is an overlay on alt, which is not there: bring alt back first/);
    assert.equal(e.status, 409);
    return true;
  });
  assert.equal(fs.existsSync(path.join(d, 'scenarios', 'sub.json')), false, 'no overlay left standing on nothing');
  await run('restore', 'v1', '--scenario', 'alt');
  await run('restore', 'v2', '--scenario', 'sub');
  assert.equal(
    open(d)
      .scenario('sub')
      .items.find(i => i.id === 'table').name,
    'Island',
  );
});
