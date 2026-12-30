// z2a-hunter.js — Z2A(圖鑑規格 v2 的 f、g、j 節):獵人卡(C 視窗內容)、名冊卡、新獵人到訪暗帶(D)的 HTML。
// 只產生字串;狀態(游標位置、哪張子頁籤)放在這裡的 hc／vb,事件接線在 pixel-ui.js 的 doAction。
import {tipAttr,tipGradeName} from './ui-tip.js';
import {GEAR_SLOTS,EQUIP_SLOTS,MATERIALS,GEAR_TIER_MAX,GEAR_TIERS,GEAR_SETS,GEAR_STAR_MAX,gearItemView,canWield} from './pixel-data.js';
import {specsOf,specOf,heroSkills,SPEC_SWITCH_LV,SCHOOL_COLORS,STATUS_DEFS,skillSlotMult,skillSlotCd} from './pixel-skills.js';
let C=null;   // { esc, fmt, iconHTML, portrait, game:()=>game, RARITIES, CLASSES, TRAITS }
export const initHunterUI=ctx=>{C=ctx;};

// ───────── 獵人卡(規格 g) ─────────
export const hc={tab:'info',id:''};   // 目前的子頁籤、正在看的獵人(換人或關掉再開就回到「資訊」)
export const HC_TABS=[['info','資訊','hunter'],['skill','技能','scroll'],['gear','裝備','swords'],['rebirth','轉世','rebirth']];
const xpNeed=l=>Math.round((30+l*8)*1.4);   // 同 pixel-game.js 的 xpNeeded(那邊沒匯出)
const attackInterval=h=>(h.classId==='sorcerer'?1.65:h.classId==='priest'?1.4:h.classId==='archer'?1.2:1.1)*(h.trait==='swift'?.9:1);   // 同 pixel-game.js 的 attackInterval
const gradeOfLv=lv=>lv>=10?'legendary':lv>=7?'heroic':lv>=4?'superior':lv>=1?'rare':'normal';
const STARS=5,STEP=4;   // 轉世 4 次點亮 1 顆星,20 次滿 5 星

// 2026-11-15 裝備物品化:每個格子顯示穿在身上的真實物品(沒有 h.gear 的舊物件才退回 equipment 布林值)
// 2026-11-17 併入裝備階級Ⅰ–Ⅴ:物品一律經過 gearItemView(升級件帶 grade/numeral,名稱與數值照階級)
const SLOT_LABEL={weapon:'武器',helm:'頭盔',chest:'胸甲',belt:'腰帶',legs:'腿甲',boots:'靴子',gloves:'手套'};
const itemIn=(h,slot)=>h&&h.gear&&h.gear[slot]?gearItemView(h.gear[slot]):null;
const craftGrade=it=>it&&it.tier==='craft'?it.grade||1:0;
const itemGradeTone=it=>it?(it.tier==='unique'?(it.rarity||'heroic'):(craftGrade(it)?TIER_GRADE[craftGrade(it)]||'superior':'normal')):'normal';
const TIER_GRADE=['normal','normal','rare','superior','heroic','legendary'];   // 階級 → tooltip 品質色
const upNote=t=>t<GEAR_TIER_MAX?'鐵匠鋪有更高階的庫存時，獵人回村會自己花錢換新':'已是最高階 Ⅴ';
// 2026-11-16 裝備縮圖(使用者 m03470):build.mjs 把 assets/gear-icons/<itemId>.png 內嵌成
// window.PIXEL_ASSETS.gearIcons;沒有 key 時回傳空字串,呼叫端退回文字/圖示(不顯示破圖)。
export const gearIconSrc=id=>{const m=globalThis.PIXEL_ASSETS&&globalThis.PIXEL_ASSETS.gearIcons;return m&&id&&m[id]?m[id]:'';};
export function gearIconHTML(it,size=28,extra=''){const src=it&&gearIconSrc(it.id);return src?`<img class="gico${extra?' '+extra:''}" src="${src}" alt="" width="${size}" height="${size}" loading="lazy" decoding="async">`:'';}
const pct=v=>Math.round(v*100)+'%';
const statLine=it=>{const s=(it&&it.stats)||{},parts=[];
  if(s.atk)parts.push(`攻擊 +${s.atk}`);if(s.hp)parts.push(`生命 +${s.hp}`);if(s.def)parts.push(`防禦 +${s.def}`);
  if(s.atkPct)parts.push(`攻擊 +${pct(s.atkPct)}`);if(s.hpPct)parts.push(`生命 +${pct(s.hpPct)}`);
  if(s.crit)parts.push(`暴擊 +${pct(s.crit)}`);if(s.critDmg)parts.push(`暴傷 +${pct(s.critDmg)}`);
  if(s.atkSpd)parts.push(`攻速 +${pct(s.atkSpd)}`);if(s.skillPct)parts.push(`技能 +${pct(s.skillPct)}`);
  if(s.healPct)parts.push(`治療 +${pct(s.healPct)}`);if(s.shieldBonus)parts.push(`減傷 +${pct(s.shieldBonus)}`);
  if(s.lifesteal)parts.push(`吸血 +${pct(s.lifesteal)}`);if(s.goldPct)parts.push(`金幣 +${pct(s.goldPct)}`);
  if(s.cdr)parts.push(`冷卻 -${pct(s.cdr)}`);if(s.dmgRed)parts.push(s.dmgRed>0?`全減傷 +${pct(s.dmgRed)}`:`受擊增傷 +${pct(-s.dmgRed)}`);
  if(s.thorns)parts.push(`反傷 +${pct(s.thorns)}`);if(s.bossDmg)parts.push(`首領傷 +${pct(s.bossDmg)}`);
  if(s.xpPct)parts.push(`經驗 +${pct(s.xpPct)}`);
  return parts.length?parts.join(' · '):'沒有數值加成';};
