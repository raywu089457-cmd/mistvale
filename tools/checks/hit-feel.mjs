// hit-feel.mjs — 2026-12-15: the 8 hit-feedback toggles in Settings → 手感與聲音.
//   Every toggle flips state.settings (feel.* + shake), 全關 turns all 8 off, 全開 turns all 8 on,
//   a single toggle only changes itself, and __mistvaleFeel() (pixel-world) mirrors the state.
//   Self-hosts a temp server (TARGET='').
import * as L from './fix-a-lib.mjs';
const srv = await L.startServer(); const browser = await L.launch();
const ctx = await L.newCtx(browser, { w: 1280, h: 800 }); const page = await ctx.newPage();
const errs = []; page.on('pageerror', e => errs.push(String(e)));
const KEYS = ['hitstop', 'hitflash', 'knockback', 'spark', 'particles', 'trail', 'numbers'];
const fails = []; const ok = (cond, m) => { if (!cond) fails.push(m); console.log((cond ? 'ok   ' : 'FAIL ') + m); };
try {
  await L.boot(page, srv.url + '?preview=1');
  await L.act(page, 'settings'); await page.waitForTimeout(350);
  const info = await page.evaluate((KEYS) => {
    const rows = [...document.querySelectorAll('#modal [data-action="setOpt"][data-key^="feel."]')];
    const keys = [...new Set(rows.map(b => b.dataset.key))];
    return { keys, allOn: globalThis.__mistvaleFeel ? globalThis.__mistvaleFeel() : null, hasAll: !!document.querySelector('#modal [data-action="setAllFeel"]') };
  }, KEYS);
  ok(KEYS.every(k => info.keys.includes('feel.' + k)), 'settings modal shows 7 feel.* toggle rows: ' + info.keys.join(','));
  ok(info.hasAll, 'settings modal shows 全部 開/關 master buttons');
  ok(info.allOn && KEYS.concat('shake').every(k => info.allOn[k] === true), 'default: all 8 feedback switches on ' + JSON.stringify(info.allOn));
  const click = async sel => { await page.evaluate(s => document.querySelector(s)?.click(), sel); await page.waitForTimeout(250); };
  await click('#modal [data-action="setAllFeel"][data-value="0"]');
  let f = await page.evaluate(() => ({ feel: globalThis.__mistvaleFeel(), s: globalThis.__mistvaleGame.state.settings }));
  ok(KEYS.concat('shake').every(k => f.feel[k] === false), '全部關: __mistvaleFeel reports all 8 off');
  ok(KEYS.every(k => f.s.feel[k] === false) && f.s.shake === false, '全部關: settings.feel + settings.shake persisted in state');
  await click('#modal [data-action="setOpt"][data-key="feel.knockback"][data-value="1"]');
  f = await page.evaluate(() => ({ feel: globalThis.__mistvaleFeel(), s: globalThis.__mistvaleGame.state.settings }));
  ok(f.feel.knockback === true && f.s.feel.knockback === true, 'single toggle: feel.knockback back on');
  ok(KEYS.filter(k => k !== 'knockback').every(k => f.feel[k] === false) && f.feel.shake === false, 'single toggle: the other 7 stay off');
  await click('#modal [data-action="setAllFeel"][data-value="1"]');
  f = await page.evaluate(() => globalThis.__mistvaleFeel());
  ok(KEYS.concat('shake').every(k => f[k] === true), '全部開: all 8 back on');
  // toggle survives into a simulated save/load round-trip through the game API
  const rt = await page.evaluate(() => { const g = globalThis.__mistvaleGame; g.setSetting('feel.trail', false); const re = g.loadSave(JSON.stringify(g.serialize())); return { ok: re.ok, trail: g.state.settings.feel.trail }; });
  ok(rt.ok === true && rt.trail === false, 'feel.trail=false survives save/load round-trip');
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs[0].slice(0, 120) : ''));
} catch (e) { fails.push(String(e)); console.log('FAIL exception ' + (e && e.stack || e)); }
await ctx.close().catch(() => {}); await browser.close(); srv.stop();
console.log(fails.length ? `FAIL hit-feel: ${fails.length} 項失敗` : 'PASS hit-feel: 8 項打擊回饋開關（全開／全關／單項／存讀檔）');
process.exit(fails.length ? 1 : 0);
