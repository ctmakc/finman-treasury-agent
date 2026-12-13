// Number formatting shared by the agent, the memo validator and the UI.
function usd(v) {
  if (v == null || !isFinite(v)) return 'n/a';
  if (v === 0) return '$0';
  const a = Math.abs(v);
  const digits = a >= 1000 ? 0 : a >= 1 ? 2 : a >= 0.01 ? 4 : 6;
  return (v < 0 ? '-$' : '$') + a.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
function pct(v, d = 1) { return v == null || !isFinite(v) ? 'n/a' : `${v.toFixed(d)}%`; }
function num(v, d = 2) {
  if (v == null || !isFinite(v)) return 'n/a';
  const a = Math.abs(v);
  const dd = a >= 1000 ? 0 : a >= 1 ? d : 4;
  return v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: dd });
}
function months(v) { return v == null || !isFinite(v) ? 'n/a' : `${v >= 100 ? Math.round(v) : v.toFixed(1)} months`; }

// Pull every numeric value out of a string: "$1,234.5" -> 1234.5, "12.3%" -> 12.3
function numbersIn(text) {
  const out = [];
  const re = /-?\$?\d[\d,]*(?:\.\d+)?/g;
  let m;
  while ((m = re.exec(text))) {
    const n = Number(m[0].replace(/[$,]/g, ''));
    if (isFinite(n)) out.push({ raw: m[0], value: n, index: m.index });
  }
  return out;
}

module.exports = { usd, pct, num, months, numbersIn };