// 2026-11-16 裝備經濟:滑過裝備格就看得到「賣價與分解產出」
const salvageLine=it=>Object.entries(it.salvage||{}).map(([k,n])=>`${(MATERIALS[k]||{}).name||k}×${n}`).join('、')||'—';
const gearValueLine=it=>`售 ${it.sell} 金 · 分解 ${salvageLine(it)}`;
function gearSlotTip(h,slot){const it=itemIn(h,slot),t=craftGrade(it),setDef=it&&it.setId&&GEAR_SETS[it.setId];
 return it?{name:it.name,grade:itemGradeTone(it),icon:slot==='weapon'?'swords':'def',stats:[['位置',SLOT_LABEL[slot]],...(it.qualityName?[['品質',it.qualityName]]:it.tier==='unique'?[['品質',tipGradeName(it.rarity||'heroic')]]:t?[['階級',it.numeral]]:[]),...(it.stars?[['星級',`${it.stars}/${GEAR_STAR_MAX}★`]]:[]),...(it.affixName?[['前綴',it.affixName]]:[]),...(it.suffixName?[['後綴',it.suffixName]]:[]),['攻擊','+'+(it.stats.atk||0)],['生命','+'+(it.stats.hp||0)],['防禦','+'+(it.stats.def||0)]],lines:[['pos',statLine(it)],it.lore?['note',it.lore]:null,it.affixDesc?['pos',`前綴：${it.affixDesc}`]:null,it.suffixDesc?['pos',`後綴：${it.suffixDesc}`]:null,setDef?['pos',`套裝：${setDef.name}（${setDef.bonuses.map(b=>`${b.need}件 ${b.desc}`).join('／')}）`]:null,['note',gearValueLine(it)],['note',it.tier==='unique'?(it.iconic?'奇物散件（不綁套裝・不會被自動賣出）':'稀有主題裝備（不會被自動賣出）'):t?upNote(t):'鐵匠鋪製造升級件後，獵人回村會用個人金幣換上']].filter(Boolean)}
  :{name:`${SLOT_LABEL[slot]}（空）`,grade:'normal',icon:slot==='weapon'?'swords':'def',stats:[['狀態','未穿戴']],lines:[['neg','這個位置沒有數值加成'],['note',`倉庫裡有${SLOT_LABEL[slot]}時可以在裝備頁穿上`]]};}
function weaponTip(h){const lv=h.weaponLevel||0,it=itemIn(h,'weapon'),on=!!(it||h.equipment?.weapon),fine=!!h.equipment?.weapon,isUniq=it?.tier==='unique',g=isUniq?(it.rarity||'legendary'):gradeOfLv(fine?lv:0),atk=it?(it.stats&&it.stats.atk)||0:7,t=fine&&!isUniq?craftGrade(it)||1:0,num=t?GEAR_TIERS[Math.max(1,t)-1].numeral:'傳說';
 return on&&!fine?{name:it.name,grade:'normal',icon:'swords',stats:[['位置','武器'],['攻擊','+'+atk]],lines:[['note','初始武器：只有外觀，沒有數值加成'],['note','鐵匠鋪製造精鐵武器後，獵人回村會用個人金幣購買（之後才能強化）']]}
  :on?{name:it?it.name:'精鐵武器',grade:g,icon:'swords',stars:Math.ceil(lv/2),level:'+'+lv,stats:[['品質',tipGradeName(g)],['階級',num],['強化',`+${lv} / 10`],['攻擊','+'+atk]],
   lines:[['pos',statLine(it)],it?.affixDesc?['pos',`詞綴效果：${it.affixDesc}`]:null,lv?['pos',`強化 +${lv}：攻擊再 +${lv*(5+0.5*Math.max(0,(C.game().state.buildings?.enhancement||1)-1))}%`]:null,lv<10?['note','強化精煉所或星輝磨刀石可以繼續強化']:['note','已強化到最高 +10'],['note',isUniq?'傳說專武（不會被自動換掉）':upNote(t)]].filter(Boolean)}
  :{name:'武器（空）',grade:'normal',icon:'swords',stats:[['狀態','未穿戴']],lines:[['neg','少了 攻擊 +7'],['note','在鐵匠鋪製造武器後，獵人回村會用個人金幣購買']]};}

