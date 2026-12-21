const test = require('node:test');
const assert = require('node:assert/strict');
const sync = require('../sync-core.js');

const plan = (id, updatedAt, extra = {}) => ({ id, time: '09:00', title: `plan ${id}`, category: 'home', done: false, updatedAt, ...extra });
const NOW = 1_800_000_000_000;

test('plans added on different devices are both kept', () => {
  const merged = sync.mergeDocs(
    { plans: { '2030-01-01': [plan('a', 100)] }, household: null },
    { plans: { '2030-01-01': [plan('b', 200)] }, household: null },
    NOW
  );
  assert.deepEqual(merged.plans['2030-01-01'].map(p => p.id), ['a', 'b']);
});

test('the newest edit of the same plan wins', () => {
  const older = plan('a', 100, { title: 'old' });
  const newer = plan('a', 200, { title: 'new' });
  assert.equal(sync.mergePlanLists([older], [newer])[0].title, 'new');
  assert.equal(sync.mergePlanLists([newer], [older])[0].title, 'new');
});

test('a removal newer than an edit wins, and an edit newer than a removal brings the plan back', () => {
  const edited = plan('a', 100);
  const removed = plan('a', 200, { deleted: true });
  assert.equal(sync.mergePlanLists([edited], [removed])[0].deleted, true);
  const restored = plan('a', 300);
  assert.equal(sync.mergePlanLists([removed], [restored])[0].deleted, undefined);
});

test('merging is commutative and idempotent', () => {
  const a = { plans: { '2030-01-01': [plan('a', 100), plan('c', 50, { deleted: true })] }, household: { name: 'A', updatedAt: 5 } };
  const b = { plans: { '2030-01-01': [plan('a', 100, { title: 'other' }), plan('b', 10)], '2030-01-02': [] }, household: { name: 'B', updatedAt: 9 } };
  const ab = sync.mergeDocs(a, b, NOW);
  const ba = sync.mergeDocs(b, a, NOW);
  assert.equal(sync.canonical(ab), sync.canonical(ba));
  assert.equal(sync.canonical(sync.mergeDocs(ab, b, NOW)), sync.canonical(ab));
  assert.equal(sync.canonical(sync.mergeDocs(ab, ab, NOW)), sync.canonical(ab));
});

test('an empty day is kept so cleared days are not refilled with sample plans', () => {
  const merged = sync.mergeDocs({ plans: { '2030-01-01': [] }, household: null }, { plans: {}, household: null }, NOW);
  assert.deepEqual(merged.plans['2030-01-01'], []);
});

test('old tombstones are dropped, recent ones kept', () => {
  const merged = sync.mergeDays(
    { '2030-01-01': [plan('old', NOW - sync.TOMBSTONE_MS - 1, { deleted: true }), plan('recent', NOW - 1000, { deleted: true })] },
    {},
    NOW
  );
  assert.deepEqual(merged['2030-01-01'].map(p => p.id), ['recent']);
});

test('the household name with the newest change wins', () => {
  assert.equal(sync.mergeHousehold({ name: 'A', updatedAt: 1 }, { name: 'B', updatedAt: 2 }).name, 'B');
  assert.equal(sync.mergeHousehold({ name: 'A', updatedAt: 3 }, { name: 'B', updatedAt: 2 }).name, 'A');
  assert.equal(sync.mergeHousehold(null, { name: 'B', updatedAt: 2 }).name, 'B');
  assert.equal(sync.mergeHousehold(null, null), null);
});

test('a plan with no updatedAt counts as time 0, so a removal beats it in either merge order', () => {
  const starter = { id: 's', time: '09:00', title: 'starter', category: 'home', done: false };
  const removal = plan('s', 500, { deleted: true });
  assert.equal(sync.mergePlanLists([starter], [removal])[0].deleted, true);
  assert.equal(sync.mergePlanLists([removal], [starter])[0].deleted, true);
  const edit = plan('s', 700, { title: 'edited' });
  assert.equal(sync.mergePlanLists([starter], [edit])[0].title, 'edited');
  assert.equal(sync.mergePlanLists([edit], [starter])[0].title, 'edited');
});

test('canonical form ignores plan order and extra fields', () => {
  const x = { plans: { '2030-01-01': [plan('b', 1), plan('a', 2)] }, household: null };
  const y = { plans: { '2030-01-01': [{ ...plan('a', 2), junk: 1 }, plan('b', 1)] }, household: null };
  assert.equal(sync.canonical(x), sync.canonical(y));
});

test('who a plan is for travels with the plan and follows the newest edit', () => {
  const merged = sync.mergePlanLists([plan('a', 100, { person: 'ann' })], [plan('a', 200, { person: 'bo' })]);
  assert.equal(merged[0].person, 'bo');
  const cleared = sync.mergePlanLists([plan('a', 300)], [plan('a', 200, { person: 'bo' })]);
  assert.equal(cleared[0].person, undefined);
});

