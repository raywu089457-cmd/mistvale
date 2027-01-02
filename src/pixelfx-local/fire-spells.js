// Fire school variants for Mistvale's PixelFX pool. The floor pass writes terrain
// decals, the air pass projects each upright flame or projectile at its own depth.
import { band, clamp, ease, hex, noise, smooth, TAU, resolveOptions } from '../pixelfx/core/index.js';
import { setDepth } from '../pixelfx/fx/_iso.js';
import { BACK_LAYERS, flameBlade, flameTongue } from '../pixelfx/fx/fire/_lib.js';
import * as cyclone from '../pixelfx/fx/fire/cinder-cyclone-iso.js';
import * as meteor from '../pixelfx/fx/fire/meteor-iso.js';
import * as nuke from '../pixelfx/fx/explosions/nuke-iso.js';
import * as blast from '../pixelfx/fx/explosions/ground-blast.js';
import { SPEC_BY_ID } from '../pixel-skills.js';

const [cycloneSkill,bolt,repulse,fall] = SPEC_BY_ID.sorcerer_fire.skills;
const warRing = SPEC_BY_ID.berserker_quake.skills[2];

// Several schools use the same base effects. Only replace fire casts, including
// the two different skill animations sharing the fire-ring event.
export function fireFxKey(event, caster) {
  if (event.school !== 'fire') return null;
  switch (event.fxId) {
    case cycloneSkill.fxId: return cycloneSkill.id;
    case bolt.fxId: return bolt.id;
    case repulse.fxId: return caster?.classId === 'berserker' ? warRing.id : repulse.id;
    case fall.fxId: return fall.id;
    case fall.nukeFxId: return 'nuke';
    case 'arcane/magic-circle-cast-iso': return 'fire_invocation';
    case 'impacts/finisher-crash-iso': return 'skip'; // Both finishers include the landing.
    default: return null;
  }
}

const palette = ['#310b1d','#731120','#b91318','#ed360a','#ff660c','#ffa31c','#ffd345','#ffed93','#fffad4'];
const F = palette.map(hex), H = [...F].reverse();
const rim = [F[1],F[3],F[5],F[7]];
const field = t => (rate,seed=0,offset=0) => noise(t*rate+offset,seed);
const onFloor = (p,o) => o.part==='floor-decal'||o.part==='floor'||p.layer==='back';

function project(p,o,x,z){
  const q = o.floorProject?.(x,z) ?? {x,y:z*.5,dvz:0};
  setDepth(p,q.dvz);
  return q;
}
function circle(p,r,width,alpha){
  if (r>1) band(p,0,0,r,.5,width,alpha,rim);
}
function crest(p,t,o,r,height,warrior){
  const N=field(t);
  // Far edge first. Brighter flame roots stay locked to their patch of terrain.
  const count=warrior?64:124;
  for(let i=0;i<count;i++){
    const a=TAU*i/count-Math.PI;
    const {x,y}=project(p,o,r*Math.cos(a),r*Math.sin(a));
    const h=height*(.64+.18*Math.cos(a*13-t*9)+.23*N(7,i,0)+.14*Math.sin(31*a+t*13));
    flameTongue(p,x,y,h,warrior?2.6:4,Math.cos(a)*h*.22-6*Math.sin(a),N,i,H,BACK_LAYERS);
    if(i%8===0)p.glow(x,y-3,14,F[4],.32);
    const age=(t*2.1+i*.618)%1;
    p.dot(x+Math.sin(a+t*7)*age*6,y-h*(.76+age*.95),F[6],1-age);
  }
  // Broad paired cuts for the warrior, six swept wisps for the mage.
  const n=warrior?2:6, steps=warrior?96:35;
  for(let j=0;j<n;j++){
    let prev;
    for(let k=0;k<=steps;k++){
      const u=k/steps, a=j*TAU/n+t*(warrior?7.2:3.1)+u*TAU*(warrior?1.33:.88)/n;
      const rr=r*(warrior ? .59+.46*u : .91+.09*u);
      const {x,y}=project(p,o,rr*Math.cos(a),rr*Math.sin(a));
      const mid=y-height*(warrior?1.42+1.03*Math.sin(a+j*Math.PI):.15+.38*u);
      const w=(warrior?13:3)*Math.sin(u*Math.PI)*smooth(0,9,height);
      if(prev){
        // Join successive cross sections. Isolated vertical strokes leave gaps on
        // the broad side of a foreshortened slash.
        for(const [lo,hi,color] of cutBands){
          p.poly([[prev.x,prev.mid+lo*prev.w],[x,mid+lo*w],[x,mid+hi*w],[prev.x,prev.mid+hi*prev.w]],color);
        }
        p.line(prev.x,prev.mid-.5*prev.w,x,mid-.5*w,F[7]);
      }
      prev={x,mid,w};
      if(k%6===0)p.glow(x,mid,7,F[4],.32);
    }
  }
}
const cutBands=[[-1,1,F[2]],[-.86,.65,F[3]],[-.71,.18,F[5]],[-.61,-.32,F[7]]];