const SLOT_GLYPH={helm:'盔',chest:'甲',belt:'腰',legs:'腿',boots:'靴',gloves:'手'};
// 2026-11-16:裝備格右下角標階級(Ⅰ–Ⅴ,只有鐵匠鋪升級件才有),一眼看出哪一格該換新
const tierBadge=it=>{const t=craftGrade(it);return t>0?`<b class="z2-tier" data-tier="${t}" aria-hidden="true">${GEAR_TIERS[Math.min(GEAR_TIERS.length,t)-1]?.numeral||t}</b>`:'';};
function ringHTML(h){const I=C.iconHTML,wl=h.weaponLevel||0,ws=Math.ceil(wl/2),wIt=itemIn(h,'weapon'),wOn=!!(wIt||h.equipment?.weapon);
 const stars=n=>n?`<span class="z2-sstars" aria-hidden="true">${'<i></i>'.repeat(Math.min(5,n))}</span>`:'';
 return `<div class="z2-ring"><i class="z2-spot" aria-hidden="true"></i>`
  +`<button type="button" class="z2-slot s-w ${wOn?'eq':'open'}" aria-label="武器：${wIt?wIt.name+(wl?' +'+wl:''):wOn?'已裝備':'未穿戴'}"${tipAttr(weaponTip(h))}>${(wIt&&gearIconHTML(wIt,34))||I('swords',true)}${wOn?stars(ws||1):''}${tierBadge(wIt)}</button>`
  +GEAR_SLOTS.map((slot,i)=>{const it=itemIn(h,slot),on=!!it||!!h.equipment?.[slot];
    return `<button type="button" class="z2-slot s-g${i+1} ${on?'eq':'open'}" aria-label="${SLOT_LABEL[slot]}：${it?it.name:'未穿戴'}"${tipAttr(gearSlotTip(h,slot))}>${(it&&gearIconHTML(it,32))||`<span class="z2-glyph" aria-hidden="true">${SLOT_GLYPH[slot]||'甲'}</span>`}${tierBadge(it)}</button>`;}).join('')
  +`<img class="z2-fig" src="${C.portrait(h)}" alt="${C.esc(h.name)}"></div>`;}

function barHTML(kind,icon,label,cur,max,hid){const pct=max>0?Math.max(0,Math.min(100,cur/max*100)):0;
 return `<div class="z2-bar ${kind}" role="img" aria-label="${label} ${Math.floor(cur)}/${Math.floor(max)}"><i class="z2-bar-ic" aria-hidden="true">${C.iconHTML(icon,true)}</i><span class="z2-bar-box"><span class="z2-bar-fill" style="width:${pct.toFixed(1)}%"></span><b${hid?` data-lhp="${hid}" data-lhk="label" data-lbl="${label}"`:''}>${label} ${hid?(cur>0?Math.min(Math.ceil(cur),Math.ceil(max)):0)+'/'+Math.ceil(max):Math.floor(cur)+'/'+Math.floor(max)}</b></span></div>`;}   // 2026-11-24 B7:生命條跟其他面板同一條進位規則,面板開著由 liveHpSync 即時更新
const valRow=(icon,label,v)=>`<div class="z2-val"><i aria-hidden="true">${C.iconHTML(icon,true)}</i><span>${label}</span><b>${v}</b></div>`;

function mountRow(h){const g=C.game(),mc=g.mountCollection?.();if(!mc)return '';const I=C.iconHTML,cur=h.mount;
 const chips=mc.unlocked.map(u=>u.unlocked?`<button type="button" class="pixel-button ${cur===u.id?'gold':'quiet'} z2-mount-btn" data-action="mountSet" data-id="${h.id}" data-mount="${u.id}" data-zb="${cur===u.id?'gold':'ghost'}">${C.esc(u.name)}${cur===u.id?'（騎乘中）':''}</button>`:`<span class="z2-mount-lock" title="圖鑑擊殺 ${u.kills}/${u.need}">${C.esc(u.name)} ${u.kills}/${u.need}</span>`).join('');
 return rowHTML({icon:'compass',name:`坐騎收集 ${mc.count}/${mc.total}`,desc:'擊殺 25 隻可馴服；每收集 1 種全體獵人攻血 +1%（目前 +'+mc.bonusPct+'%）',reason:`<div class="z2-mount-list">${chips}${cur?`<button type="button" class="pixel-button quiet z2-mount-btn" data-action="mountSet" data-id="${h.id}" data-mount="" data-zb="ghost">下坐騎</button>`:''}</div>`});}
