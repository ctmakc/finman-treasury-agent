// CLI: run the agent once and print the result.
// usage: node scripts/check.js <address> [monthlyBurnUsd]
const { analyze } = require('../lib/agent');
const [address, burn] = process.argv.slice(2);
if (!address) { console.error('usage: node scripts/check.js <solana address> [monthly burn USD]'); process.exit(1); }
analyze(address, { monthlyBurnUsd: burn }).then((r) => {
  for (const t of r.trace) console.log(`${t.step.padEnd(8)} ${t.detail}`);
  console.log('\nChecks:');
  for (const c of r.checks) console.log(`  [${c.status}] ${c.title}: ${c.detail}`);
  if (r.proposal) console.log('\nProposal:\n' + r.proposal.squadsDraft);
  if (r.memo) console.log(`\nMemo (${r.memo.mode}):\n${r.memo.text}`);
}).catch((e) => { console.error(e.message); process.exit(1); });
