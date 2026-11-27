// gpu-frame.mjs — 量每幀實際 GPU 完成時間(rAF 本身被 vsync/節流卡住,看不出差別)。
// 做法:每個 rAF 裡遊戲畫完後,對 WebGL 畫布 readPixels 1 像素強迫等 GPU 做完,記錄等待時間。
// 用法: TARGET=http://127.0.0.1:5089/?preview=1 node tools/checks/gpu-frame.mjs
import * as L from './fix-a-lib.mjs';
const srv = await L.startServer();
const url = srv.url + (srv.url.includes('?') ? '' : '?preview=1');
const b = await L.launch();
const out = {};
const modes = { before: [false, true], after: [true, false] };   // [sceneBoost, dither]
for (const [name, v] of Object.entries({ desktop: { w: 1440, h: 900 }, touch: { w: 370, h: 800, mobile: true } })) {
  const ctx = await L.newCtx(b, v); const page = await ctx.newPage();
  await L.boot(page, url);
  out[name] = { gpu: await page.evaluate(() => { const c = [...document.querySelectorAll('canvas')].find(c => { try { return !!c.getContext('webgl2'); } catch { return false; } }); const gl = c.getContext('webgl2'); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a'; }) };
  for (const [mode, [boost, dither]] of Object.entries(modes)) {
    for (const zoom of ['default', 'zoomed']) {
      await page.evaluate(([boost, dither, zoom]) => { const W = __mistvaleView, h = W.hd2dRenderer(); h.setSceneBoost(boost); h.setDither(dither); if (zoom === 'zoomed') { W.focus('bounty'); W.zoomTo(5.4); } else { W.zoomTo(1.5); } }, [boost, dither, zoom]);
      await page.waitForTimeout(1500);
      out[name][`${mode}-${zoom}`] = await page.evaluate(() => new Promise(res => {
        const c = [...document.querySelectorAll('canvas')].find(c => { try { return !!c.getContext('webgl2'); } catch { return false; } });
        const gl = c.getContext('webgl2'); const px = new Uint8Array(4); const ts = []; let n = 0;
        const f = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); const t = performance.now(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); ts.push(performance.now() - t); if (++n < 240) requestAnimationFrame(f); else { ts.sort((a, b) => a - b); res({ avgMs: +(ts.reduce((a, b) => a + b, 0) / ts.length).toFixed(2), p50: +ts[120].toFixed(2), p95: +ts[228].toFixed(2), sceneRes: __mistvaleView.hd2dRenderer().angleState().sceneRes }); } };
        requestAnimationFrame(f);
      }));
    }
  }
  await ctx.close();
}
console.log(JSON.stringify(out, null, 1));
await b.close(); srv.stop();