function infoPanel(h,cls,r){const dps=h.attack/attackInterval(h),tr=C.TRAITS.find(t=>t.id===h.trait),sp=specOf(h);
 return `<div class="z2-id"><div class="z2-id-l"><span class="z2-rar-row"><em class="z2-rar" style="color:${r?.color}">${r?.name||''}</em>${promoteChip(h)}</span><span class="z2-cls">等級.${h.level} <b>${cls?.name||''}</b></span><small class="z2-st">${C.esc(h.status)}${tr?` · ${C.esc(tr.name)}`:''}${sp?` · ${C.esc(sp.name)}`:''}</small></div><div class="z2-dps"><small>每秒攻擊力</small><b>${dps.toFixed(1)}</b></div></div>`
  +`<div class="z2-cols"><div class="z2-bars">${barHTML('hp','hp','生命',h.hp,h.maxHp,h.id)}${barHTML('satiety','satiety','飽食',h.satiety,100)}${barHTML('stamina','stamina','精力',h.stamina,100)}${barHTML('mood','mood','心情',h.mood,100)}</div>`
  +`<div class="z2-vals">${valRow('atk','攻擊力',h.attack)}${valRow('def','防禦力',h.defense)}${valRow('scroll','技能等級',`Lv.${h.skillLevel||0}`)}${valRow('anvil','武器強化',`+${h.weaponLevel||0}`)}${valRow('rebirth','轉世',`${h.rebirths}/20`)}</div></div>`
  +`<p class="z2-train z1-hint">${trainHint(h)}</p>`+dismissRow(h)+mountRow(h);}
// 2026-11-18 送別:資訊頁最底下一顆不顯眼的鈕(名額滿時讓位給更好的旅人)。能不能送別讀 game.dismissCheck(跟 dismissHunter 同一組條件);按了先跳確認框。
function dismissRow(h){const c=C.game().dismissCheck?.(h.id);if(!c)return '';
 const canPilot=h.hp>0&&h.task!=='dungeon'&&h.task!=='arena';
 return `<div class="z2-dismiss"><button type="button" class="pixel-button z2-pilot-btn" data-action="pilotHero" data-id="${h.id}" data-zb="gold"${canPilot?'':' disabled aria-disabled="true"'} aria-label="直接操控 ${C.esc(h.name)}">直接操控</button><button type="button" class="pixel-button quiet z2-dismiss-btn" data-action="dismissHunter" data-id="${h.id}" data-zb="ghost"${c.ok?'':' disabled aria-disabled="true"'} aria-label="送別 ${C.esc(h.name)}">送別</button><small class="z2-dismiss-why">${c.ok?'可親自操控或送別空出名額':`<span class="no">${C.esc(c.why)}</span>`}</small></div>`;}

// 修煉的條件文字(給資訊頁底部,不夠時說明原因):與 game.train 的檢查同一組
function trainState(h){const s=C.game().state;
 if(!s.buildings.training)return {ok:false,why:'要先蓋修煉地'};if(h.level>=100)return {ok:false,why:'已滿級'};if(h.hp<=0||h.task==='dungeon'||h.task==='arena')return {ok:false,why:'現在無法修煉'};
 const q=C.game().trainQuote?.(h.id);if(q&&h.gold<q.cost)return {ok:false,why:`還差 ${C.fmt(q.cost-h.gold)} 金`};return {ok:true,why:''};}
// 2026-11-17 修煉重訂:學費＝20＋等級×10(個人金幣,付給村莊),每次約 1 級份經驗(修煉地升級最多 2 級份);2026-11-18 拿掉冷卻
function trainHint(h){const t=trainState(h),q=C.game().trainQuote?.(h.id),lv=(q?.xp||0)/xpNeed(h.level);return `<b>修煉</b>：花 ${C.fmt(q?.cost??0)} 個人金幣，得到約 ${Math.max(1,Math.round(lv*4)/4)} 級份經驗（升級修煉地可以更多）。${t.ok?'<span class="ok">現在可以修煉</span>':`<span class="no">${t.why}</span>`}`;}

function need(label,have,want){return `<span class="${have>=want?'ok':'no'}">${label} ${C.fmt(have)}/${C.fmt(want)}</span>`;}
function rowHTML({icon,name,tone,desc,cost,reason,btn}){const I=C.iconHTML;
 return `<div class="z2-row"><i class="z2-row-ic" aria-hidden="true">${I(icon,true)}</i><div class="z2-row-b"><b class="z2-row-n"${tone?` data-grade="${tone}"`:''}>${name}</b><small class="z2-row-d">${desc}</small>${cost?`<small class="z2-row-c">${cost}</small>`:''}${reason?`<small class="z2-row-w">${reason}</small>`:''}</div>${btn||''}</div>`;}
// 2026-11-16:只缺鐵礦(金幣夠補)→ 青綠「補料」鈕,交易所行商補差額後直接學／強化(跟建設卡、製作同一套)
function merchantRowBtn(action,id,label,cost){const g=C.game(),q=g.merchantQuote?.(cost);if(!q||!q.ok||!Object.keys(q.short).length)return '';return `<button type="button" class="pixel-button z2-rowbtn merchant-btn" data-action="${action}" data-id="${id}" data-zb="teal" title="向交易所行商補鐵礦 ${q.short.ore||0}"><span>${label}</span><small>${C.iconHTML('gold',true)}${C.fmt(q.total)}</small></button>`;}
function rowBtn(action,id,label,ok){return `<button type="button" class="pixel-button z2-rowbtn${ok?'':' locked'}" data-action="${action}" data-id="${id}" data-zb="gold"${ok?'':' aria-disabled="true"'}>${ok?'':'<i class="hv-lock" aria-hidden="true"></i>'}<span>${label}</span></button>`;}

