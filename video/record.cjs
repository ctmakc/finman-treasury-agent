// Records the demo: headed Chromium in Xvfb, ffmpeg x11grab, scenes timed by the narration.
// usage: NODE_PATH=$(npm root -g) node record.cjs <outdir> <durations.json> [baseUrl]
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const OUT = process.argv[2];
const DUR = Object.fromEntries(JSON.parse(fs.readFileSync(process.argv[3], 'utf8')).map((d) => [d.id, d.dur]));
const BASE = process.argv[4] || 'https://finman-treasury.mmix.biz';
const MIXED = 'DemTRm4sQbLxMywg9XST9TMYRmXfwNH6CCfiU4xb47kR';
const DISPLAY = ':97';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CURSOR = `
(() => {
  const css = document.createElement('style');
  css.textContent = '::-webkit-scrollbar{display:none} #fx-cursor{position:fixed;z-index:2147483647;left:0;top:0;width:22px;height:22px;pointer-events:none;transform:translate(-3px,-2px);transition:none}#fx-ring{position:fixed;z-index:2147483646;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;border:3px solid rgba(14,122,90,.85);pointer-events:none;opacity:0;transform:scale(.4);transition:transform .35s cubic-bezier(.22,1,.36,1),opacity .45s}';
  const add = () => {
    document.head.appendChild(css);
    const c = document.createElement('div'); c.id = 'fx-cursor';
    c.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M3 2l7.5 19 2.6-7.4L21 11z" fill="#10201B" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    const r = document.createElement('div'); r.id = 'fx-ring';
    document.body.append(c, r);
    const pos = JSON.parse(sessionStorage.getItem('fxpos') || '[760,420]');
    c.style.left = pos[0] + 'px'; c.style.top = pos[1] + 'px';
    addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; sessionStorage.setItem('fxpos', JSON.stringify([e.clientX, e.clientY])); }, true);
    addEventListener('mousedown', (e) => { r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px'; r.style.transition = 'none'; r.style.opacity = 1; r.style.transform = 'scale(.4)'; requestAnimationFrame(() => { r.style.transition = ''; r.style.transform = 'scale(1.3)'; r.style.opacity = 0; }); }, true);
  };
  if (document.body) add(); else addEventListener('DOMContentLoaded', add);
})();`;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const xvfb = spawn('Xvfb', [DISPLAY, '-screen', '0', '1920x1080x24', '-nolisten', 'tcp'], { stdio: 'ignore' });
  await sleep(1200);
  const prof = path.join(OUT, 'profile');
  fs.rmSync(prof, { recursive: true, force: true });
  fs.mkdirSync(path.join(prof, 'Default'), { recursive: true });
  fs.writeFileSync(path.join(prof, 'Default', 'Preferences'), JSON.stringify({ translate: { enabled: false }, translate_blocked_languages: ['en', 'ru'], intl: { accept_languages: 'en-US,en' }, browser: { enable_spellchecking: false } }));
  const ctx = await chromium.launchPersistentContext(prof, {
    headless: false,
    executablePath: `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`,
    env: { ...process.env, DISPLAY, LANG: 'en_US.UTF-8', LANGUAGE: 'en_US' },
    viewport: null, locale: 'en-US', timezoneId: 'America/Toronto',
    args: ['--window-position=0,0', '--window-size=1536,864', '--force-device-scale-factor=1.25', '--kiosk', '--disable-infobars',
      '--disable-features=Translate,TranslateUI', '--no-first-run', '--lang=en-US', '--hide-scrollbars', '--disable-session-crashed-bubble'],
  });
  const browser = ctx;
  await ctx.addInitScript(CURSOR);
  const page = ctx.pages()[0] || await ctx.newPage();
  await page.goto('about:blank');
  await page.setContent('<body style="margin:0;background:#F2F4F3"></body>');

  // pre-warm the server so the live check returns quickly on camera
  await fetch(`${BASE}/api/analyze?address=${MIXED}&monthlyBurnUsd=20000&memo=0`).catch(() => {});

  const raw = path.join(OUT, 'raw.mp4');
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'x11grab', '-draw_mouse', '0', '-framerate', '30', '-video_size', '1920x1080', '-i', DISPLAY,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', raw], { stdio: ['pipe', 'ignore', 'inherit'] });
  while (!fs.existsSync(raw) || fs.statSync(raw).size < 1000) await sleep(50);
  await sleep(2500);
  // sync flash: pure green for 600 ms, the build finds it and aligns the audio to it
  await page.setContent('<body style="margin:0;background:#00FF00"></body>');
  await sleep(600);
  const t0 = Date.now();
  await page.setContent('<body style="margin:0;background:#F2F4F3"></body>');
  const scenes = [];
  const mouse = { x: 760, y: 420 };
  const move = async (x, y, ms = 700) => {
    const steps = Math.max(8, Math.round(ms / 16)); const sx = mouse.x; const sy = mouse.y;
    for (let i = 1; i <= steps; i++) {
      const k = i / steps; const e = 1 - Math.pow(1 - k, 3);
      await page.mouse.move(sx + (x - sx) * e, sy + (y - sy) * e);
      await sleep(ms / steps);
    }
    mouse.x = x; mouse.y = y;
  };
  const moveTo = async (sel, ms = 700, dx = 0.5, dy = 0.5) => {
    const b = await page.locator(sel).first().boundingBox();
    if (b) await move(b.x + b.width * dx, b.y + b.height * dy, ms);
  };
  const scrollTo = async (sel, offset = 90, ms = 900) => {
    await page.evaluate(async ({ sel, offset, ms }) => {
      const el = document.querySelector(sel); if (!el) return;
      const from = scrollY; const to = Math.max(0, el.getBoundingClientRect().top + scrollY - offset); const t = performance.now();
      await new Promise((res) => { const f = (n) => { const k = Math.min(1, (n - t) / ms); const e = k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; scrollTo(0, from + (to - from) * e); k < 1 ? requestAnimationFrame(f) : res(); }; requestAnimationFrame(f); });
    }, { sel, offset, ms });
  };
  async function scene(id, fn, pad = 450) {
    const start = (Date.now() - t0) / 1000;
    scenes.push({ id, start });
    console.log(`${id} @ ${start.toFixed(2)}s`);
    const until = Date.now() + DUR[id] * 1000 + pad;
    await fn();
    const left = until - Date.now();
    if (left > 0) await sleep(left);
  }

  await scene('hero', async () => {
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await sleep(2500);
    await move(1300, 420, 1600); await sleep(1500);
    await move(1500, 520, 1800); await sleep(2500);
    await moveTo('h1', 1400);
  });
  await scene('form', async () => {
    await moveTo('#address', 900, 0.3);
    await page.mouse.down(); await page.mouse.up();
    await page.locator('#address').pressSequentially(MIXED, { delay: 28 });
    await moveTo('[name=monthlyBurnUsd]', 700, 0.4);
    await page.locator('[name=monthlyBurnUsd]').click({ clickCount: 3 });
    await page.locator('[name=monthlyBurnUsd]').pressSequentially('20000', { delay: 90 });
    await sleep(500);
    await moveTo('#go', 800);
    await page.mouse.down(); await page.mouse.up();
  }, 200);
  await scene('log', async () => {
    await page.locator('#result').waitFor({ state: 'visible', timeout: 60000 });
    await sleep(900);
    await scrollTo('#result', 70, 700);
    await sleep(600);
    await moveTo('#log li:nth-child(1) span:nth-child(2)', 900, 0.3);
    await sleep(2200);
    await moveTo('#log li:nth-child(2) span:nth-child(2)', 700, 0.4);
    await sleep(2600);
    await moveTo('#log li:nth-child(3) span:nth-child(2)', 700, 0.4);
  });
  await scene('runway', async () => {
    await scrollTo('#ruler', 150, 1000);
    await moveTo('#totals div:nth-child(1) dd', 900, 0.4); await sleep(3200);
    await moveTo('#totals div:nth-child(2) dd', 700, 0.4); await sleep(3200);
    await moveTo('#ruler .bar-s', 800, 0.9); await sleep(1500);
    await moveTo('#ruler .floor', 900, 0.5);
  });
  await scene('checks', async () => {
    await scrollTo('#checks', 120, 900);
    await moveTo('#checks li:nth-child(3) .d', 900, 0.3); await sleep(4500);
    await moveTo('#checks li:nth-child(4) .d', 800, 0.4);
  });
  await scene('proposal', async () => {
    await scrollTo('#proposal', 110, 900);
    await moveTo('#proposal .verdict', 900, 0.6); await sleep(4200);
    await moveTo('#proposal p:nth-child(2)', 800, 0.5); await sleep(4200);
    await moveTo('#proposal pre', 900, 0.4);
  });
  await scene('memo', async () => {
    fetch(`${BASE}/api/analyze?address=HJDzApv7os9GhYStrgobMjzh7guweq8SMRSip9AU3Jt3&monthlyBurnUsd=50000&memo=0`).catch(() => {});
    await scrollTo('#memo', 160, 900);
    await moveTo('#grounding', 800, 0.4); await sleep(2800);
    const chips = page.locator('#memo .chip');
    const n = await chips.count();
    for (const i of [0, 3, Math.min(n - 1, 8)]) {
      const b = await chips.nth(i).boundingBox();
      if (b) { await move(b.x + b.width / 2, b.y + b.height / 2, 800); await sleep(2300); }
    }
    await move(mouse.x + 200, mouse.y + 120, 600);
  });
  await scene('facts', async () => {
    await scrollTo('.facts', 140, 900);
    await moveTo('.facts summary', 700, 0.2);
    await page.mouse.down(); await page.mouse.up();
    await sleep(600);
    await scrollTo('.facts', 90, 900);
    await move(1300, 600, 900);
  }, 300);
  await scene('stable', async () => {
    await scrollTo('#top', 0, 900);
    await moveTo('#examples button:nth-of-type(2)', 800);
    await page.mouse.down(); await page.mouse.up();
    await page.waitForFunction(() => document.querySelector('#address').value.startsWith('HJDz') && !document.querySelector('#result').hidden, null, { timeout: 60000 });
    await sleep(800);
    await scrollTo('#checks', 120, 900);
    await sleep(1600);
    await scrollTo('#proposal', 260, 700);
  }, 300);
  await scene('watch', async () => {
    await scrollTo('#watch', 80, 1100);
    await moveTo('.wrow:nth-child(1) svg', 900); await sleep(3000);
    await moveTo('#events li:nth-child(1)', 900, 0.3);
  });
  await scene('close', async () => {
    await scrollTo('#top', 0, 1400);
    await sleep(800);
    await moveTo('.hero-chart', 1200, 0.6); await sleep(3500);
    await moveTo('h1', 1200, 0.5);
  }, 1200);

  const total = (Date.now() - t0) / 1000;
  ff.stdin.write('q'); await new Promise((r) => ff.on('close', r));
  fs.writeFileSync(path.join(OUT, 'scenes.json'), JSON.stringify({ scenes, total }, null, 1));
  console.log('total', total.toFixed(1));
  await browser.close(); xvfb.kill();
})().catch((e) => { console.error(e); process.exit(1); });
