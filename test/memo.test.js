const test = require('node:test');
const assert = require('node:assert');
const { groundingCheck, templateMemo } = require('../lib/memo');
const { usd, numbersIn } = require('../lib/format');

const facts = [
  { id: 'F1', key: 'total', label: 'Treasury value', value: 125000, display: '$125,000', source: 'x' },
  { id: 'F2', key: 'stable', label: 'Stablecoins', value: 40000, display: '$40,000', source: 'x' },
  { id: 'F3', key: 'runway', label: 'Runway', value: 4, display: '4.0 months', source: 'x' },
];

test('accepts a memo whose figures all come from the fact sheet', () => {
  const g = groundingCheck('The treasury holds $125,000 [F1]; stablecoins are $40,000 [F2], so runway is 4.0 months [F3].', facts);
  assert.equal(g.ok, true);
  assert.deepEqual(g.invented, []);
});

test('rejects a memo with an invented figure', () => {
  const g = groundingCheck('The treasury holds $125,000 [F1] and grew 12% last week.', facts);
  assert.equal(g.ok, false);
  assert.deepEqual(g.invented, ['12']);
});

test('rejects references to facts that do not exist', () => {
  const g = groundingCheck('The treasury holds $125,000 [F9].', facts);
  assert.equal(g.ok, false);
});

test('rejects a memo with no fact references at all', () => {
  assert.equal(groundingCheck('Everything looks fine.', facts).ok, false);
});

test('method numbers (30-day window) are allowed', () => {
  assert.equal(groundingCheck('Worst 30-day fall; holds $125,000 [F1].', facts).ok, true);
});

test('template memo always passes its own grounding check', () => {
  const t = templateMemo({ facts, checks: [], proposal: null });
  const g = groundingCheck(t, facts);
  assert.deepEqual(g.invented, []);
});

test('usd formatting and number extraction agree', () => {
  assert.equal(usd(1234567.89), '$1,234,568');
  assert.equal(usd(0), '$0');
  assert.deepEqual(numbersIn('$1,234,568 and 4.5%').map((n) => n.value), [1234568, 4.5]);
});