function skillPanel(h){const s=C.game().state,lv=h.skillLevel||0,cost=C.game().skillCost?.(h.id)||{gold:80+lv*50,herb:6+lv*3,cloth:4+lv*2};let reason='',ok=true,btn='學習';
 const costEntries=Object.entries(cost).filter(([,v])=>v>0);
 const missingCost=costEntries.filter(([k,v])=>(s[k]||0)<v);
 if(lv>=5){ok=false;btn='MAX';reason='<span class="ok">戰鬥技能已達 Lv.5（全 4 招已解鎖）</span>';}
 else if(!s.buildings.academy){ok=false;reason='<span class="no">要先建造學院</span>';}
 else if(missingCost.length){ok=false;reason=costEntries.map(([k,v])=>need(k==='gold'?'金幣':(MATERIALS[k]?.name||k),s[k]||0,v)).join(' ');}
 const costLine=lv<5?`費用 ${costEntries.map(([k,v])=>k==='gold'?`${C.iconHTML('gold',true)} ${C.fmt(v)}`:`${MATERIALS[k]?.name||k} ${v}`).join(' · ')}`:'';
 const mBtn=!ok&&s.buildings.academy&&lv<5?merchantRowBtn('merchantSkill',h.id,'補料學習',cost):'';
 const spList=specsOf(h.classId),curSp=specOf(h),canSwitch=!!s.buildings.academy&&lv>=SPEC_SWITCH_LV;
 const switchHint=!s.buildings.academy?'<span class="no">建造學院並學至 Lv.1 後開放免費切換</span>':lv<SPEC_SWITCH_LV?`<span class="no">戰鬥技能 Lv.${SPEC_SWITCH_LV} 後可免費隨時切換流派</span>`:'<span class="ok">學院已開放 · 免費隨時切換</span>';
 const specPills=spList.map(sp=>{const on=sp.id===curSp.id;
  return `<button type="button" class="pixel-button z2-spec-btn${on?' on':''}${!on&&!canSwitch?' locked':''}" data-action="setHunterSpec" data-id="${h.id}" data-spec="${sp.id}" style="--spec:${sp.color}" aria-pressed="${on}"${!on&&!canSwitch?' aria-disabled="true"':''}>${!on&&!canSwitch?'<i class="hv-lock" aria-hidden="true"></i>':''}<i class="z2-spec-dot" aria-hidden="true"></i><span>${C.esc(sp.name)}</span></button>`;}).join('');
 const skCards=heroSkills(h).map(sk=>{   // 依武器類型的變招(長槍橫掃:劍 → 弧光斬、鈍器 → 震地掃)
  const unl=lv>=sk.unlockLv,cd=skillSlotCd(h,sk),col=SCHOOL_COLORS[sk.school]||curSp.color;
  const stId=sk.status||sk.selfStatus,stDef=stId?STATUS_DEFS[stId]:null;
  const awake=sk.slot===3&&(h.rebirths||0)>=1;
  const multVal=sk.mult?Math.round(skillSlotMult(h,sk)*100)+'%':'';
  return `<div class="z2-skcard${unl?'':' locked'}${sk.slot===3?' ult':''}" style="--sk:${col}">`
   +`<div class="z2-skhead"><span class="z2-skslot">S${sk.slot+1}</span><b class="z2-skname">${C.esc(sk.name)}</b>`
   +(sk.shapeTag?`<span class="z2-sktag">${C.esc(sk.shapeTag)}</span>`:'')
   +(stDef?`<span class="z2-sktag st" style="--st:${stDef.color}">${C.esc(stDef.name)}</span>`:'')
   +(awake?'<span class="z2-sktag awake">轉世覺醒</span>':'')
   +`<span class="z2-skcd">${unl?`${cd}s${multVal?` · ${multVal}`:''}`:`Lv.${sk.unlockLv} 解鎖`}</span></div>`
   +`<p class="z2-skdesc">${C.esc(sk.desc)}</p></div>`;
 }).join('');
 return `<div class="z2-list">`
  +rowHTML({icon:'scroll',name:`戰鬥技能 Lv.${lv}/5`,desc:'每級攻擊 +10%；Lv.1 開放換流派，Lv.2／4／5 解鎖 S2–S4 技能',cost:costLine,reason,btn:btn==='MAX'?'':(mBtn||rowBtn('learnSkill',h.id,btn,ok))})
  +`<div class="z2-specs" style="--spec:${curSp.color}"><div class="z2-specs-h"><b>專精流派</b><small class="z2-specs-hint">${switchHint}</small></div><div class="z2-spec-tabs" role="group" aria-label="專精流派">${specPills}</div><p class="z2-spec-meta"><b>${C.esc(curSp.tag)}</b> · ${C.esc(curSp.desc)}</p></div>`
  +`<div class="z2-sklist">${skCards}</div>`
  +`</div>`;}