function drawRing(warrior){
  return (p,t,o)=>{
    const skill=warrior?warRing:repulse;
    const reach=skill.radius*o.ppw, at=skill.delay;
    const r=reach*ease.outCubic(clamp(t/at)), power=1-smooth(.48,1.14,t);
    if(onFloor(p,o)){
      circle(p,r,6,power);
      circle(p,r*(.56+.28*clamp(t)),2,power);
      for(let i=0;i<(warrior?18:10);i++){
        const a=TAU*i/(warrior?18:10)+t*(warrior?0:1.8);
        const x=Math.cos(a)*r,y=Math.sin(a)*r*.5;
        if(warrior) p.tri(0,0,x*.85,y*.85,x*.7+Math.sin(a)*6,y*.7-Math.cos(a)*3,F[3],power*.82);
        else p.line(x*.77,y*.77,x*.9,y*.9,F[6],power);
      }
    } else if(power>0){
      p.fade*=1-smooth(.82,1.15,t);
      crest(p,t,o,r,(warrior?18:41)*power*smooth(0,.11,t),warrior);
    }
  };
}

function drawCast(p,t,o){
  const strength=smooth(0,.14,t)*(1-smooth(.71,1.38,t)), r=o.ppw*1.12;
  if(onFloor(p,o)){
    circle(p,r,2.8,strength);
    circle(p,r*.67,1.5,strength);
    for(let i=0;i<8;i++){
      const a=i*TAU/8+t*2;
      const x=r*Math.cos(a), y=.5*r*Math.sin(a);
      p.line(x,y,r*Math.cos(a+TAU*3/8),.5*r*Math.sin(a+TAU*3/8),F[4],strength*.85);
      p.disc(x,y,1.6,F[7],strength);
    }
  }else{
    for(let i=0;i<16;i++){
      const a=i*TAU/16+t*2, u=(t*1.6+i*.63)%1;
      const {x,y}=project(p,o,r*Math.cos(a),r*Math.sin(a));
      p.line(x,y-u*19,x+1,y-u*19-3,F[5],strength*(1-u));
    }
  }
}

function drawBolt(p,t,o){
  if(onFloor(p,o))return;
  const u=clamp(t/bolt.delay), src=o.source||{x:0,z:0};
  const q=project(p,o,src.x*(1-u),src.z*(1-u));
  const x=q.x, y=q.y-(1.32-.9*u)*o.ppw;
  const start=o.floorProject?.(src.x,src.z)??{x:src.x,y:src.z*.5};
  const dx=start.x-x, dy=start.y-1.32*o.ppw-y;
  const angle=Math.atan2(dy,dx), N=field(t);
  const len=Math.min(53,Math.hypot(dx,dy));
  for(let i=-1;i<=1;i++) {
    const a=angle+i*.23;
    flameBlade(p,x,y,Math.cos(a),Math.sin(a),len*(1-.38*Math.abs(i)),6,i*3,N,i+2,H,BACK_LAYERS);
  }
  p.circle(x,y,10,F[2]);p.circle(x,y,8,F[4]);p.circle(x,y,6,F[6]);p.circle(x,y,4,F[8]);
  p.glow(x,y,23,F[4],.72);
}
function warning(p,t,o){
  if(!onFloor(p,o))return;
  const u=clamp(t/fall.delay),r=o.ppw*fall.radius;
  circle(p,r,3,smooth(0,.12,t));
  circle(p,r*(1-u),4,.92);
  for(let i=0;i<12;i++){
    const a=i*TAU/12+u*.65, x=r*Math.cos(a), y=r*Math.sin(a)*.5;
    p.line(x*.87,y*.87,x,y,F[6]);
  }
}

