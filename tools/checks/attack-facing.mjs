// Fixed preview scenario: a new windup begins while the previous strike direction is still locked.
// Run after npm run build. All changes are made in a fresh browser context.
import assert from 'node:assert/strict';
import * as L from './fix-a-lib.mjs';

const srv = await L.startServer();
try {
  const browser = await L.launch();
  try {
    for (const renderer of ['2d', 'hd2d-full']) {
      const ctx = await L.newCtx(browser, L.VIEWS.desktop);
      try {
        const page = await ctx.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        const url = new URL(srv.url);
        url.searchParams.set('preview', '1');
        url.searchParams.set('renderer', renderer);
        await L.boot(page, url.href);
        await page.waitForFunction(() => __mistvaleDoll?.().ready && __mistvaleDetails?.().ready, null, { timeout: 60000 });
        const samples = await page.evaluate(() => {
          const g = __mistvaleGame.state, view = __mistvaleView;
          g.paused = true;
          const foe = g.enemies[0];
          const start = g.time + 5;
          view.lookAt(-10, 2, 2);
          for (const [i, h] of g.hunters.entries()) {
            Object.assign(h, { x: -11 + i * .75, z: 2, atkAt: start, atkX: -9 + i * .75, atkZ: 0,
              hp: h.maxHp, hitAt: -100, skillAt: -100, targetId: foe.id, status: '戰鬥中', attackTimer: .01 });
          }
          Object.assign(foe, { x: -15, z: 5, hp: 100 });
          return [.0, .18, .35, .37, .4, .43, .45, .5].map(age => {
            g.time = start + age;
            view.update(.033, g);
            const facing = __mistvaleFacing();
            return { age, heroes: g.hunters.map(h => {
              const f = facing[h.id];
              return { cls: h.classId, pose: f?.pose, dir: f?.doll?.dir, drawn: f?.t === g.time,
                attackUnchanged: h.atkAt === start && h.attackTimer === .01 };
            }) };
          });
        });
        for (const { age, heroes } of samples) {
          assert.equal(heroes.length, 6);
          const [pose, dir] = age < .36 ? ['strike', 1] : ['windup', 3];
          for (const h of heroes) assert.deepEqual([h.pose, h.dir, h.drawn, h.attackUnchanged],
            [pose, dir, true, true], renderer + ' ' + h.cls + ' at ' + age + 's');
        }
        assert.deepEqual(errors, []);
        console.log('PASS ' + renderer + ': 48 pose and direction samples');
      } finally { await ctx.close(); }
    }
  } finally { await browser.close(); }
} finally { srv.stop(); }