function gearBtn(action,id,slot,label,tone){return `<button type="button" class="pixel-button z2-rowbtn"${slot?` data-slot="${slot}"`:''} data-action="${action}" data-id="${id}" data-zb="${tone||'ghost'}"><span>${label}</span></button>`;}
// 一格一列真實物品：有穿→名稱/數值/卸下·出售·分解(存倉跟卸下重複,2026-11-18 拿掉);沒穿→倉庫同位置候選直接穿上
function gearRow(h,slot){const it=itemIn(h,slot),s=C.game().state,I=C.iconHTML,t=craftGrade(it),stones=s.items?.reforge_stone||0,starStones=s.items?.star_stone||0,sufScrolls=s.items?.suffix_scroll||0;
 if(it){const stats=statLine(it),setDef=it.setId&&GEAR_SETS[it.setId],desc=it.name.includes(SLOT_LABEL[slot])?stats:`${SLOT_LABEL[slot]} · ${stats}`;
  const tags=(setDef?`<em class="eq-set-tag" data-grade="${setDef.rarity}">${C.esc(setDef.name)}</em>`:'')+(it.affixName?`<em class="eq-affix">前綴：${C.esc(it.affixName)}</em>`:'')+(it.suffixName?`<em class="eq-suffix">後綴：${C.esc(it.suffixName)}</em>`:'');
  const reforgeBtn=it.tier!=='starter'&&stones>0?gearBtn('gearReforge',h.id,slot,`洗鍊(${stones})`,'teal'):'';
  const starBtn=it.tier!=='starter'&&starStones>0&&(it.stars||0)<GEAR_STAR_MAX?gearBtn('gearStarUp',h.id,slot,`升星(${starStones})`,'gold'):'';
  const sufBtn=it.tier!=='starter'&&sufScrolls>0?gearBtn('gearSuffix',h.id,slot,`銘刻(${sufScrolls})`,'teal'):'';
  return `<div class="z2-row gear-slot${it.tier==='unique'?' is-unique':''}" data-slot="${slot}"${it.tier==='unique'?` data-rarity="${it.rarity||'heroic'}"`:''}><i class="z2-row-ic gico-box" aria-hidden="true">${gearIconHTML(it,32)||I(slot==='weapon'?'swords':'def',true)}</i>`
   +`<div class="z2-row-b"><b class="z2-row-n" data-grade="${itemGradeTone(it)}">${C.esc(it.name)}${tags}</b><small class="z2-row-d">${desc}</small>${t?`<small class="z2-row-w"><span class="ok">${t<GEAR_TIER_MAX?'有更高階庫存時會自己換新':'已是最高階 Ⅴ'}</span></small>`:it.tier==='unique'?`<small class="z2-row-w"><span class="ok">稀有主題裝備 · 不會被自動賣出</span></small>`:''}<div class="gear-btns">`
   +starBtn+reforgeBtn+sufBtn+gearBtn('gearUnequip',h.id,slot,'卸下')+gearBtn('gearSell',h.id,slot,'出售','red')+gearBtn('gearSalvage',h.id,slot,'分解')
   +`</div></div></div>`;}
 const cands=(s.gearStorage||[]).map(g=>{const i=gearItemView(g);return i&&i.slot===slot&&canWield(g.itemId,h.classId)?{uid:g.uid,it:i}:null;}).filter(Boolean);   // 2026-11-24 只列這個職業拿得動的武器
 const body=cands.length?cands.map(c=>`<button type="button" class="pixel-button z2-rowbtn gear-cand" data-action="gearEquip" data-id="${h.id}" data-uid="${c.uid}" data-zb="olive" aria-label="穿上${C.esc(c.it.name)}"><span>穿上 · ${C.esc(c.it.name)}</span></button>`).join(''):`<small class="z2-row-w">倉庫沒有可穿的${SLOT_LABEL[slot]}</small>`;
 return `<div class="z2-row gear-slot empty" data-slot="${slot}"><i class="z2-row-ic" aria-hidden="true">${I(slot==='weapon'?'swords':'def',true)}</i>`
  +`<div class="z2-row-b"><b class="z2-row-n">未穿戴</b><small class="z2-row-d">${SLOT_LABEL[slot]} · 沒有數值加成</small><div class="gear-btns">${body}</div></div></div>`;}
