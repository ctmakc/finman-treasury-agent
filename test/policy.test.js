const test = require('node:test');
const assert = require('node:assert');
const { readPolicy, DEFAULT_POLICY } = require('../lib/agent');
const { isAddress } = require('../lib/solana');

test('policy falls back to defaults and clamps bad input', () => {
  assert.deepEqual(readPolicy({}), DEFAULT_POLICY);
  const p = readPolicy({ monthlyBurnUsd: '-5', maxSingleAssetPct: '500', minRunwayMonths: '9' });
  assert.equal(p.monthlyBurnUsd, DEFAULT_POLICY.monthlyBurnUsd);
  assert.equal(p.maxSingleAssetPct, 100);
  assert.equal(p.minRunwayMonths, 9);
});

test('address validation', () => {
  assert.equal(isAddress('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'), true);
  assert.equal(isAddress('0xabc'), false);
  assert.equal(isAddress('not an address'), false);
});