function pixel(meta,draw){
  return {meta,draw,drawBack:draw};
}

// Simulate the original PixelFX modules in bounded substeps. Retiming their
// smoke tails separately preserves the attack cues of the real game events.
const rockHit=.62; // Native impact time in meteor-iso.
function sequence(mod, meta, clock, before, impact) {
  return {meta,create(o){
    const sim=mod.create(resolveOptions(mod.meta,o));
    let t=0, simulated=0;
    const rock=mod===nuke?meteor.create(resolveOptions(meteor.meta,o)):null;
    function draw(p,age,opts){
      if(age<impact){
        if(mod===meteor||rock){
          const flight=rock??sim;
          if(p.layer==='back')flight.drawBack(p);
          else flight.draw(p,age,opts);
        }
        before(p,age,opts);
        return;
      }
      if(p.layer==='back')sim.drawBack?.(p);
      else sim.draw(p,simulated,opts);
    }
    return {
      update(dt){
        t+=dt;
        if(rock&&t<impact)rock.update(dt*rockHit/impact);
        const end=clock(t);
        while(end-simulated>1e-8){
          const step=Math.min(1/120,end-simulated);
          sim.update(step);
          simulated+=step;
        }
      },
      draw,drawBack:draw,
    };
  }};
}

const ringMeta={size:[232,224],origin:[116,147],duration:1.18};
const meteorClock=t=>t<fall.delay?t*rockHit/fall.delay:rockHit+(t-fall.delay)*(meteor.meta.duration-rockHit)/(2.35-fall.delay);
const fireball=sequence(blast,{size:[432,288],origin:[216,192],duration:1.28},
  t=>Math.max(0,t-bolt.delay)*blast.meta.duration/(1.28-bolt.delay),drawBolt,bolt.delay);
const impact=sequence(meteor,{...meteor.meta,duration:2.35},meteorClock,warning,fall.delay);
const eruption=sequence(nuke,{...nuke.meta,duration:3},
  t=>Math.max(0,t-fall.delay)*nuke.meta.duration/(3-fall.delay),warning,fall.delay);
// The HD-2D exposure and bloom raise the midtones. Leave the highest
// three values for breaks in the outer coils and the incandescent core.
const cycloneRamp = [
  '#48110b','#58160c','#681c0c','#7a210c','#87280c',
  '#922f0d','#9b3610','#a04013','#a74b17','#b1561a',
  '#ba6720','#c6782a','#d18f39','#dfac52','#e6d499',
];
const funnel=pixel({...cyclone.meta,duration:2.36},(p,t,o)=>{
  cyclone.draw(p,t*cyclone.meta.duration/2.36,{...o,palette:cycloneRamp});
});

export const PIXEL_FIRE = {
  cinder_cyclone:{mod:funnel,ppw:28,light:.22},
  fire_blast:{mod:fireball,ppw:18},
  mage_fire_ring:{mod:pixel(ringMeta,drawRing(false)),ppw:20},
  berserk_fire_ring:{mod:pixel(ringMeta,drawRing(true)),ppw:20},
  meteor:{mod:impact,ppw:36},
  nuke:{mod:eruption,ppw:36},
  fire_invocation:{mod:pixel({size:[80,88],origin:[40,55],duration:1.4},drawCast),ppw:24},
};