function gearPanel(h){const s=C.game().state,wl=h.weaponLevel||0,cost=C.game().enhanceCost?.(h.id)||{gold:60+wl*30,ore:6+wl*3},wIt=itemIn(h,'weapon'),hasWeapon=!!h.equipment?.weapon,whetstones=s.items?.whetstone||0;let reason='',ok=true,btn='強化';
 const costEntries=Object.entries(cost).filter(([,v])=>v>0),missingCost=costEntries.filter(([k,v])=>(s[k]||0)<v);
 if(!hasWeapon){ok=false;reason='<span class="no">'+(wIt?'初始武器不能強化：':'還沒有武器：')+'穿上倉庫裡的精鐵或傳說武器，或讓獵人買鐵匠鋪的武器</span>';}
 else if(wl>=10){ok=false;btn='MAX';reason='<span class="ok">武器已強化到 +10</span>';}
 else if(!s.buildings.enhancement){ok=false;reason='<span class="no">要先建造強化精煉所</span>';}
 else if(missingCost.length){ok=false;reason=costEntries.map(([k,v])=>need(k==='gold'?'金幣':(MATERIALS[k]?.name||k),s[k]||0,v)).join(' ');}
 const mBtn=!ok&&h.equipment.weapon&&wl<10&&s.buildings.enhancement?merchantRowBtn('merchantEnhance',h.id,'補料強化',cost):'';
 const whetBtn=hasWeapon&&wl<10&&whetstones>0?`<button type="button" class="pixel-button z2-rowbtn" data-action="whetstoneHunter" data-id="${h.id}" data-zb="teal" title="消耗 1 顆星輝磨刀石免費強化 +1"><span>磨刀石 +1 (${whetstones})</span></button>`:'';
 const enhCostLine=hasWeapon&&wl<10?`費用 ${costEntries.map(([k,v])=>k==='gold'?`${C.iconHTML('gold',true)} ${C.fmt(v)}`:`${MATERIALS[k]?.name||k} ${v}`).join(' · ')}`:'';
 const sets=C.game().activeSetsOf?.(h.id)||[];
 const setBox=sets.length?`<div class="gear-set-box">${sets.map(st=>{const def=GEAR_SETS[st.setId];return `<div class="gear-set-item" data-grade="${st.rarity}"><b>${C.esc(st.name)}（${st.count}/4）</b><small>${def.bonuses.map(b=>`<span class="${st.count>=b.need?'ok':'dim'}">${b.need}件：${C.esc(b.desc)}</span>`).join(' · ')}</small></div>`;}).join('')}</div>`:'';
 return `<div class="z2-list">`
  +rowHTML({icon:'swords',name:hasWeapon?`${wIt?wIt.name:'精鐵武器'} +${wl}`:wIt?`${wIt.name}（初始）`:'未裝備武器',tone:hasWeapon?itemGradeTone(wIt):'',desc:hasWeapon||!wIt?`${statLine(wIt)} · 強化每級 +${5+0.5*Math.max(0,(s.buildings?.enhancement||1)-1)}%`:'初始武器沒有數值加成；精鐵或傳說武器可強化至 +10',cost:enhCostLine,reason,btn:(btn==='MAX'?'':(mBtn||rowBtn('enhanceHunter',h.id,btn,ok)))+whetBtn})
  +setBox
  +`<p class="gear-hint">裝備可卸下、出售、分解，或用「鍛造秘石」洗鍊詞綴。收集同系列 2／4 件可啟用套裝加成！</p>`
  +EQUIP_SLOTS.map(slot=>gearRow(h,slot)).join('')
  +`</div>`;}
function rebirthPanel(h){const ready=h.level>=100,maxed=h.rebirths>=20,busy=h.hp<=0?'倒下了，復活後才能轉世':h.task==='dungeon'?'還在地下城裡，先撤退回村才能轉世':h.task==='arena'?'競技場打完才能轉世':'';   // 2026-11-18 跟 reincarnate 的拒絕條件一致,不要顯示「可以轉世」卻按了被拒
 return `<div class="z2-list">`+rowHTML({icon:'rebirth',name:`轉世 ${h.rebirths}/20`,desc:'Lv.100 可轉世：等級回到 1，基礎能力永久 +35%、防禦 +2',
  reason:maxed?'<span class="ok">已完成全部 20 次轉世</span>':ready&&busy?`<span class="no">已達 Lv.100，但${busy}</span>`:ready?'<span class="ok">已達 Lv.100，可以轉世</span>':`<span class="no">Lv.100 才能轉世（還差 ${100-h.level} 級）</span>`,
  // 2026-11-18 Lv.100 但在地下城裡:鎖住的轉世鈕換成「小隊撤退」(整隊一起回村),撤完這頁直接可以轉世
  btn:ready&&!maxed&&h.hp>0&&h.task==='dungeon'&&C.game().state.dungeon.active?`<button type="button" class="pixel-button z2-rowbtn" data-action="hunterRetreat" data-id="${h.id}" data-zb="red"><span>小隊撤退</span></button>`:rowBtn('reincarnate',h.id,'轉世',ready&&!maxed&&!busy)})+promoteRow(h,busy)+`</div>`;}
