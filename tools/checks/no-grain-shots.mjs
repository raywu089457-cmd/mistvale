// no-grain-shots.mjs — 截圖與量幀時間(像素顆粒 / 俯仰鈕 / 破圖修正的驗收用)
// 用法: TARGET=http://127.0.0.1:5089/?preview=1 OUT=output/no-grain node tools/checks/no-grain-shots.mjs [before|after]
//   before = 舊畫面(dither 開、場景解析度固定);after = 預設(dither 關、放大時解析度提高)
import * as L from './fix-a-lib.mjs';
import fs from 'node:fs';
const mode = process.argv[2] || 'after';
const OUT = process.env.OUT || 'output/no-grain'; fs.mkdirSync(OUT, { recursive: true });
const srv = await L.startServer();
const url = srv.url + (srv.url.includes('?') ? '' : '?preview=1');
const b = await L.launch();
const res = {};
const frame = async (page, ms = 3000) => page.evaluate(ms => new Promise(r => { const ts = []; let last = performance.now(), t0 = last; const f = t => { ts.push(t - last); last = t; if (t - t0 < ms) requestAnimationFrame(f); else { ts.sort((a, b) => a - b); r({ avg: +(ts.reduce((a, b) => a + b, 0) / ts.length).toFixed(2), p95: +ts[Math.floor(ts.length * .95)].toFixed(2), n: ts.length }); } }; requestAnimationFrame(f); }), ms);
async function setup(page) {
  await page.evaluate(m => { const h = __mistvaleView.hd2dRenderer(); if (m === 'before') { h.setSceneBoost(false); h.setDither(true); } else { h.setSceneBoost(true); h.setDither(false); } }, mode);
}
for (const [name, v] of Object.entries({ p370: { w: 370, h: 800, mobile: true }, p390: { w: 390, h: 844, mobile: true }, d1440: { w: 1440, h: 900 } })) {
  const ctx = await L.newCtx(b, v); const page = await ctx.newPage();
  await L.boot(page, url); await setup(page);
  await page.waitForTimeout(1200);
  if (name !== 'p370') await page.screenshot({ path: `${OUT}/${mode}-${name}-default.png` });
  res[name + '-default'] = await frame(page);
  await page.evaluate(() => { const W = __mistvaleView; W.focus('bounty'); W.zoomTo(5.4); });
  await page.waitForTimeout(1800); await setup(page); await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/${mode}-${name}-zoomed.png` });
  res[name + '-zoomed'] = await frame(page);
  res[name + '-sceneRes'] = await page.evaluate(() => __mistvaleView.hd2dRenderer().angleState().sceneRes);
  if (mode === 'after') {
    await page.evaluate(() => { __mistvaleView.zoomTo(1.5); }); await page.waitForTimeout(800);
    await page.evaluate(() => document.querySelector('#hd2d-cam [data-action=camMenu]').click()); await page.waitForTimeout(400);
    if (name !== 'p390') await page.screenshot({ path: `${OUT}/after-${name}-cam-open.png`, clip: { x: 0, y: v.h - 160, width: Math.min(v.w, 600), height: 160 } });
  }
  await ctx.close();
}
console.log(JSON.stringify(res, null, 1));
await b.close(); srv.stop();
