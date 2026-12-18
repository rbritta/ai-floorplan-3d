// What the recording captions say about a change: the pure part of app/record.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changes, captionLines } from '../app/record.js';
import { stringsFor } from '../app/strings.js';

const T = stringsFor('en');
const sofa = { id: 'sofa', name: 'Sofa', type: 'object', x: 2, y: 2, w: 2, h: 1, order: 1 },
  rug = { id: 'rug', name: 'Rug', type: 'object', x: 2, y: 3, w: 2, h: 1.5 },
  tv = { id: 'tv', name: 'TV', type: 'object', x: 2, y: 5, w: 1.6, h: 0.1 };

test('changes says what was added, taken away and changed, field by field', () => {
  const ch = changes([sofa, rug], [{ ...sofa, x: 3, color: '#eee', order: 9 }, tv]);
  assert.deepEqual(
    ch.added.map(i => i.id),
    ['tv'],
  );
  assert.deepEqual(
    ch.removed.map(i => i.id),
    ['rug'],
  );
  assert.deepEqual(ch.changed, [{ item: { ...sofa, x: 3, color: '#eee', order: 9 }, fields: ['x', 'color'] }]);
  assert.deepEqual(changes([sofa], [{ ...sofa }]), { added: [], removed: [], changed: [] });
});

test('captions name the pieces and tell the fields in words; alike changes share a line', () => {
  const moved = [sofa, rug, tv].map(i => ({ ...i, x: i.x + 1 }));
  assert.deepEqual(captionLines(changes([sofa, rug, tv], moved), T), ['Sofa and 2 more: position']);
  assert.deepEqual(captionLines(changes([sofa], [{ ...sofa, w: 3, h: 1.2, color: '#fff' }, tv]), T), [
    'New: TV',
    'Sofa: size, colour',
  ]);
  assert.deepEqual(captionLines(changes([sofa, rug], []), T), ['Removed: Sofa, Rug']);
  // more lines than fit: the last says how many changes are left
  const many = Array.from({ length: 8 }, (_, i) => ({ id: 'p' + i, name: 'P' + i, x: 0 }));
  const lines = captionLines(
    changes(
      many,
      many.map((p, i) => ({ ...p, ['f' + i]: 1 })),
    ),
    T,
    3,
  );
  assert.equal(lines.length, 3);
  assert.equal(lines[2], '…and 6 more changes');
});