// 2026-11-18 晉升:稀有度升一階(村莊金幣＋星晶)。後期金幣與星晶的出口,放在轉世旁邊(都是永久成長)。
// 2026-11-18 資訊頁稀有度旁:金幣與星晶夠晉升時出現「可晉升」小鈕,點了跳到「轉世」頁(晉升放在那裡,不然沒人找得到)
function promoteChip(h){const g=C.game(),s=g.state,q=g.promoteQuote?.(h.id);if(!q||q.max||s.gold<q.gold||s.gems<q.gems)return '';return `<button type="button" class="z2-promo-chip" data-action="hunterTab" data-id="rebirth" aria-label="可以晉升為${q.name}，前往轉世頁">${C.iconHTML('up',true)}可晉升</button>`;}
function promoteRow(h,busy){const g=C.game(),s=g.state,q=g.promoteQuote?.(h.id);if(!q)return '';const cur=C.RARITIES.find(v=>v.id===h.rarity);
 if(q.max)return rowHTML({icon:'up',name:`稀有度：${cur.name}`,tone:h.rarity,desc:'已是最高稀有度，能力倍率 ×1.5',reason:'<span class="ok">晉升已完成</span>'});
 const pct=Math.round((q.mult/q.from-1)*100),ok=!busy&&s.gold>=q.gold&&s.gems>=q.gems;
 return rowHTML({icon:'up',name:`晉升：${cur.name} → ${q.name}`,tone:q.next,desc:`生命、攻擊再 +${pct}%（能力倍率 ×${q.from} → ×${q.mult}）`,
  cost:`費用 ${C.iconHTML('gold',true)} ${C.fmt(q.gold)} · ${C.iconHTML('gems',true)} ${q.gems}`,
  reason:busy?`<span class="no">${busy.replace('轉世','晉升')}</span>`:ok?'<span class="ok">村莊金幣與星晶足夠</span>':need('金幣',s.gold,q.gold)+' '+need('星晶',s.gems,q.gems)+(s.gems<q.gems&&(s.buildings.trading||0)>=5?'<span class="ok"> · 交易所可用金幣買星晶</span>':''),
  btn:rowBtn('promoteHunter',h.id,'晉升',ok)});}

export function hunterDetailHTML(h){
 const r=C.RARITIES.find(v=>v.id===h.rarity),cls=C.CLASSES.find(c=>c.id===h.classId),max=h.level>=100,xn=xpNeed(h.level),xp=Math.min(h.xp||0,xn);
 const filled=Math.min(STARS,Math.floor((h.rebirths||0)/STEP));
 const tab=HC_TABS.some(t=>t[0]===hc.tab)?hc.tab:'info';
 const panel=tab==='skill'?skillPanel(h):tab==='gear'?gearPanel(h):tab==='rebirth'?rebirthPanel(h):infoPanel(h,cls,r);
 const t=trainState(h);
 return `<div class="z2-hc" data-rarity="${h.rarity}" data-tab="${tab}" style="--rarity:${r?.color||'#d3cab2'}">`
  +`<div class="z2-left"><div class="z2-top"><div class="z2-star-box"><span class="z2-stars" role="img" aria-label="轉世 ${h.rebirths||0} 次">${Array.from({length:STARS},(_,i)=>`<i class="${i<filled?'on':''}"></i>`).join('')}</span><small class="z2-rb">轉世 ${h.rebirths||0}</small></div>`
  +`<div class="z2-gold" role="status" aria-label="個人金幣 ${C.fmt(h.gold)}">${C.iconHTML('gold',true)}<small>個人金幣</small><b>${C.fmt(h.gold)}</b></div></div>`
  +ringHTML(h)
  +`<div class="z2-xp" role="progressbar" aria-label="經驗值" aria-valuemin="0" aria-valuemax="${max?1:xn}" aria-valuenow="${max?1:Math.floor(xp)}"><span class="z2-xp-fill" style="width:${max?100:(xp/xn*100).toFixed(1)}%"></span><b>${max?'經驗值已滿（Lv.100）':`經驗值 ${Math.floor(xp)}/${xn}`}</b></div></div>`
  +`<div class="z2-right"><div class="z2-tabs" role="tablist" aria-label="獵人資料">${HC_TABS.map(([id,label,ic])=>`<button type="button" role="tab" class="z2-tab${id===tab?' on':''}" aria-selected="${id===tab}" data-action="hunterTab" data-id="${id}">${C.iconHTML(ic,true)}<span>${label}</span></button>`).join('')}</div>`
  +`<div class="z2-panel" role="tabpanel">${panel}</div></div>`
  +`<button type="button" class="pixel-button z2-train-btn${t.ok?'':' locked'}" data-action="train" data-id="${h.id}" data-foot="primary"${t.ok?'':' aria-disabled="true"'}>修煉${t.ok?'':`<small class="z2-train-why">${t.why}</small>`}</button></div>`;   // 2026-11-16:鎖住時按鈕上直接寫原因(要先蓋修煉地／金幣不足),不必捲到資訊頁底找
}

// 新獵人到訪暗帶(規格 j)2026-11-25 隨旅人/訪客一起取消:招募改成名冊「招募」頁邀請流浪英雄(好感度,見 pixel-ui.js recruitHTML)。
