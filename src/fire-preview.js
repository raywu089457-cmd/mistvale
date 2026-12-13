import { SPEC_BY_ID } from './pixel-skills.js';

const fire = SPEC_BY_ID.sorcerer_fire;
const warrior = SPEC_BY_ID.berserker_quake;
const presets = [
  ...fire.skills.map(skill => ({ skill, spec:fire, name:skill.name })),
  { skill:fire.skills[3], spec:fire, name:'終極核爆', evolved:true },
  { skill:warrior.skills[2], spec:warrior, name:warrior.skills[2].name },
];

// Preview mode already bypasses loading and saving. Only this disposable game gets
// unlocked casts, an empty arena, and an explicit choice of the finisher variant.
export function startFirePreview(game, world) {
  const state=game.state, hd=world.hd2dRenderer(), canvas=document.getElementById('world');
  const heroes=state.hunters;
  document.title='火系法術 ｜ 暮影村 PixelFX';
  document.body.dataset.artReview='1';
  for(const id of ['topbar','game-ui','hv-sel','toasts']){
    document.getElementById(id)?.style.setProperty('display','none','important');
  }
  const bar=document.createElement('section');
  bar.id='fire-preview';
  bar.setAttribute('aria-label','火系法術測試');
  bar.innerHTML=`<style>
    #fire-preview{position:fixed;z-index:100;bottom:max(14px,env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);display:grid;gap:5px;justify-items:center;max-width:98vw;color:#ffecc2;text-shadow:0 1px 3px #000;font:600 13px system-ui,sans-serif;white-space:nowrap;user-select:none}
    #fire-preview div{display:flex;gap:4px;align-items:center;justify-content:center}
    #fire-preview nav{display:grid;grid-template-columns:repeat(6,1fr);background:#180f10ed;border:1px solid #ad7442;border-radius:7px;padding:4px;gap:3px;box-shadow:0 3px 16px #0007}
    #fire-preview button{all:unset;box-sizing:border-box;cursor:pointer;text-align:center;min-height:36px;line-height:36px;color:#ffedc8;font-size:14px;padding:0 11px;border-radius:4px;touch-action:manipulation}
    #fire-preview button:hover,#fire-preview button:focus-visible{outline:1px solid #ffd08e;background:#713722}
    #fire-preview button[aria-pressed=true]{color:#fffada;background:linear-gradient(#aa471f,#732211);box-shadow:inset 0 0 0 1px #ffc766}
    #fire-preview b{font:600 12px monospace;margin-right:6px;color:#ffa951}
    #fire-preview div{padding:0 6px;background:#110e11c9;border-radius:5px}
    #fire-preview div button{font:600 12px system-ui;min-height:29px;padding:0 7px;color:#ffce84}
    #fire-preview span{margin:0 8px}
    @media(max-width:720px){#fire-preview nav{grid-template-columns:repeat(3,1fr)}#fire-preview button{padding:0 8px;min-height:39px}#fire-preview span{font-size:12px;margin:0 2px}#fire-preview div button{min-height:34px;padding:0 4px}}
    @media(max-height:480px){#fire-preview{bottom:4px;gap:2px}#fire-preview nav{grid-template-columns:repeat(6,1fr)}#fire-preview button{min-height:28px;font-size:12px;padding:0 5px;line-height:28px}}
    @media(max-width:580px) and (max-height:480px){#fire-preview nav{grid-template-columns:repeat(3,1fr)}}
  </style><div><span></span><button id="fire-loop"></button><button id="fire-home">復位 H</button></div>
  <nav aria-label="選擇火系技能">${presets.map((p,i)=>`<button><b>${i+1}</b>${p.name}</button>`).join('')}</nav>`;
  document.body.append(bar);
  if(!hd?.setFocusDirector){
    bar.querySelector('div').textContent='預覽需要支援浮點紋理的 WebGL 2';
    bar.querySelector('nav').remove();
    return () => {};
  }
  const buttons=[...bar.querySelectorAll('nav button')];
  const label=bar.querySelector('span'), auto=bar.querySelector('#fire-loop');
  state.enemies=[]; state.wanderers=[]; state.effects=[]; state.settings.shake=false;
  hd.setFocusDirector(false);
  world.setQuality(false);
  world.setTime(.69);
  world.setDof(.28);
  const home={x:7,z:-26};
  let hero, current, target=home, loop=true, next=.55;
  function resetView(){
    target=home;
    const self=current.skill.kind==='selfAoe', high=current.skill.finisher;
    const x=self?hero.x:5, z=self?hero.z:-24;
    // Leave room for the spinning crown and the near edge of the fire wall.
    const tall=current.skill.slot===0;
    const room=innerHeight-bar.offsetHeight-65;
    const v=Math.min(5.4,room/(self?115:high?147:tall?150:110),innerWidth/(high?216:160));
    world.setPitchDeg(self?36:27);
    world.lookAt(x,z,v);
    hd.setTarget(x,z,self ? -.42 : high ? 1.24 : tall ? 2.56 : 1.25,true);
  }
  function cast(){
    globalThis.__mistvaleLiveFxClear();
    state.effects=[];
    state.pilot.faceX=(target.x-hero.x)/4;
    state.pilot.faceZ=(target.z-hero.z)/4;
    hero.skillCd=0;
    hero.skillCds=[0,0,0,0];
    game.pilotCastSlot(current.skill.slot);
    if(current.evolved){
      for(const fx of state.effects){
        if(fx.fxId===current.skill.fxId)fx.fxId=current.skill.nukeFxId;
        if(fx.type==='skillName')fx.text=current.name;
      }
    }
    next=state.time+(current.skill.finisher?3.55:current.skill.slot===0?3.15:2.15);
  }
  function select(i,play=true){
    current=presets[i];
    hero=heroes.find(h=>h.classId===current.spec.classId);
    state.hunters=[hero];
    Object.assign(hero,{spec:current.spec.id,skillLevel:5,rebirths:0,x:3,z:-22,inTown:false});
    game.pilotStart(hero.id);
    buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
    label.textContent=(current.spec===fire?'法師':'狂戰士')+'  ·  '+(current.skill.kind==='selfAoe'?'點擊原地施放':'點地施法');
    resetView();
    if(play)cast();
  }
  function updateLoop(){auto.textContent=(loop?'自動施放':'單次施放')+' ␣';}
  function toggle(){loop=!loop;updateLoop();if(loop)cast();}
  function homeCast(){resetView();cast();}
  buttons.forEach((b,i)=>b.onclick=()=>select(i));
  auto.onclick=toggle;
  bar.querySelector('#fire-home').onclick=homeCast;
  window.addEventListener('resize',resetView);
  let down;
  canvas.addEventListener('pointerdown',e=>{down=e.isPrimary&&e.button===0?[e.clientX,e.clientY]:null;});
  canvas.addEventListener('pointerup',e=>{
    if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>6)return;
    down=null;
    const p=world.unproject(e.clientX,e.clientY);
    if(p&&Number.isFinite(p.x)&&Number.isFinite(p.z)){target=p;cast();}
  });
  window.addEventListener('keydown',e=>{
    const i=Number(e.key)-1;
    if(e.ctrlKey||e.altKey||e.metaKey)return;
    if(!(i>=0&&i<presets.length)&&e.code!=='Space'&&e.code!=='KeyH')return;
    e.preventDefault();e.stopImmediatePropagation();
    if(e.repeat)return;
    if(e.code==='KeyH')homeCast();
    else if(e.code==='Space')toggle();
    else select(i);
  },true);
  updateLoop();
  const id=new URLSearchParams(location.search).get('spell');
  select(Math.max(0,presets.findIndex(p=>(p.evolved?'nuke':p.skill.id)===id)),false);
  return dt=>{
    state.time+=dt;
    for(const fx of state.effects)fx.age+=dt;
    state.effects=state.effects.filter(fx=>fx.age<2.7);
    if(loop&&state.time>=next)cast();
    world.update(dt,state);
  };
}