test('the family list with the newest change wins, in either merge order', () => {
  const older = { list: [{ id: 'm1', name: 'Ann', color: 'green' }], updatedAt: 100 };
  const newer = { list: [{ id: 'm1', name: 'Ann', color: 'blue' }, { id: 'm2', name: 'Bo', color: 'pink' }], updatedAt: 200 };
  assert.deepEqual(sync.mergeMembers(older, newer), newer);
  assert.deepEqual(sync.mergeMembers(newer, older), newer);
  assert.equal(sync.mergeMembers(null, null), null);
  assert.deepEqual(sync.mergeMembers(older, null), older);
});

test('documents from before family members existed still merge and compare', () => {
  const oldDoc = { plans: { '2030-01-01': [plan('a', 100)] }, household: null };
  const merged = sync.mergeDocs(oldDoc, { plans: {}, household: null, members: null }, NOW);
  assert.equal(merged.members, null);
  assert.equal(sync.canonical(oldDoc), sync.canonical({ ...oldDoc, members: null }));
  const withMembers = { ...oldDoc, members: { list: [{ id: 'm1', name: 'Ann', color: 'green' }], updatedAt: 5 } };
  assert.notEqual(sync.canonical(oldDoc), sync.canonical(withMembers));
  assert.deepEqual(sync.toWire(withMembers).members.list[0], { id: 'm1', name: 'Ann', color: 'green' });
});

const rule = (id, updatedAt, extra = {}) => ({ id, title: `rule ${id}`, time: '08:00', category: 'home', repeat: 'daily', start: '2030-01-01', updatedAt, ...extra });

test('repeat rules added on different devices are both kept', () => {
  const merged = sync.mergeRules([rule('a', 100)], [rule('b', 200)]);
  assert.deepEqual(merged.map(r => r.id), ['a', 'b']);
});

test('the newest change to a repeat rule wins in either order, including stopping it', () => {
  const stopped = rule('a', 300, { end: '2030-02-01' });
  const edited = rule('a', 200, { title: 'edited' });
  assert.equal(sync.mergeRules([edited], [stopped])[0].end, '2030-02-01');
  assert.equal(sync.mergeRules([stopped], [edited])[0].end, '2030-02-01');
  const removed = rule('a', 400, { deleted: true });
  assert.equal(sync.mergeRules([stopped], [removed])[0].deleted, true);
  assert.equal(sync.mergeRules([removed], [stopped])[0].deleted, true);
});

test('merging documents merges their repeat rules, and old documents without any still work', () => {
  const a = { plans: {}, household: null, members: null, recurring: [rule('a', 100)] };
  const b = { plans: {}, household: null, members: null };
  const merged = sync.mergeDocs(a, b, NOW);
  assert.equal(merged.recurring.length, 1);
  assert.equal(sync.canonical(b), sync.canonical({ ...b, recurring: [] }));
  assert.notEqual(sync.canonical(a), sync.canonical(b));
  assert.equal(sync.toWire(a).recurring[0].repeat, 'daily');
});

const item = (id, updatedAt, extra = {}) => ({ id, text: `item ${id}`, done: false, updatedAt, ...extra });

test('shopping items added on different devices are both kept', () => {
  const merged = sync.mergeShopping([item('a', 100)], [item('b', 200)], NOW);
  assert.deepEqual(merged.map(i => i.id), ['a', 'b']);
});

test('ticking an item off or removing it follows the newest change, in either order', () => {
  const T = NOW - 10_000;
  const bought = item('a', T + 200, { done: true });
  const removed = item('a', T + 300, { deleted: true });
  assert.equal(sync.mergeShopping([item('a', T + 100)], [bought], NOW)[0].done, true);
  assert.equal(sync.mergeShopping([bought], [item('a', T + 100)], NOW)[0].done, true);
  assert.equal(sync.mergeShopping([bought], [removed], NOW)[0].deleted, true);
  assert.equal(sync.mergeShopping([removed], [bought], NOW)[0].deleted, true);
});

test('old removed shopping items are dropped, recent ones kept', () => {
  const old = item('old', NOW - sync.TOMBSTONE_MS - 1000, { deleted: true });
  const recent = item('recent', NOW - 1000, { deleted: true });
  assert.deepEqual(sync.mergeShopping([old, recent], [], NOW).map(i => i.id), ['recent']);
});

test('documents without a shopping list still merge and compare', () => {
  const a = { plans: {}, household: null, members: null, recurring: [], shopping: [item('a', 100)] };
  const b = { plans: {}, household: null, members: null };
  assert.equal(sync.mergeDocs(a, b, NOW).shopping.length, 1);
  assert.equal(sync.canonical(b), sync.canonical({ ...b, shopping: [] }));
  assert.notEqual(sync.canonical(a), sync.canonical(b));
  assert.equal(sync.toWire(a).shopping[0].text, 'item a');
});
