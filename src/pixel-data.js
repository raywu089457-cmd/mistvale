import {BUILDING_SLOTS,blockCenter} from './village-grid.js';
// 地下城入口固定在公園街區(1,1):蓋起來之後原本的池塘就讓給它。
const DUNGEON_SPOT=blockCenter(1,1);
// 2026-11-24 學院等級的真效果(C3):獵人技能傷害 ×(1 + 每級 5% × (學院等級 − 1));Lv.1 = ×1(跟以前一樣),Lv.5 = ×1.20。
//   只乘技能的直接傷害倍率(pixel-game 的 skillSlotMult 包一層),普攻、治療、DoT 不受影響;流浪英雄不算。
export const ACADEMY_SKILL_PER_LV = 0.05;
export const academySkillMult = lv => 1 + ACADEMY_SKILL_PER_LV * Math.max(0, (lv || 0) - 1);
export const BUILDINGS = [
 {id:'hall',name:'城鎮大廳',x:-16.5,z:-6.5,w:4.4,d:3.6,type:'hall',roof:'#b9543e',cost:{gold:350,wood:45,ore:25},desc:'村莊的中心。升級後開放更高等級的設施。',effect:'其他建築的等級上限'},
 {id:'trading',name:'交易所',x:-21.7,z:3.9,w:4,d:3.5,type:'trading',roof:'#427dc7',cost:{gold:160,wood:30,ore:10},desc:'發布收購委託，用村莊金幣向獵人購買戰利品，補充生產材料。',effect:'獵人出售材料 → 村莊收購'},
 {id:'restaurant',name:'餐廳',x:-12.8,z:10.8,w:4,d:3.5,type:'restaurant',roof:'#427dc7',cost:{gold:150,wood:25,flour:10},desc:'用小麥粉製作餐點。飢餓的獵人會前來購買食物。',effect:'餐點恢復飽食度',product:'food'},
 {id:'inn',name:'旅館',x:-21,z:13,w:4.3,d:3.5,type:'inn',roof:'#427dc7',cost:{gold:180,wood:35,leather:8},desc:'準備舒適床鋪，讓疲憊的獵人休息並恢復精力。',effect:'床鋪恢復精力',product:'bed'},
 {id:'tavern',name:'酒館',x:-4.6,z:18.1,w:4,d:3.4,type:'tavern',roof:'#9767bb',cost:{gold:160,wood:25,herb:12},desc:'製作飲品，讓戰鬥中情緒低落的獵人重新振作。',effect:'飲品恢復心情',product:'drink'},
 {id:'clinic',name:'治療所',x:-23,z:20,w:4,d:3.4,type:'clinic',roof:'#b85c62',cost:{gold:150,wood:20,cloth:10,ore:8},desc:'準備繃帶，治療負傷的獵人。傷者會自動返村接受治療。',effect:'繃帶恢復生命',product:'bandage'},
 {id:'forge',name:'鐵匠鋪',x:-9.6,z:-13.1,w:4,d:3.3,type:'forge',roof:'#626d98',cost:{gold:220,wood:25,ore:30},desc:'用戰利品製造裝備；獵人購買後，村莊會收到貨款。',effect:'製作、販售武器與護甲'},
 {id:'academy',name:'學院',x:-2.5,z:-10.5,w:3.5,d:3.2,type:'academy',roof:'#6555ad',cost:{gold:240,wood:30,ore:25},desc:'教授戰鬥技能與轉世特性。每位獵人都可以走出不同的成長路線。',effect:'技能傷害隨等級提高（每級 +5%）'},
 {id:'training',name:'修煉地',x:-25.6,z:-4.6,w:4,d:3.5,type:'training',roof:'#91704b',cost:{gold:220,wood:35,ore:15},desc:'支付訓練費用，讓指定獵人快速獲得經驗。',effect:'獵人訓練獲得經驗'},
 {id:'sanctuary',name:'復活聖所',x:5,z:-18,w:3.4,d:3.2,type:'sanctuary',roof:'#a7b4cc',cost:{gold:260,wood:20,ore:35},desc:'復活倒下的獵人，也見證滿百級獵人的轉世。',effect:'死亡復活／100 級轉世'},
 {id:'house',name:'獵人小屋',x:4.6,z:0.6,w:3.6,d:3.2,type:'house',roof:'#438eba',cost:{gold:180,wood:40,ore:10},desc:'為前來村莊的冒險者提供居所。升級可增加獵人上限。',effect:'每級增加 2 位獵人名額'},
 {id:'bounty',name:'委託所',x:-1.2,z:-0.5,w:3.2,d:3,type:'bounty',roof:'#cc9c39',cost:{gold:170,wood:25,ore:10},desc:'追蹤獵魔委託並領取完成獎勵。',effect:'討伐委託與章節目標'},
 {id:'enhancement',name:'強化精煉所',x:-16,z:20,w:4,d:3.2,type:'enhancement',roof:'#bd5c43',cost:{gold:300,wood:30,ore:45},desc:'消耗村莊資源，強化獵人武器；最高可達 +10。',effect:'裝備每次強化提升攻擊'},
 {id:'dungeon',name:'地下城入口',x:DUNGEON_SPOT.x,z:DUNGEON_SPOT.z,w:4,d:3.5,type:'dungeon',roof:'#756577',cost:{gold:380,wood:25,ore:60},desc:'派遣獵人挑戰地下城，逐層取得稀有資源。',effect:'三人小隊闖關探險'}
];
// 2026-10-24 遊俠(ranger)併入弓箭手(archer):兩個職業是同一個角色(PixelLab 788cd873),只留弓箭手;同日移除獵魔人(witchhunter)、加入刺客(assassin)。
// 舊存檔的遊俠、獵魔人讀檔時都轉成弓箭手(pixel-game.js restore;獵魔人也是遠程,弓箭手最接近)。
// 2026-10-30 使用者:「所有英雄走路速度都相同、遠程普A距離也相同」→ 走速統一 2.7(原本 2.25–3.1,平均約 2.7);
// 遠程射程統一 7.5(= 先前弓箭手的射程;法師 6、祭司 5.5 跟著拉到 7.5,仍小於被挑釁魔物的追擊範圍 PROVOKE.aggro 9)。
export const HERO_SPEED=2.7, RANGED_RANGE=7.5;
export const CLASSES = [
 {id:'berserker',name:'狂戰士',tag:'近戰 / 爆發',color:'#d77a58',hp:140,attack:19,defense:4,speed:HERO_SPEED,range:1.2,cost:120,desc:'揮舞巨劍的近戰獵人。'},
 {id:'paladin',name:'聖騎士',tag:'近戰 / 防禦',color:'#daaf48',hp:168,attack:15,defense:8,speed:HERO_SPEED,range:1.3,cost:150,desc:'以厚重鎧甲守護隊伍。'},
 // 2026-10-27 使用者要遠程射程拉遠:法師 4.5→6、弓箭手 5.5→7.5、祭司 4→5.5(各約 +33~38%)。
 // 上限考量:SIGHT 12 格(獵人看得到的距離)、被打的魔物會追到 PROVOKE.aggro 9 格 → 最遠 7.5 仍在魔物會反擊的範圍內,不會白打。
 // 傷害維持不變:遠程拉開距離(KITE)時不能出手,用損失的輸出換少挨打;近戰數值完全不動。
 {id:'sorcerer',name:'魔法師',tag:'遠程 / 魔法',color:'#b080ce',hp:84,attack:27,defense:1,speed:HERO_SPEED,range:RANGED_RANGE,cost:180,desc:'操縱元素，發射強大的魔法。'},
 {id:'archer',name:'弓箭手',tag:'遠程 / 連射',color:'#3fa7a0',hp:96,attack:18,defense:2,speed:HERO_SPEED,range:RANGED_RANGE,cost:160,desc:'背著大箭袋的輕裝射手，疾風箭雨可同時射穿三個目標。'},
 {id:'assassin',name:'刺客',tag:'近戰 / 暗殺',color:'#7a6a9c',hp:100,attack:23,defense:2,speed:HERO_SPEED,range:1.2,cost:160,desc:'披著兜帽的刺客，以匕首連刺快速解決魔物，暗影衝刺可重創單一目標。'},   // 2026-10-24 使用者要刺客回來:PixelLab 3d3020ce(assets/heroes/assassin,8 向走路＋攻擊/技能列),數值是新訂的
 // 2026-10-27 使用者要祭司能正常招募:原本只在 WANDER_ONLY 當流浪英雄(已移除)。放在最後 → 開局 5 人仍是前 5 職業,
 // 祭司:村裡和流浪英雄都沒有祭司時,下一位補來的流浪英雄先補祭司(wandererClassPick)。素材是白袍金杖、法杖發光球(Bible §priest、assets/heroes/priest 攻擊列),
 // 所以改成遠程施法(原本的「紅斗篷短刃近戰」是舊素材的設定);pixel-world.js 早就把 priest 當遠程(後座/蓄力光)。
 // 數值:遠程化後下修生命/攻擊/防禦,定位在弓箭手與法師之間、以自療換輸出。
 {id:'priest',name:'祭司',tag:'遠程 / 恢復',color:'#b3434a',hp:104,attack:19,defense:3,speed:HERO_SPEED,range:RANGED_RANGE,cost:175,desc:'白袍金杖的祭司，從遠處擲出聖光球攻擊魔物，暗癒禱言會自動替射程內生命比例最低的隊友補血（先挑村裡招募的獵人）。'},
];
// 注意:CLASSES 的長度決定流浪英雄的擲骰映射(newWanderer),增減職業會讓決定性模擬整個重排。
// 招牌技能(真的遊戲機制):戰鬥中冷卻好就放,放完 lock 秒內不普攻(播完技能動畫)。
// kind:multi = 同時打 targets 個最近的魔物;aoe = 打目標與其 radius 內的魔物;single = 單體高倍率;heal = 回復自己;
// allyHeal = 不必在戰鬥中,冷卻好就替射程內「生命比例最低」的隊友補血(先挑招募的獵人,沒有才看流浪英雄;滿血的不補)。
export const SKILLS={
 berserker:{name:'旋風斬',kind:'aoe',cd:9,mult:1.5,radius:2.4,lock:.7,fx:'slash'},
 paladin:{name:'聖盾祈禱',kind:'heal',cd:12,heal:.25,lock:.7,fx:'holy'},
 // 2026-11-03 使用者:法師第一招換成火龍捲(pixelfx 整張 103 幀技能表,逐幀播放);傷害比原本的流星火球高一點、CD 長一點
 sorcerer:{name:'火龍捲',kind:'aoe',cd:14,mult:1.55,radius:3,lock:1,release:.55,fx:'cinder'},
 archer:{name:'疾風箭雨',kind:'multi',cd:8,mult:1.3,targets:3,lock:.8,release:.32,fx:'gale'},
 assassin:{name:'暗影衝刺',kind:'single',cd:8,mult:2.4,lock:.6,fx:'slash'},
 priest:{name:'暗癒禱言',kind:'allyHeal',cd:10,heal:.28,lock:.7,fx:'holy',below:.9},   // 2026-10-30 使用者:牧師改成自動替範圍內 HP 最少的隊友補血,優先招募英雄
};
export const RARITIES=[{id:'normal',name:'普通',color:'#d3cab2',mult:1},{id:'rare',name:'稀有',color:'#6fbe8b',mult:1.08},{id:'superior',name:'超級稀有',color:'#6caeee',mult:1.18},{id:'heroic',name:'英雄',color:'#c184e1',mult:1.32},{id:'legendary',name:'傳說',color:'#efb955',mult:1.5}];
// 2026-11-25 招募改成「流浪英雄的好感度」(使用者:取消旅人自願上門,所有流浪英雄都能招募,成功率看好感度;稀有度越低門檻越低)。
// 好感度 0–100,存在每位流浪英雄身上(w.affinity)。村莊把他照顧好就上升、讓他白跑一趟就下降(規則與數字見 docs/BALANCE.md「招募好感度」):
//   need[稀有度]:好感度到這個數字 = 100% 接受邀請;ramp:門檻以下 ramp 點內成功率線性從 0% 升到 100%(再低就是 0%,按鈕鎖住)
//   service:每買到一份付費服務(餐點/飲品/床鋪/繃帶);trade:在交易所賣出材料(一趟算一次);gear:在鐵匠鋪買到一件裝備
//   miss:想買的服務賣完了(村莊沒貨);refuse:背包滿了回村、交易所卻不收;fail:邀請被婉拒(另外 REALTIME.recruitRetry 真實時間內不能再邀)
//   start:新來的流浪英雄(開局與之後補來的)起始好感度範圍(依 id 雜湊,不擲骰);legacy:舊存檔沒有好感度的流浪英雄一律從這裡開始
//   pool:上限。每招募走一位就欠一位(state.wandererDue),每 REALTIME.wandererEvery 真實時間補來一位(缺祭司先補祭司、再補缺的職業),補到 pool 為止;沒被招募走就不會自己變多
//   min:任何時候至少這麼多位(招募後低於 min 立刻補,不用等)
export const AFFINITY={need:{normal:30,rare:55,superior:80,heroic:90,legendary:95},ramp:15,service:3,trade:2,gear:5,miss:-2,refuse:-1,fail:-8,start:[10,22],legacy:25,pool:6,min:4};
// 2026-11-26 使用者:「拿掉白天黑夜機制,其他任何需要白天黑夜作為條件的機制都直接用真實世界時間取代」。
// 遊戲裡不再有「第 N 天」與日夜;原本「隔天」的規則改用真實時間(毫秒,跟遊戲速度、暫停無關;關掉遊戲也照算,回來時一次補齊)。
//   wandererEvery:被招募走的流浪英雄,每隔這麼久補回一位(原本是遊戲換日 = 1× 時 4 分鐘,維持同樣節奏)
//   recruitRetry:邀請被婉拒後,這麼久之內不能再邀同一位(原本是「明天再邀」= 1× 時平均 2、最多 4 分鐘)
export const REALTIME={wandererEvery:4*60e3,recruitRetry:3*60e3};
// 2026-11-18 晉升:村莊金幣＋星晶把獵人的稀有度往上升一階(後期金幣、星晶的出口;只改 h.rarity,存檔格式不變)。
// key = 升上去的那一階。普通 → 傳說全程 40,500 金＋735 星晶(星晶跟金幣約 1:50,兩種一起用完)。
export const PROMOTE={rare:{gold:1500,gems:30},superior:{gold:4000,gems:75},heroic:{gold:10000,gems:180},legendary:{gold:25000,gems:450}};
export const TRAITS=[{id:'swift',name:'快手',desc:'攻擊間隔縮短 10%'},{id:'stout',name:'壯碩',desc:'最大生命提高 15%'},{id:'cheerful',name:'樂天',desc:'心情消耗減半'},{id:'frugal',name:'節儉',desc:'生活需求消耗減少 15%'},{id:'brave',name:'勇敢',desc:'攻擊力提高 10%'}];
// 2026-11-16 交易所商人直購:村莊金幣後期大量閒置(14 天模擬 5000~8000 金沒地方花),材料卻卡住升級。
// 交易所可以直接向行商買材料,單價 = 收購價 × markup;交易所每升一級便宜 step,最低 floor 倍(Lv.1 6 倍、Lv.5 4 倍)。
// 比向獵人收購貴很多,所以只是「卡關時補差額」的金幣出口,不會取代收購循環。
export const MERCHANT={markup:6,step:.5,floor:4,sell:.5,sellLot:50,sellKeep:100,gemPrice:250,gemLot:10,gemTrading:5};   // gem*:2026-11-18 後期金幣出口:交易所 Lv.5 起向行商買星晶(每顆 250 金,10 顆一組;比晉升的金幣:星晶 ≈ 53:1 貴很多,自己賺仍然划算)   // sell:多的材料半價賣給行商(低於收購價,不會變成買賣迴圈);庫存 ≥ sellLot+sellKeep 才顯示賣出鈕
// 2026-11-17 持續收購的金庫保留額:持續收購只花「金庫 − 保留額」的部分(一般委託照舊可花到 0,玩家明確下的單)。
// 保留額 = base + perHall × (大廳等級 − 1) → Lv.1 500、Lv.2 1000 … Lv.5 2500。
// 依據:大廳 Lv.h 時其他建築最高可到 h+1,玩家回來最常做的是「把一棟建築從 Lv.h 升到 h+1」,
// 中位數建築(基礎 220 金,×2.1/級)這一步要 220/462/970/2037/4279 金 → 保留額在 Lv.1–4 大約夠付一次升級的金幣部分,
// Lv.5 時金幣收入已經很高(8 小時離線 10 萬以上),不必再追上指數成長。不新增存檔欄位。
// 2026-11-18 保留額固定 500:原本大廳 Lv.5 要留 2,500,金庫常常低於這條線,持續收購整段停擺、獵人背包堆滿材料,玩家看起來就是「持續收購失效」。
export const TRADE_RESERVE={base:500,perHall:0};
export const MATERIALS={wood:{name:'木材',price:2},ore:{name:'鐵礦',price:3},herb:{name:'藥草',price:2},cloth:{name:'亞麻布',price:2},flour:{name:'小麥粉',price:2},leather:{name:'獸皮',price:3}};
export const PRODUCTS={food:{name:'香烤麵包',building:'restaurant',need:'satiety',restore:75,price:12,cost:{flour:5},amount:10},drink:{name:'莓果飲品',building:'tavern',need:'mood',restore:75,price:10,cost:{herb:5},amount:10},bed:{name:'舒適床鋪',building:'inn',need:'stamina',restore:90,price:14,cost:{leather:3,cloth:2},amount:10},bandage:{name:'亞麻繃帶',building:'clinic',need:'hp',restore:80,price:10,cost:{cloth:5,herb:2},amount:10}};
// 2026-11-13 六格裝備(docs/PAPERDOLL-EQUIPMENT-6.md §4):武器 + 頭盔/胸甲/腰帶/腿甲/靴子/手套。
// type = 裝備格名(state.gearStock / h.equipment 的 key)。舊存檔的 armor 只有一件,載入時視為六件全穿(見 pixel-game restore)。
// weapon 用 bonus 當攻擊加成;六件防具用 hp/def,全套合計 生命 +50、防禦 +10(舊皮革護甲是 +28/+4)。
export const GEAR_SLOTS=['helm','chest','belt','legs','boots','gloves'];
export const EQUIP_SLOTS=['weapon',...GEAR_SLOTS];
export const RECIPES=[
  // 2026-11-24 鍛造武器分類型(使用者:「維持原本武器名字 精鐵長劍不改變 以此類推」):一個武器類型一份配方、一格庫存、一件物品(item),
  // 類型在打造時就決定、寫在名字裡,換人拿或放倉庫都不變;五把的售價/材料/攻擊完全相同(= 原本的「精鐵武器」)。
  // wtype = 武器類型(CLASS_WEAPON_TYPES);獵人自己買只買自己職業能拿的類型。舊存檔的 gearStock.weapon 併到長劍(見 pixel-game restore)。
  // 2026-12-25 平衡共同解：維持五把精鐵武器原名與分類，各賦予職業專屬副屬性（隨階級成長）以避免全職業穿裝後被扁平化。
  {id:'sword',name:'精鐵長劍',type:'weapon',wtype:'sword',item:'craft_sword',slotName:'武器',price:85,cost:{ore:12,wood:6},bonus:8,sub:{hpPct:[0.04,0.02]}},
  {id:'hammer',name:'精鐵戰錘',type:'weapon',wtype:'blunt',item:'craft_hammer',slotName:'武器',price:85,cost:{ore:12,wood:6},bonus:7,sub:{def:[3,3],shieldBonus:[0.01,0.01]}},
  {id:'bow',name:'精鐵長弓',type:'weapon',wtype:'bow',item:'craft_bow',slotName:'武器',price:85,cost:{ore:12,wood:6},bonus:8,sub:{crit:[0.03,0.02]}},
  {id:'staff',name:'精鐵法杖',type:'weapon',wtype:'staff',item:'craft_staff',slotName:'武器',price:85,cost:{ore:12,wood:6},bonus:8,sub:{skillPct:[0.04,0.03],healPct:[0.04,0.03]}},
  {id:'dagger',name:'精鐵匕首',type:'weapon',wtype:'dagger',item:'craft_dagger',slotName:'武器',price:85,cost:{ore:12,wood:6},bonus:9,sub:{crit:[0.04,0.02],critDmg:[0.05,0.05]}},
  {id:'helm',name:'頭盔',type:'helm',slotName:'頭盔',price:90,cost:{cloth:4,ore:6},bonus:2,hp:6,def:2},
  {id:'chest',name:'胸甲',type:'chest',slotName:'胸甲',price:140,cost:{ore:10,leather:6},bonus:3,hp:22,def:3},
  {id:'belt',name:'腰帶',type:'belt',slotName:'腰帶',price:70,cost:{leather:4},bonus:1,hp:4,def:1},
  {id:'legs',name:'腿甲',type:'legs',slotName:'腿甲',price:110,cost:{ore:6,cloth:4},bonus:2,hp:10,def:2},
  {id:'boots',name:'靴子',type:'boots',slotName:'靴子',price:70,cost:{leather:4},bonus:1,hp:4,def:1},
  {id:'gloves',name:'手套',type:'gloves',slotName:'手套',price:60,cost:{cloth:3,leather:2},bonus:1,hp:4,def:1},
];
/** 配方 → 打造出來的物品 id(防具 = craft_<格>)。 */
export const recipeItemId=r=>r&&(r.item||('craft_'+r.id));
/** 某一格的所有配方(武器格有五份)。 */
export const recipesForSlot=slot=>RECIPES.filter(r=>r.type===slot);
// 2026-11-16 裝備階級(Ⅰ–Ⅴ):鐵匠鋪 Lv.N 才能鍛造第 N 階(最高 5)。獵人回村時,庫存裡有比自己身上更高階、又買得起的,就換新的
// ——Kairosoft 村莊經營的主要收入循環:設施升級 → 店裡賣更好的裝備 → 冒險者把賺來的錢花回村裡。
// 以前每格只能買一次,14 天模擬每位獵人身上閒置 2000 金。
// 2026-11-17 併入裝備物品化(存檔 v4):階級是鐵匠鋪升級件(tier='craft')物品實例上的 grade 欄位({uid,itemId,grade});
// 換下來的舊件跟初始件一樣進村莊倉庫(可賣/可拆,售價與分解量照該階材料算,見 gearItemView)。
// price/cost/stat/def 是對第 1 階(上面 RECIPES 的數值)的倍率;材料無條件進位,攻擊/生命/防禦四捨五入。
export const GEAR_TIER_MAX=5;
// 2026-11-16 平衡(progression-sim 5 個 seed):原本售價 ×12、材料只 ×3,鍛造幾乎純賺 → 第 15 天就把全村升滿、金庫堆到上萬。
// 材料倍率拉高到 ×6(高階要靠行商補料,金幣才有地方花)、售價降到 ×9.5(獵人仍有東西可買)。
// 2026-12-25 平衡共同解：平滑Ⅰ–Ⅴ階成本與戰力跳幅，並加入防具職業適性係數（重甲吃滿、輕甲偏低），保留職業坦脆差距。
export const CLASS_ARMOR_WEIGHT=Object.freeze({
  paladin:Object.freeze({hp:1.15,def:1.35}),
  berserker:Object.freeze({hp:1.10,def:1.05}),
  assassin:Object.freeze({hp:0.90,def:0.85}),
  priest:Object.freeze({hp:0.95,def:0.90}),
  archer:Object.freeze({hp:0.85,def:0.80}),
  sorcerer:Object.freeze({hp:0.80,def:0.75}),
});
export const GEAR_TIERS=[
  {tier:1,numeral:'Ⅰ',price:1,cost:1,stat:1,def:1},
  {tier:2,numeral:'Ⅱ',price:2.0,cost:1.8,stat:1.6,def:1.5},
  {tier:3,numeral:'Ⅲ',price:3.4,cost:2.8,stat:2.3,def:2.1},
  {tier:4,numeral:'Ⅳ',price:5.2,cost:4.0,stat:3.2,def:2.8},
  {tier:5,numeral:'Ⅴ',price:7.5,cost:5.4,stat:4.2,def:3.6},
];
function weaponSubAt(sub,tier){
  if(!sub)return {};
  const out={},n=Math.max(0,(Number(tier)||1)-1);
  for(const [k,[base,step]] of Object.entries(sub)) out[k]=Math.round((base+step*n)*1000)/1000;
  return out;
}
// 某一格某一階的完整配方(名稱帶羅馬數字、售價、材料、數值)。recipe 可以是 RECIPES 的物件或 id;tier 會夾在 1..GEAR_TIER_MAX。
export function gearAt(recipe,tier=1){
  const r=typeof recipe==='string'?RECIPES.find(x=>x.id===recipe):recipe;if(!r)return null;
  const t=GEAR_TIERS[Math.min(GEAR_TIER_MAX,Math.max(1,Math.floor(Number(tier))||1))-1];
  const sub=weaponSubAt(r.sub,t.tier);
  return{...r,baseName:r.name,tier:t.tier,numeral:t.numeral,name:`${r.name} ${t.numeral}`,price:Math.round(r.price*t.price),
    cost:Object.fromEntries(Object.entries(r.cost).map(([k,v])=>[k,Math.ceil(v*t.cost)])),
    bonus:Math.round(r.bonus*t.stat),...(r.hp?{hp:Math.round(r.hp*t.stat),def:Math.round(r.def*t.def)}:{}),...(r.sub?{subStats:sub}:{})};
}
// ── 2026-11-15 裝備物品化(使用者:「把每個職業目前穿的裝備設定新招募角色初始裝備穿上裝備欄位,可以被脫下出售或分解或存放倉庫」)
// 每件裝備都是獨立物品:新招募的獵人自動穿上該職業的 starter 七件套(武器 + 六格防具),
// stats 直接加進 updateStats(武器 atk、防具 hp/def);look 是 HeroLoom 紙娃娃的外觀部件,脫下就會消失。
// tier='starter' 是初始套裝:2026-11-16 併入 5024(六格 + 存檔 v4)時改成 0 數值,只有外觀/售價/分解材料 →
// 新獵人開局數值跟 5024「沒有裝備」完全一樣(5024 新獵人本來就是六格全空);數值只來自鐵匠鋪升級件。
// tier='craft' 是鐵匠鋪可製作的升級件(對應原本 RECIPES 的數值,單件比 starter 強)。
// 出售價 sell、分解 salvage 都是物品自帶;倉庫(state.gearStorage)只放物品實例 {uid,itemId}。
export const EQUIPMENT={
  // 弓箭手(見習獵人 — 2026-12-04 樸素初始套 make_novice_starter.py):素布獵帽、簡易皮帶布衣、小箭筒、木短弓
  archer_bow:{id:'archer_bow',name:'獵弓',slot:'weapon',wtype:'bow',classId:'archer',tier:'starter',price:40,sell:16,salvage:{wood:3,leather:1},stats:{atk:0,hp:0,def:0},look:{weapon:'novice_archer_bow'}},
  archer_hood:{id:'archer_hood',name:'遊俠兜帽',slot:'helm',classId:'archer',tier:'starter',price:22,sell:9,salvage:{cloth:2},stats:{atk:0,hp:0,def:0},look:{hat:'novice_archer_hood'}},
  archer_vest:{id:'archer_vest',name:'遊俠皮甲',slot:'chest',classId:'archer',tier:'starter',price:34,sell:14,salvage:{leather:2,cloth:1},stats:{atk:0,hp:0,def:0},look:{top:'novice_archer_vest',back:'novice_archer_quiver'}},
  archer_belt:{id:'archer_belt',name:'箭袋腰帶',slot:'belt',classId:'archer',tier:'starter',price:16,sell:6,salvage:{leather:1},stats:{atk:0,hp:0,def:0},look:{}},
  archer_legs:{id:'archer_legs',name:'遊俠綁腿',slot:'legs',classId:'archer',tier:'starter',price:24,sell:10,salvage:{cloth:2},stats:{atk:0,hp:0,def:0},look:{bottom:'novice_archer_legs'}},
  archer_boots:{id:'archer_boots',name:'遊俠長靴',slot:'boots',classId:'archer',tier:'starter',price:20,sell:8,salvage:{leather:2},stats:{atk:0,hp:0,def:0},look:{shoes:'novice_archer_boots'}},
  archer_gloves:{id:'archer_gloves',name:'遊俠手套',slot:'gloves',classId:'archer',tier:'starter',price:18,sell:7,salvage:{cloth:1,leather:1},stats:{atk:0,hp:0,def:0},look:{}},
  // 魔法師(見習學徒 — 2026-12-04 樸素初始套):樸素尖頂布帽、麻繩素長袍、粗木枝法杖
  sorc_staff:{id:'sorc_staff',name:'紫杉法杖',slot:'weapon',wtype:'staff',classId:'sorcerer',tier:'starter',price:45,sell:18,salvage:{wood:4,ore:1},stats:{atk:0,hp:0,def:0},look:{weapon:'novice_sorc_staff'}},
  sorc_hat:{id:'sorc_hat',name:'尖頂法師帽',slot:'helm',classId:'sorcerer',tier:'starter',price:26,sell:10,salvage:{cloth:3},stats:{atk:0,hp:0,def:0},look:{hat:'novice_sorc_hat'}},
  sorc_robe:{id:'sorc_robe',name:'秘法長袍',slot:'chest',classId:'sorcerer',tier:'starter',price:40,sell:16,salvage:{cloth:3,leather:1},stats:{atk:0,hp:0,def:0},look:{top:'novice_sorc_robe'}},
  sorc_cord:{id:'sorc_cord',name:'秘法腰繩',slot:'belt',classId:'sorcerer',tier:'starter',price:16,sell:6,salvage:{cloth:1},stats:{atk:0,hp:0,def:0},look:{}},
  sorc_wraps:{id:'sorc_wraps',name:'法師護腿',slot:'legs',classId:'sorcerer',tier:'starter',price:24,sell:10,salvage:{cloth:2},stats:{atk:0,hp:0,def:0},look:{}},
  sorc_boots:{id:'sorc_boots',name:'旅法靴',slot:'boots',classId:'sorcerer',tier:'starter',price:20,sell:8,salvage:{leather:2},stats:{atk:0,hp:0,def:0},look:{shoes:'novice_sorc_boots'}},
  sorc_gloves:{id:'sorc_gloves',name:'秘法手套',slot:'gloves',classId:'sorcerer',tier:'starter',price:18,sell:7,salvage:{cloth:2},stats:{atk:0,hp:0,def:0},look:{}},
  // 祭司(見習修道士 — 2026-12-04 樸素初始套):素麻布頭巾與短頭紗、素麻布袍、木十字杖
  priest_staff:{id:'priest_staff',name:'聖光杖',slot:'weapon',wtype:'staff',classId:'priest',tier:'starter',price:45,sell:18,salvage:{wood:3,ore:2},stats:{atk:0,hp:0,def:0},look:{weapon:'novice_priest_staff'}},
  priest_band:{id:'priest_band',name:'祭司髮帶',slot:'helm',classId:'priest',tier:'starter',price:22,sell:9,salvage:{cloth:2},stats:{atk:0,hp:0,def:0},look:{hat:'novice_priest_veil'}},
  priest_robe:{id:'priest_robe',name:'白袍',slot:'chest',classId:'priest',tier:'starter',price:40,sell:16,salvage:{cloth:3},stats:{atk:0,hp:0,def:0},look:{top:'novice_priest_robe'}},
  priest_sash:{id:'priest_sash',name:'祈禱腰帶',slot:'belt',classId:'priest',tier:'starter',price:16,sell:6,salvage:{cloth:1},stats:{atk:0,hp:0,def:0},look:{}},
  priest_legs:{id:'priest_legs',name:'素布護腿',slot:'legs',classId:'priest',tier:'starter',price:24,sell:10,salvage:{cloth:2},stats:{atk:0,hp:0,def:0},look:{}},
  priest_sandals:{id:'priest_sandals',name:'布靴',slot:'boots',classId:'priest',tier:'starter',price:18,sell:7,salvage:{cloth:2},stats:{atk:0,hp:0,def:0},look:{shoes:'novice_priest_boots'}},
  priest_gloves:{id:'priest_gloves',name:'祝禱手套',slot:'gloves',classId:'priest',tier:'starter',price:18,sell:7,salvage:{cloth:2},stats:{atk:0,hp:0,def:0},look:{}},
  // 聖騎士(見習護衛 — 2026-12-04 樸素初始套):圓鐵盆帽、素布鐵胸甲、小木圓盾、木柄鈍鐵錘
  // 2026-11-24 聖騎士只用錘(使用者:「聖騎士只能裝備錘 劍類是給狂戰士」):聖騎士劍 paladin_sword 退役,舊存檔裡的一律換成這把(LEGACY_GEAR_IDS)。
  paladin_hammer:{id:'paladin_hammer',name:'戰錘',slot:'weapon',wtype:'blunt',classId:'paladin',tier:'starter',price:55,sell:22,salvage:{ore:3,wood:2},stats:{atk:0,hp:0,def:0},look:{weapon:'novice_paladin_hammer'}},
  paladin_helm:{id:'paladin_helm',name:'騎士頭盔',slot:'helm',classId:'paladin',tier:'starter',price:30,sell:12,salvage:{ore:2,cloth:1},stats:{atk:0,hp:0,def:0},look:{hat:'novice_paladin_helm'}},
  paladin_plate:{id:'paladin_plate',name:'聖騎士胸甲',slot:'chest',classId:'paladin',tier:'starter',price:48,sell:19,salvage:{ore:3,cloth:2},stats:{atk:0,hp:0,def:0},look:{top:'novice_paladin_armor',shield:'novice_paladin_shield'}},
  paladin_belt:{id:'paladin_belt',name:'騎士腰帶',slot:'belt',classId:'paladin',tier:'starter',price:18,sell:7,salvage:{leather:1},stats:{atk:0,hp:0,def:0},look:{}},
  paladin_legs:{id:'paladin_legs',name:'騎士腿甲',slot:'legs',classId:'paladin',tier:'starter',price:30,sell:12,salvage:{ore:1,cloth:2},stats:{atk:0,hp:0,def:0},look:{bottom:'novice_paladin_legs'}},
  paladin_boots:{id:'paladin_boots',name:'騎士戰靴',slot:'boots',classId:'paladin',tier:'starter',price:24,sell:10,salvage:{leather:2},stats:{atk:0,hp:0,def:0},look:{shoes:'novice_paladin_boots'}},
  paladin_gloves:{id:'paladin_gloves',name:'騎士手甲',slot:'gloves',classId:'paladin',tier:'starter',price:22,sell:9,salvage:{cloth:1,leather:1},stats:{atk:0,hp:0,def:0},look:{}},
  // 狂戰士(見習蠻兵 — 2026-12-04 樸素初始套):粗布頭帶、無袖粗皮背心露雙臂、樸素鐵闊劍
  berserk_axe:{id:'berserk_axe',name:'長劍',slot:'weapon',wtype:'sword',classId:'berserker',tier:'starter',price:50,sell:20,salvage:{ore:3,wood:2},stats:{atk:0,hp:0,def:0},look:{weapon:'novice_berserk_sword'}},
  berserk_helm:{id:'berserk_helm',name:'狼皮頭飾',slot:'helm',classId:'berserker',tier:'starter',price:24,sell:10,salvage:{leather:2},stats:{atk:0,hp:0,def:0},look:{hat:'novice_berserk_helm'}},
  berserk_vest:{id:'berserk_vest',name:'獸皮背心',slot:'chest',classId:'berserker',tier:'starter',price:36,sell:14,salvage:{leather:3},stats:{atk:0,hp:0,def:0},look:{top:'novice_berserk_armor'}},
  berserk_belt:{id:'berserk_belt',name:'粗皮腰帶',slot:'belt',classId:'berserker',tier:'starter',price:16,sell:6,salvage:{leather:1},stats:{atk:0,hp:0,def:0},look:{}},
  berserk_legs:{id:'berserk_legs',name:'獸皮護腿',slot:'legs',classId:'berserker',tier:'starter',price:26,sell:10,salvage:{leather:2},stats:{atk:0,hp:0,def:0},look:{bottom:'novice_berserk_legs'}},
  berserk_boots:{id:'berserk_boots',name:'戰士皮靴',slot:'boots',classId:'berserker',tier:'starter',price:20,sell:8,salvage:{leather:2},stats:{atk:0,hp:0,def:0},look:{shoes:'novice_berserk_boots'}},
  berserk_gloves:{id:'berserk_gloves',name:'狼皮手套',slot:'gloves',classId:'berserker',tier:'starter',price:18,sell:7,salvage:{leather:1,cloth:1},stats:{atk:0,hp:0,def:0},look:{}},
  // 刺客(見習密探 — 2026-12-04 樸素初始套):素黑布蒙面與頭帶、暗色輕布衣、短灰領巾、樸素短鐵刃
  assn_dagger:{id:'assn_dagger',name:'暗影匕首',slot:'weapon',wtype:'dagger',classId:'assassin',tier:'starter',price:48,sell:19,salvage:{ore:2,leather:1},stats:{atk:0,hp:0,def:0},look:{weapon:'novice_assn_dagger'}},
  assn_band:{id:'assn_band',name:'黑頭巾',slot:'helm',classId:'assassin',tier:'starter',price:22,sell:9,salvage:{cloth:2},stats:{atk:0,hp:0,def:0},look:{hat:'novice_assn_mask'}},
  assn_vest:{id:'assn_vest',name:'潛行皮甲',slot:'chest',classId:'assassin',tier:'starter',price:34,sell:14,salvage:{leather:2,cloth:1},stats:{atk:0,hp:0,def:0},look:{top:'novice_assn_garb',cape:'novice_assn_scarf'}},
  assn_belt:{id:'assn_belt',name:'暗袋腰帶',slot:'belt',classId:'assassin',tier:'starter',price:16,sell:6,salvage:{leather:1},stats:{atk:0,hp:0,def:0},look:{}},
  assn_legs:{id:'assn_legs',name:'貼身長褲',slot:'legs',classId:'assassin',tier:'starter',price:24,sell:10,salvage:{cloth:2},stats:{atk:0,hp:0,def:0},look:{bottom:'novice_assn_legs'}},
  assn_sandals:{id:'assn_sandals',name:'無聲涼鞋',slot:'boots',classId:'assassin',tier:'starter',price:18,sell:7,salvage:{leather:2},stats:{atk:0,hp:0,def:0},look:{shoes:'novice_assn_boots'}},
  assn_gloves:{id:'assn_gloves',name:'暗影手套',slot:'gloves',classId:'assassin',tier:'starter',price:18,sell:7,salvage:{cloth:1,leather:1},stats:{atk:0,hp:0,def:0},look:{}},

  // 鐵匠鋪升級件(tier craft):數值沿用 RECIPES。外觀 2026-12-02 起用專屬的動漫風「精鐵」部件 craft_*(白銀鋼+青藍能量光,
  // pipeline/scripts/heroloom/make_craft_gear.py 產生,docs/HEROLOOM.md §4.3),不再跟職業新手裝共用 helmet/armor/pants/boots/武器圖。
  // 2026-11-24 精鐵武器分成五個類型(配方見 RECIPES):名字 = 精鐵 + 類型,外觀照類型畫(錘沒有圖時退回劍)。
  // recipe = 對應的 RECIPES id(gearItemView 用它算第 2 階以上的數值)。縮圖由 pipeline/scripts/heroloom/gear-icons.mjs 依 look.weapon 產生。
  // 舊的 craft_weapon 讀檔時換成這五件之一(migrateGearId)。
  craft_sword:{id:'craft_sword',name:'精鐵長劍',slot:'weapon',classId:null,tier:'craft',price:85,sell:38,salvage:{ore:6,wood:3},stats:{atk:8,hp:0,def:0,hpPct:0.04},wtype:'sword',recipe:'sword',look:{weapon:'craft_sword'}},
  craft_hammer:{id:'craft_hammer',name:'精鐵戰錘',slot:'weapon',classId:null,tier:'craft',price:85,sell:38,salvage:{ore:6,wood:3},stats:{atk:7,hp:0,def:3,shieldBonus:0.01},wtype:'blunt',recipe:'hammer',look:{weapon:'craft_hammer'}},
  craft_bow:{id:'craft_bow',name:'精鐵長弓',slot:'weapon',classId:null,tier:'craft',price:85,sell:38,salvage:{ore:6,wood:3},stats:{atk:8,hp:0,def:0,crit:0.03},wtype:'bow',recipe:'bow',look:{weapon:'craft_bow'}},
  craft_staff:{id:'craft_staff',name:'精鐵法杖',slot:'weapon',classId:null,tier:'craft',price:85,sell:38,salvage:{ore:6,wood:3},stats:{atk:8,hp:0,def:0,skillPct:0.04,healPct:0.04},wtype:'staff',recipe:'staff',look:{weapon:'craft_staff'}},
  craft_dagger:{id:'craft_dagger',name:'精鐵匕首',slot:'weapon',classId:null,tier:'craft',price:85,sell:38,salvage:{ore:6,wood:3},stats:{atk:9,hp:0,def:0,crit:0.04,critDmg:0.05},wtype:'dagger',recipe:'dagger',look:{weapon:'craft_dagger'}},
  craft_helm:{id:'craft_helm',name:'精鐵頭盔',slot:'helm',classId:null,tier:'craft',price:90,sell:21,salvage:{cloth:2,ore:3},stats:{atk:0,hp:6,def:2},look:{hat:'craft_helm'}},
  craft_chest:{id:'craft_chest',name:'精鐵胸甲',slot:'chest',classId:null,tier:'craft',price:140,sell:38,salvage:{ore:5,leather:3},stats:{atk:0,hp:22,def:3},look:{top:'craft_armor'}},
  craft_belt:{id:'craft_belt',name:'精鐵腰帶',slot:'belt',classId:null,tier:'craft',price:70,sell:10,salvage:{leather:2},stats:{atk:0,hp:4,def:1},look:{}},
  craft_legs:{id:'craft_legs',name:'精鐵腿甲',slot:'legs',classId:null,tier:'craft',price:110,sell:21,salvage:{ore:3,cloth:2},stats:{atk:0,hp:10,def:2},look:{bottom:'craft_greaves'}},
  craft_boots:{id:'craft_boots',name:'精鐵戰靴',slot:'boots',classId:null,tier:'craft',price:70,sell:10,salvage:{leather:2},stats:{atk:0,hp:4,def:1},look:{shoes:'craft_boots'}},
  craft_gloves:{id:'craft_gloves',name:'精鐵手套',slot:'gloves',classId:null,tier:'craft',price:60,sell:10,salvage:{cloth:2,leather:1},stats:{atk:0,hp:4,def:1},look:{}},

  // ── 2026-12-25 裝備大擴充：6 大主題套裝（24 件）＋ 5 大職業傳說專武（共 29 件 unique 裝備）──
  // tier='unique'：生態區／首領／地下城／秘寶箱取得；永不列入自動賣出舊裝；專武同樣可強化 +0..+10。
  // 1) 翠葉遊俠套裝（rare，草原／白樺林／地下城 F1–15）
  verdant_helm:{id:'verdant_helm',name:'翠葉獵帽',slot:'helm',classId:null,tier:'unique',rarity:'rare',setId:'verdant',price:220,sell:95,salvage:{cloth:6,herb:5},stats:{atk:0,hp:14,def:4,crit:0.02},look:{hat:'archer_hood'}},
  verdant_chest:{id:'verdant_chest',name:'翠葉輕甲',slot:'chest',classId:null,tier:'unique',rarity:'rare',setId:'verdant',price:320,sell:140,salvage:{leather:8,cloth:6},stats:{atk:0,hp:42,def:6,atkSpd:0.03},look:{top:'archer_vest'}},
  verdant_boots:{id:'verdant_boots',name:'疾風草靴',slot:'boots',classId:null,tier:'unique',rarity:'rare',setId:'verdant',price:190,sell:82,salvage:{leather:6,herb:4},stats:{atk:0,hp:12,def:3,atkSpd:0.04},look:{shoes:'archer_boots'}},
  verdant_gloves:{id:'verdant_gloves',name:'藤蔓護手',slot:'gloves',classId:null,tier:'unique',rarity:'rare',setId:'verdant',price:180,sell:78,salvage:{cloth:5,leather:5},stats:{atk:4,hp:10,def:2,crit:0.03},look:{}},
  // 2) 森王古木套裝（superior，森林領主／橡木密林／地下城 F10–25）
  treant_helm:{id:'treant_helm',name:'古樹冠冕',slot:'helm',classId:null,tier:'unique',rarity:'superior',setId:'treant',price:360,sell:160,salvage:{wood:10,herb:6},stats:{atk:0,hp:22,def:6,healPct:0.05},look:{hat:'priest_veil'}},
  treant_chest:{id:'treant_chest',name:'樹心重鎧',slot:'chest',classId:null,tier:'unique',rarity:'superior',setId:'treant',price:520,sell:230,salvage:{wood:14,ore:8},stats:{atk:0,hp:68,def:10,hpPct:0.05},look:{top:'paladin_armor'}},
  treant_belt:{id:'treant_belt',name:'磐根腰帶',slot:'belt',classId:null,tier:'unique',rarity:'superior',setId:'treant',price:290,sell:128,salvage:{wood:8,leather:6},stats:{atk:0,hp:18,def:5,shieldBonus:0.03},look:{}},
  treant_legs:{id:'treant_legs',name:'鐵木護腿',slot:'legs',classId:null,tier:'unique',rarity:'superior',setId:'treant',price:410,sell:180,salvage:{wood:10,ore:6},stats:{atk:0,hp:36,def:7},look:{bottom:'paladin_greaves'}},
  // 3) 寒霜雪原套裝（superior，霜杉林地／白霜雪原／地下城 F20–40）
  frost_helm:{id:'frost_helm',name:'霜冠頭盔',slot:'helm',classId:null,tier:'unique',rarity:'superior',setId:'frost',price:420,sell:185,salvage:{ore:10,cloth:8},stats:{atk:3,hp:20,def:6,skillPct:0.06},look:{hat:'sorc_hat'}},
  frost_chest:{id:'frost_chest',name:'冰晶戰鎧',slot:'chest',classId:null,tier:'unique',rarity:'superior',setId:'frost',price:600,sell:265,salvage:{ore:14,cloth:10},stats:{atk:4,hp:66,def:9,skillPct:0.08},look:{top:'sorc_robe'}},
  frost_legs:{id:'frost_legs',name:'寒鐵腿甲',slot:'legs',classId:null,tier:'unique',rarity:'superior',setId:'frost',price:460,sell:200,salvage:{ore:12,leather:6},stats:{atk:0,hp:38,def:7,crit:0.03},look:{bottom:'archer_legs'}},
  frost_boots:{id:'frost_boots',name:'踏雪戰靴',slot:'boots',classId:null,tier:'unique',rarity:'superior',setId:'frost',price:350,sell:155,salvage:{leather:10,cloth:6},stats:{atk:0,hp:18,def:5,atkSpd:0.05},look:{shoes:'sorc_boots'}},
  // 4) 赤沙烈陽套裝（heroic，灼熱沙丘／地下城 F30–55）
  sunfire_helm:{id:'sunfire_helm',name:'烈陽面甲',slot:'helm',classId:null,tier:'unique',rarity:'heroic',setId:'sunfire',price:640,sell:280,salvage:{ore:14,herb:10},stats:{atk:7,hp:28,def:7,crit:0.04},look:{hat:'berserk_helm'}},
  sunfire_chest:{id:'sunfire_chest',name:'沙金胸甲',slot:'chest',classId:null,tier:'unique',rarity:'heroic',setId:'sunfire',price:880,sell:390,salvage:{ore:18,leather:12},stats:{atk:10,hp:86,def:11,critDmg:0.12},look:{top:'berserk_armor'}},
  sunfire_belt:{id:'sunfire_belt',name:'熾焰腰帶',slot:'belt',classId:null,tier:'unique',rarity:'heroic',setId:'sunfire',price:520,sell:230,salvage:{leather:12,herb:8},stats:{atk:6,hp:24,def:5,lifesteal:0.02},look:{}},
  sunfire_gloves:{id:'sunfire_gloves',name:'焚砂拳套',slot:'gloves',classId:null,tier:'unique',rarity:'heroic',setId:'sunfire',price:540,sell:235,salvage:{leather:12,ore:8},stats:{atk:9,hp:22,def:5,crit:0.05},look:{}},
  // 5) 星輝鐵脊套裝（legendary，鐵脊山麓／高難度首領／地下城 F45+）
  star_helm:{id:'star_helm',name:'星鋼戰盔',slot:'helm',classId:null,tier:'unique',rarity:'legendary',setId:'starforged',price:960,sell:420,salvage:{ore:20,cloth:12},stats:{atk:8,hp:38,def:10,hpPct:0.05},look:{hat:'paladin_helm'}},
  star_chest:{id:'star_chest',name:'星輝聖鎧',slot:'chest',classId:null,tier:'unique',rarity:'legendary',setId:'starforged',price:1320,sell:580,salvage:{ore:26,leather:16},stats:{atk:10,hp:116,def:15,shieldBonus:0.04},look:{top:'paladin_armor',shield:'paladin_shield'}},
  star_legs:{id:'star_legs',name:'星鋼腿甲',slot:'legs',classId:null,tier:'unique',rarity:'legendary',setId:'starforged',price:1020,sell:450,salvage:{ore:20,cloth:12},stats:{atk:6,hp:58,def:11,skillPct:0.08},look:{bottom:'paladin_greaves'}},
  star_boots:{id:'star_boots',name:'流星戰靴',slot:'boots',classId:null,tier:'unique',rarity:'legendary',setId:'starforged',price:840,sell:370,salvage:{leather:18,ore:12},stats:{atk:6,hp:32,def:8,atkSpd:0.07},look:{shoes:'paladin_boots'}},
  // 6) 深淵暗影套裝（legendary，地下城 F50+／深淵傳說箱）
  abyss_helm:{id:'abyss_helm',name:'深淵兜帽',slot:'helm',classId:null,tier:'unique',rarity:'legendary',setId:'abyssal',price:1040,sell:460,salvage:{cloth:18,ore:16},stats:{atk:12,hp:32,def:8,crit:0.06},look:{hat:'assn_mask'}},
  abyss_belt:{id:'abyss_belt',name:'虛空腰帶',slot:'belt',classId:null,tier:'unique',rarity:'legendary',setId:'abyssal',price:860,sell:380,salvage:{leather:16,cloth:14},stats:{atk:11,hp:28,def:7,critDmg:0.16},look:{}},
  abyss_legs:{id:'abyss_legs',name:'影紋護腿',slot:'legs',classId:null,tier:'unique',rarity:'legendary',setId:'abyssal',price:1080,sell:475,salvage:{cloth:18,leather:16},stats:{atk:10,hp:50,def:9,atkSpd:0.06},look:{bottom:'assn_legs'}},
  abyss_gloves:{id:'abyss_gloves',name:'噬魂手套',slot:'gloves',classId:null,tier:'unique',rarity:'legendary',setId:'abyssal',price:940,sell:415,salvage:{cloth:16,leather:14},stats:{atk:14,hp:26,def:6,lifesteal:0.03},look:{}},
  // 7) 5 大職業傳說專武（legendary，地下城深層／深淵傳說箱／高難度首領）
  relic_greatsword:{id:'relic_greatsword',name:'龍血巨劍',slot:'weapon',wtype:'sword',classId:null,tier:'unique',rarity:'legendary',price:1450,sell:640,salvage:{ore:28,wood:16},stats:{atk:44,hp:0,def:0,hpPct:0.15,lifesteal:0.05},look:{weapon:'berserk_sword'}},
  relic_warhammer:{id:'relic_warhammer',name:'聖輝審判錘',slot:'weapon',wtype:'blunt',classId:null,tier:'unique',rarity:'legendary',price:1450,sell:640,salvage:{ore:28,wood:16},stats:{atk:39,hp:0,def:22,shieldBonus:0.08},look:{weapon:'paladin_hammer'}},
  relic_longbow:{id:'relic_longbow',name:'逐星長弓',slot:'weapon',wtype:'bow',classId:null,tier:'unique',rarity:'legendary',price:1450,sell:640,salvage:{wood:28,ore:16},stats:{atk:43,hp:0,def:0,crit:0.14,atkSpd:0.10},look:{weapon:'archer_bow'}},
  relic_staff:{id:'relic_staff',name:'蒼穹秘法杖',slot:'weapon',wtype:'staff',classId:null,tier:'unique',rarity:'legendary',price:1450,sell:640,salvage:{wood:26,ore:18},stats:{atk:43,hp:0,def:0,skillPct:0.24,healPct:0.24},look:{weapon:'sorc_staff'}},
  relic_dagger:{id:'relic_dagger',name:'夜影雙刃',slot:'weapon',wtype:'dagger',classId:null,tier:'unique',rarity:'legendary',price:1450,sell:640,salvage:{ore:26,leather:18},stats:{atk:46,hp:0,def:0,crit:0.16,critDmg:0.40},look:{weapon:'assn_dagger'}},

  // ── 2026-12-25 多層次裝備系統 v2：+33 件進階鍛造裝備（秘銀／龍鱗／星辰神鑄）＋ +24 件主題套裝（6 新套）＋ +10 把英雄／神話專武（總計 149 件）──
  // A) 秘銀系列（11 件，鐵匠鋪 Lv.3 + 地下城 F10 解鎖鍛造，tier='unique', craftSeries='mithril'）
  mithril_sword:{id:'mithril_sword',name:'秘銀長劍',slot:'weapon',wtype:'sword',classId:null,tier:'unique',rarity:'superior',craftSeries:'mithril',price:420,sell:185,salvage:{ore:12,wood:6},stats:{atk:24,hp:0,def:0,hpPct:0.08,atkSpd:0.04},look:{weapon:'craft_sword'}},
  mithril_hammer:{id:'mithril_hammer',name:'秘銀戰錘',slot:'weapon',wtype:'blunt',classId:null,tier:'unique',rarity:'superior',craftSeries:'mithril',price:420,sell:185,salvage:{ore:12,wood:6},stats:{atk:21,hp:0,def:11,shieldBonus:0.04},look:{weapon:'craft_hammer'}},
  mithril_bow:{id:'mithril_bow',name:'秘銀長弓',slot:'weapon',wtype:'bow',classId:null,tier:'unique',rarity:'superior',craftSeries:'mithril',price:420,sell:185,salvage:{wood:12,ore:6},stats:{atk:24,hp:0,def:0,crit:0.08,atkSpd:0.04},look:{weapon:'craft_bow'}},
  mithril_staff:{id:'mithril_staff',name:'秘銀法杖',slot:'weapon',wtype:'staff',classId:null,tier:'unique',rarity:'superior',craftSeries:'mithril',price:420,sell:185,salvage:{wood:10,ore:8},stats:{atk:24,hp:0,def:0,skillPct:0.12,healPct:0.12},look:{weapon:'craft_staff'}},
  mithril_dagger:{id:'mithril_dagger',name:'秘銀匕首',slot:'weapon',wtype:'dagger',classId:null,tier:'unique',rarity:'superior',craftSeries:'mithril',price:420,sell:185,salvage:{ore:10,leather:8},stats:{atk:26,hp:0,def:0,crit:0.09,critDmg:0.18},look:{weapon:'craft_dagger'}},
  mithril_helm:{id:'mithril_helm',name:'秘銀頭盔',slot:'helm',classId:null,tier:'unique',rarity:'superior',craftSeries:'mithril',price:340,sell:150,salvage:{ore:10,cloth:6},stats:{atk:2,hp:22,def:6},look:{hat:'craft_helm'}},
  mithril_chest:{id:'mithril_chest',name:'秘銀胸甲',slot:'chest',classId:null,tier:'unique',rarity:'superior',craftSeries:'mithril',price:490,sell:215,salvage:{ore:14,leather:8},stats:{atk:3,hp:64,def:9},look:{top:'craft_armor'}},
  mithril_belt:{id:'mithril_belt',name:'秘銀腰帶',slot:'belt',classId:null,tier:'unique',rarity:'superior',craftSeries:'mithril',price:270,sell:120,salvage:{leather:8,ore:6},stats:{atk:2,hp:16,def:4},look:{}},
  mithril_legs:{id:'mithril_legs',name:'秘銀腿甲',slot:'legs',classId:null,tier:'unique',rarity:'superior',craftSeries:'mithril',price:380,sell:168,salvage:{ore:10,cloth:8},stats:{atk:2,hp:34,def:7},look:{bottom:'craft_greaves'}},
  mithril_boots:{id:'mithril_boots',name:'秘銀戰靴',slot:'boots',classId:null,tier:'unique',rarity:'superior',craftSeries:'mithril',price:280,sell:124,salvage:{leather:8,ore:6},stats:{atk:0,hp:16,def:5,atkSpd:0.03},look:{shoes:'craft_boots'}},
  mithril_gloves:{id:'mithril_gloves',name:'秘銀手套',slot:'gloves',classId:null,tier:'unique',rarity:'superior',craftSeries:'mithril',price:260,sell:115,salvage:{cloth:8,leather:6},stats:{atk:4,hp:14,def:4,crit:0.02},look:{}},

  // B) 龍鱗系列（11 件，鐵匠鋪 Lv.4 + 地下城 F25 解鎖鍛造，tier='unique', craftSeries='dragonscale'）
  dragon_sword:{id:'dragon_sword',name:'龍鱗巨劍',slot:'weapon',wtype:'sword',classId:null,tier:'unique',rarity:'heroic',craftSeries:'dragonscale',price:780,sell:345,salvage:{ore:18,leather:12},stats:{atk:34,hp:0,def:0,hpPct:0.12,lifesteal:0.03},look:{weapon:'berserk_sword'}},
  dragon_hammer:{id:'dragon_hammer',name:'龍鱗戰錘',slot:'weapon',wtype:'blunt',classId:null,tier:'unique',rarity:'heroic',craftSeries:'dragonscale',price:780,sell:345,salvage:{ore:18,leather:12},stats:{atk:30,hp:0,def:17,shieldBonus:0.06},look:{weapon:'paladin_hammer'}},
  dragon_bow:{id:'dragon_bow',name:'龍鱗獵弓',slot:'weapon',wtype:'bow',classId:null,tier:'unique',rarity:'heroic',craftSeries:'dragonscale',price:780,sell:345,salvage:{wood:18,leather:12},stats:{atk:34,hp:0,def:0,crit:0.11,critDmg:0.20},look:{weapon:'archer_bow'}},
  dragon_staff:{id:'dragon_staff',name:'龍鱗秘杖',slot:'weapon',wtype:'staff',classId:null,tier:'unique',rarity:'heroic',craftSeries:'dragonscale',price:780,sell:345,salvage:{wood:16,ore:14},stats:{atk:34,hp:0,def:0,skillPct:0.18,healPct:0.18},look:{weapon:'sorc_staff'}},
  dragon_dagger:{id:'dragon_dagger',name:'龍鱗毒刃',slot:'weapon',wtype:'dagger',classId:null,tier:'unique',rarity:'heroic',craftSeries:'dragonscale',price:780,sell:345,salvage:{ore:16,leather:14},stats:{atk:36,hp:0,def:0,crit:0.13,critDmg:0.28},look:{weapon:'assn_dagger'}},
  dragon_helm:{id:'dragon_helm',name:'龍鱗頭盔',slot:'helm',classId:null,tier:'unique',rarity:'heroic',craftSeries:'dragonscale',price:620,sell:275,salvage:{ore:14,leather:10},stats:{atk:5,hp:30,def:8,hpPct:0.03},look:{hat:'berserk_helm'}},
  dragon_chest:{id:'dragon_chest',name:'龍鱗戰鎧',slot:'chest',classId:null,tier:'unique',rarity:'heroic',craftSeries:'dragonscale',price:880,sell:390,salvage:{ore:20,leather:14},stats:{atk:8,hp:88,def:12,hpPct:0.04},look:{top:'berserk_armor'}},
  dragon_belt:{id:'dragon_belt',name:'龍鱗腰帶',slot:'belt',classId:null,tier:'unique',rarity:'heroic',craftSeries:'dragonscale',price:510,sell:225,salvage:{leather:14,ore:8},stats:{atk:5,hp:24,def:6,lifesteal:0.02},look:{}},
  dragon_legs:{id:'dragon_legs',name:'龍鱗腿甲',slot:'legs',classId:null,tier:'unique',rarity:'heroic',craftSeries:'dragonscale',price:690,sell:305,salvage:{ore:16,leather:10},stats:{atk:5,hp:48,def:9},look:{bottom:'berserk_legs'}},
  dragon_boots:{id:'dragon_boots',name:'龍鱗戰靴',slot:'boots',classId:null,tier:'unique',rarity:'heroic',craftSeries:'dragonscale',price:520,sell:230,salvage:{leather:14,ore:8},stats:{atk:4,hp:24,def:6,atkSpd:0.05},look:{shoes:'berserk_boots'}},
  dragon_gloves:{id:'dragon_gloves',name:'龍鱗護手',slot:'gloves',classId:null,tier:'unique',rarity:'heroic',craftSeries:'dragonscale',price:500,sell:220,salvage:{leather:14,cloth:8},stats:{atk:8,hp:22,def:5,crit:0.04},look:{}},

  // C) 星辰神鑄系列（11 件，鐵匠鋪 Lv.5 + 地下城 F45 解鎖鍛造，tier='unique', craftSeries='celestial'）
  celestial_sword:{id:'celestial_sword',name:'星辰聖劍',slot:'weapon',wtype:'sword',classId:null,tier:'unique',rarity:'legendary',craftSeries:'celestial',price:1380,sell:610,salvage:{ore:26,wood:16},stats:{atk:45,hp:0,def:0,hpPct:0.16,atkPct:0.06},look:{weapon:'craft_sword'}},
  celestial_hammer:{id:'celestial_hammer',name:'星辰審判錘',slot:'weapon',wtype:'blunt',classId:null,tier:'unique',rarity:'legendary',craftSeries:'celestial',price:1380,sell:610,salvage:{ore:26,wood:16},stats:{atk:40,hp:0,def:23,shieldBonus:0.09},look:{weapon:'craft_hammer'}},
  celestial_bow:{id:'celestial_bow',name:'星穹長弓',slot:'weapon',wtype:'bow',classId:null,tier:'unique',rarity:'legendary',craftSeries:'celestial',price:1380,sell:610,salvage:{wood:26,ore:16},stats:{atk:44,hp:0,def:0,crit:0.15,atkSpd:0.10},look:{weapon:'craft_bow'}},
  celestial_staff:{id:'celestial_staff',name:'星界法杖',slot:'weapon',wtype:'staff',classId:null,tier:'unique',rarity:'legendary',craftSeries:'celestial',price:1380,sell:610,salvage:{wood:24,ore:18},stats:{atk:44,hp:0,def:0,skillPct:0.25,healPct:0.25},look:{weapon:'craft_staff'}},
  celestial_dagger:{id:'celestial_dagger',name:'暗星雙刃',slot:'weapon',wtype:'dagger',classId:null,tier:'unique',rarity:'legendary',craftSeries:'celestial',price:1380,sell:610,salvage:{ore:24,leather:18},stats:{atk:47,hp:0,def:0,crit:0.16,critDmg:0.38},look:{weapon:'craft_dagger'}},
  celestial_helm:{id:'celestial_helm',name:'星辰冠盔',slot:'helm',classId:null,tier:'unique',rarity:'legendary',craftSeries:'celestial',price:1020,sell:450,salvage:{ore:20,cloth:14},stats:{atk:10,hp:42,def:11,crit:0.04},look:{hat:'paladin_helm'}},
  celestial_chest:{id:'celestial_chest',name:'星辰聖鎧',slot:'chest',classId:null,tier:'unique',rarity:'legendary',craftSeries:'celestial',price:1420,sell:625,salvage:{ore:28,leather:16},stats:{atk:14,hp:122,def:16,hpPct:0.06},look:{top:'paladin_armor',shield:'paladin_shield'}},
  celestial_belt:{id:'celestial_belt',name:'星辰腰帶',slot:'belt',classId:null,tier:'unique',rarity:'legendary',craftSeries:'celestial',price:880,sell:390,salvage:{leather:18,cloth:12},stats:{atk:10,hp:32,def:8,skillPct:0.08},look:{}},
  celestial_legs:{id:'celestial_legs',name:'星辰腿甲',slot:'legs',classId:null,tier:'unique',rarity:'legendary',craftSeries:'celestial',price:1120,sell:495,salvage:{ore:22,cloth:14},stats:{atk:9,hp:64,def:12,atkSpd:0.05},look:{bottom:'paladin_greaves'}},
  celestial_boots:{id:'celestial_boots',name:'星辰戰靴',slot:'boots',classId:null,tier:'unique',rarity:'legendary',craftSeries:'celestial',price:900,sell:395,salvage:{leather:18,ore:14},stats:{atk:8,hp:34,def:9,atkSpd:0.08},look:{shoes:'paladin_boots'}},
  celestial_gloves:{id:'celestial_gloves',name:'星辰手甲',slot:'gloves',classId:null,tier:'unique',rarity:'legendary',craftSeries:'celestial',price:920,sell:405,salvage:{cloth:16,ore:14},stats:{atk:13,hp:30,def:7,critDmg:0.15},look:{}},

  // D) 6 套全新主題套裝（24 件：狼嚎／古墓／泰坦／血月／聖殿／混沌神域）
  // 7) 狼嚎狩獵套裝（rare，霜杉林地／草原）
  wolf_helm:{id:'wolf_helm',name:'銀狼戰盔',slot:'helm',classId:null,tier:'unique',rarity:'rare',setId:'wolfpack',price:240,sell:105,salvage:{leather:8,cloth:4},stats:{atk:3,hp:15,def:3,crit:0.03},look:{hat:'berserk_helm'}},
  wolf_chest:{id:'wolf_chest',name:'狼皮獵鎧',slot:'chest',classId:null,tier:'unique',rarity:'rare',setId:'wolfpack',price:340,sell:150,salvage:{leather:10,cloth:6},stats:{atk:5,hp:44,def:5,atkSpd:0.04},look:{top:'berserk_armor'}},
  wolf_belt:{id:'wolf_belt',name:'狼牙腰帶',slot:'belt',classId:null,tier:'unique',rarity:'rare',setId:'wolfpack',price:200,sell:88,salvage:{leather:7,ore:3},stats:{atk:4,hp:12,def:2,critDmg:0.08},look:{}},
  wolf_boots:{id:'wolf_boots',name:'疾狼獵靴',slot:'boots',classId:null,tier:'unique',rarity:'rare',setId:'wolfpack',price:210,sell:92,salvage:{leather:8,cloth:3},stats:{atk:2,hp:14,def:3,atkSpd:0.05},look:{shoes:'berserk_boots'}},
  // 8) 古墓秘法套裝（superior，赤金沙地／地下城 F15–35）
  pharaoh_helm:{id:'pharaoh_helm',name:'法老金冠',slot:'helm',classId:null,tier:'unique',rarity:'superior',setId:'pharaoh',price:410,sell:180,salvage:{cloth:10,ore:8},stats:{atk:4,hp:20,def:5,skillPct:0.07,healPct:0.07},look:{hat:'sorc_hat'}},
  pharaoh_chest:{id:'pharaoh_chest',name:'秘紋法袍',slot:'chest',classId:null,tier:'unique',rarity:'superior',setId:'pharaoh',price:580,sell:255,salvage:{cloth:14,herb:10},stats:{atk:6,hp:62,def:8,skillPct:0.09},look:{top:'sorc_robe'}},
  pharaoh_belt:{id:'pharaoh_belt',name:'聖甲蟲腰帶',slot:'belt',classId:null,tier:'unique',rarity:'superior',setId:'pharaoh',price:340,sell:150,salvage:{cloth:10,ore:6},stats:{atk:4,hp:18,def:4,healPct:0.08},look:{}},
  pharaoh_gloves:{id:'pharaoh_gloves',name:'冥沙法手',slot:'gloves',classId:null,tier:'unique',rarity:'superior',setId:'pharaoh',price:350,sell:155,salvage:{cloth:10,herb:8},stats:{atk:6,hp:16,def:4,crit:0.04},look:{}},
  // 9) 岩甲泰坦套裝（heroic，鐵脊山麓／地下城 F25–45）
  titan_helm:{id:'titan_helm',name:'泰坦巨盔',slot:'helm',classId:null,tier:'unique',rarity:'heroic',setId:'titan',price:650,sell:285,salvage:{ore:16,leather:8},stats:{atk:2,hp:42,def:11,hpPct:0.04},look:{hat:'paladin_helm'}},
  titan_chest:{id:'titan_chest',name:'泰坦壁壘甲',slot:'chest',classId:null,tier:'unique',rarity:'heroic',setId:'titan',price:920,sell:405,salvage:{ore:22,leather:12},stats:{atk:4,hp:112,def:16,shieldBonus:0.05},look:{top:'paladin_armor',shield:'paladin_shield'}},
  titan_legs:{id:'titan_legs',name:'泰坦重腿',slot:'legs',classId:null,tier:'unique',rarity:'heroic',setId:'titan',price:720,sell:315,salvage:{ore:18,leather:10},stats:{atk:2,hp:58,def:12},look:{bottom:'paladin_greaves'}},
  titan_boots:{id:'titan_boots',name:'撼地鐵靴',slot:'boots',classId:null,tier:'unique',rarity:'heroic',setId:'titan',price:580,sell:255,salvage:{ore:14,leather:10},stats:{atk:2,hp:32,def:8,hpPct:0.03},look:{shoes:'paladin_boots'}},
  // 10) 血月狂襲套裝（heroic，困難以上野外／首領／地下城 F35–60）
  blood_helm:{id:'blood_helm',name:'血月面具',slot:'helm',classId:null,tier:'unique',rarity:'heroic',setId:'bloodmoon',price:680,sell:300,salvage:{cloth:14,leather:12},stats:{atk:10,hp:24,def:6,lifesteal:0.03},look:{hat:'assn_mask'}},
  blood_chest:{id:'blood_chest',name:'緋紅獵衣',slot:'chest',classId:null,tier:'unique',rarity:'heroic',setId:'bloodmoon',price:940,sell:415,salvage:{leather:18,cloth:14},stats:{atk:14,hp:76,def:9,critDmg:0.16},look:{top:'assn_garb',cape:'assn_scarf'}},
  blood_legs:{id:'blood_legs',name:'血紋護腿',slot:'legs',classId:null,tier:'unique',rarity:'heroic',setId:'bloodmoon',price:710,sell:310,salvage:{leather:14,cloth:12},stats:{atk:9,hp:42,def:7,crit:0.05},look:{bottom:'assn_legs'}},
  blood_gloves:{id:'blood_gloves',name:'飲血利爪',slot:'gloves',classId:null,tier:'unique',rarity:'heroic',setId:'bloodmoon',price:620,sell:275,salvage:{leather:14,ore:10},stats:{atk:12,hp:20,def:4,lifesteal:0.03},look:{}},
  // 11) 聖殿審判套裝（legendary，地下城 F55+／深淵傳說箱）
  sacred_helm:{id:'sacred_helm',name:'聖殿光冠',slot:'helm',classId:null,tier:'unique',rarity:'legendary',setId:'sacred',price:1080,sell:475,salvage:{ore:20,cloth:16},stats:{atk:8,hp:44,def:11,healPct:0.12},look:{hat:'priest_veil'}},
  sacred_chest:{id:'sacred_chest',name:'聖光熾鎧',slot:'chest',classId:null,tier:'unique',rarity:'legendary',setId:'sacred',price:1440,sell:635,salvage:{ore:26,cloth:18},stats:{atk:10,hp:128,def:16,shieldBonus:0.06},look:{top:'priest_robe'}},
  sacred_belt:{id:'sacred_belt',name:'誓約腰帶',slot:'belt',classId:null,tier:'unique',rarity:'legendary',setId:'sacred',price:900,sell:395,salvage:{cloth:18,ore:14},stats:{atk:8,hp:34,def:9,skillPct:0.10},look:{}},
  sacred_boots:{id:'sacred_boots',name:'天翼聖靴',slot:'boots',classId:null,tier:'unique',rarity:'legendary',setId:'sacred',price:920,sell:405,salvage:{cloth:18,leather:14},stats:{atk:7,hp:34,def:9,atkSpd:0.07},look:{shoes:'priest_boots'}},
  // 12) 混沌神域套裝（mythic，地下城 F70+／神話星域箱）
  chaos_helm:{id:'chaos_helm',name:'混沌之冠',slot:'helm',classId:null,tier:'unique',rarity:'mythic',setId:'chaos',price:1680,sell:740,salvage:{ore:28,cloth:22},stats:{atk:18,hp:54,def:14,crit:0.08,critDmg:0.18},look:{hat:'sorc_hat'}},
  chaos_chest:{id:'chaos_chest',name:'混沌裹衣',slot:'chest',classId:null,tier:'unique',rarity:'mythic',setId:'chaos',price:2200,sell:970,salvage:{ore:36,leather:26},stats:{atk:22,hp:152,def:20,atkPct:0.08,hpPct:0.08},look:{top:'paladin_armor'}},
  chaos_legs:{id:'chaos_legs',name:'混沌長脛',slot:'legs',classId:null,tier:'unique',rarity:'mythic',setId:'chaos',price:1740,sell:765,salvage:{ore:30,cloth:22},stats:{atk:16,hp:80,def:14,atkSpd:0.09},look:{bottom:'paladin_greaves'}},
  chaos_gloves:{id:'chaos_gloves',name:'混沌之握',slot:'gloves',classId:null,tier:'unique',rarity:'mythic',setId:'chaos',price:1580,sell:695,salvage:{ore:26,leather:22},stats:{atk:20,hp:42,def:10,lifesteal:0.05,skillPct:0.12},look:{}},

  // E) 5 把英雄級區域專武（heroic，中期即可入手）
  wild_claymore:{id:'wild_claymore',name:'狂野大劍',slot:'weapon',wtype:'sword',classId:null,tier:'unique',rarity:'heroic',price:760,sell:335,salvage:{ore:18,wood:12},stats:{atk:33,hp:0,def:0,hpPct:0.10,crit:0.05},look:{weapon:'berserk_sword'}},
  oak_maul:{id:'oak_maul',name:'古木巨錘',slot:'weapon',wtype:'blunt',classId:null,tier:'unique',rarity:'heroic',price:760,sell:335,salvage:{wood:20,ore:10},stats:{atk:29,hp:0,def:16,shieldBonus:0.05},look:{weapon:'paladin_hammer'}},
  wind_recurve:{id:'wind_recurve',name:'疾風反曲弓',slot:'weapon',wtype:'bow',classId:null,tier:'unique',rarity:'heroic',price:760,sell:335,salvage:{wood:20,leather:10},stats:{atk:33,hp:0,def:0,crit:0.10,atkSpd:0.08},look:{weapon:'archer_bow'}},
  frost_scepter:{id:'frost_scepter',name:'寒霜權杖',slot:'weapon',wtype:'staff',classId:null,tier:'unique',rarity:'heroic',price:760,sell:335,salvage:{wood:16,ore:14},stats:{atk:33,hp:0,def:0,skillPct:0.18,healPct:0.16},look:{weapon:'sorc_staff'}},
  venom_fang:{id:'venom_fang',name:'劇毒牙刃',slot:'weapon',wtype:'dagger',classId:null,tier:'unique',rarity:'heroic',price:760,sell:335,salvage:{ore:16,herb:14},stats:{atk:35,hp:0,def:0,crit:0.12,lifesteal:0.04},look:{weapon:'assn_dagger'}},

  // F) 5 把神話級終極武器（mythic，地下城深層／神話星域箱）
  mythic_excalibur:{id:'mythic_excalibur',name:'破曉之誓',slot:'weapon',wtype:'sword',classId:null,tier:'unique',rarity:'mythic',price:2400,sell:1050,salvage:{ore:40,wood:24},stats:{atk:62,hp:0,def:0,hpPct:0.20,atkPct:0.10,lifesteal:0.06},look:{weapon:'berserk_sword'}},
  mythic_mjolnir:{id:'mythic_mjolnir',name:'雷鳴之錘',slot:'weapon',wtype:'blunt',classId:null,tier:'unique',rarity:'mythic',price:2400,sell:1050,salvage:{ore:40,wood:24},stats:{atk:55,hp:0,def:32,shieldBonus:0.12,hpPct:0.12},look:{weapon:'paladin_hammer'}},
  mythic_artemis:{id:'mythic_artemis',name:'星隕之弦',slot:'weapon',wtype:'bow',classId:null,tier:'unique',rarity:'mythic',price:2400,sell:1050,salvage:{wood:40,ore:24},stats:{atk:60,hp:0,def:0,crit:0.20,critDmg:0.35,atkSpd:0.14},look:{weapon:'archer_bow'}},
  mythic_astrum:{id:'mythic_astrum',name:'太初之語',slot:'weapon',wtype:'staff',classId:null,tier:'unique',rarity:'mythic',price:2400,sell:1050,salvage:{wood:38,ore:26},stats:{atk:60,hp:0,def:0,skillPct:0.35,healPct:0.35,crit:0.10},look:{weapon:'sorc_staff'}},
  mythic_eclipse:{id:'mythic_eclipse',name:'永夜噬影',slot:'weapon',wtype:'dagger',classId:null,tier:'unique',rarity:'mythic',price:2400,sell:1050,salvage:{ore:38,leather:26},stats:{atk:65,hp:0,def:0,crit:0.22,critDmg:0.55,lifesteal:0.05},look:{weapon:'assn_dagger'}},

  // ── 2026-12-25 主流 RPG 完整品階金字塔擴充（白 → 綠 → 藍 → 紫 → 金 → 紅，+77 件，總計 226 件裝備）──
  // G) 【白裝・普通 common】最容易取得（22 件：粗製旅人 11 件 + 民兵鐵製 11 件，野外 ~12% 掉落）
  white_sword:{id:'white_sword',name:'生鐵短劍',slot:'weapon',wtype:'sword',classId:null,tier:'unique',rarity:'common',price:45,sell:18,salvage:{ore:2,wood:1},stats:{atk:5,hp:0,def:0},look:{weapon:'novice_berserk_sword'}},
  white_hammer:{id:'white_hammer',name:'粗鐵木錘',slot:'weapon',wtype:'blunt',classId:null,tier:'unique',rarity:'common',price:45,sell:18,salvage:{ore:2,wood:1},stats:{atk:4,hp:0,def:1},look:{weapon:'novice_paladin_hammer'}},
  white_bow:{id:'white_bow',name:'樺木短弓',slot:'weapon',wtype:'bow',classId:null,tier:'unique',rarity:'common',price:45,sell:18,salvage:{wood:3},stats:{atk:5,hp:0,def:0},look:{weapon:'novice_archer_bow'}},
  white_staff:{id:'white_staff',name:'橡木學徒杖',slot:'weapon',wtype:'staff',classId:null,tier:'unique',rarity:'common',price:45,sell:18,salvage:{wood:3},stats:{atk:5,hp:0,def:0},look:{weapon:'novice_sorc_staff'}},
  white_dagger:{id:'white_dagger',name:'鏽鐵小刀',slot:'weapon',wtype:'dagger',classId:null,tier:'unique',rarity:'common',price:45,sell:18,salvage:{ore:2,leather:1},stats:{atk:6,hp:0,def:0},look:{weapon:'novice_assn_dagger'}},
  white_helm:{id:'white_helm',name:'粗布兜帽',slot:'helm',classId:null,tier:'unique',rarity:'common',price:36,sell:14,salvage:{cloth:2},stats:{atk:0,hp:4,def:1},look:{hat:'novice_archer_hood'}},
  white_chest:{id:'white_chest',name:'粗皮胸衣',slot:'chest',classId:null,tier:'unique',rarity:'common',price:52,sell:21,salvage:{leather:2,cloth:1},stats:{atk:0,hp:12,def:2},look:{top:'novice_archer_vest'}},
  white_belt:{id:'white_belt',name:'麻繩腰帶',slot:'belt',classId:null,tier:'unique',rarity:'common',price:28,sell:11,salvage:{cloth:1,leather:1},stats:{atk:0,hp:3,def:1},look:{}},
  white_legs:{id:'white_legs',name:'粗布護腿',slot:'legs',classId:null,tier:'unique',rarity:'common',price:40,sell:16,salvage:{cloth:2},stats:{atk:0,hp:6,def:1},look:{bottom:'novice_archer_legs'}},
  white_boots:{id:'white_boots',name:'旅人草靴',slot:'boots',classId:null,tier:'unique',rarity:'common',price:32,sell:13,salvage:{leather:2},stats:{atk:0,hp:3,def:1},look:{shoes:'novice_archer_boots'}},
  white_gloves:{id:'white_gloves',name:'麻布手套',slot:'gloves',classId:null,tier:'unique',rarity:'common',price:30,sell:12,salvage:{cloth:2},stats:{atk:1,hp:2,def:1},look:{}},

  militia_sword:{id:'militia_sword',name:'民兵長劍',slot:'weapon',wtype:'sword',classId:null,tier:'unique',rarity:'common',price:70,sell:28,salvage:{ore:3,wood:2},stats:{atk:7,hp:0,def:0,hpPct:0.02},look:{weapon:'novice_berserk_sword'}},
  militia_hammer:{id:'militia_hammer',name:'哨兵鐵錘',slot:'weapon',wtype:'blunt',classId:null,tier:'unique',rarity:'common',price:70,sell:28,salvage:{ore:3,wood:2},stats:{atk:6,hp:0,def:2},look:{weapon:'novice_paladin_hammer'}},
  militia_bow:{id:'militia_bow',name:'獵手長弓',slot:'weapon',wtype:'bow',classId:null,tier:'unique',rarity:'common',price:70,sell:28,salvage:{wood:3,leather:1},stats:{atk:7,hp:0,def:0,crit:0.01},look:{weapon:'novice_archer_bow'}},
  militia_staff:{id:'militia_staff',name:'杉木魔杖',slot:'weapon',wtype:'staff',classId:null,tier:'unique',rarity:'common',price:70,sell:28,salvage:{wood:3,ore:1},stats:{atk:7,hp:0,def:0,skillPct:0.02},look:{weapon:'novice_sorc_staff'}},
  militia_dagger:{id:'militia_dagger',name:'斥候短刃',slot:'weapon',wtype:'dagger',classId:null,tier:'unique',rarity:'common',price:70,sell:28,salvage:{ore:3,leather:1},stats:{atk:8,hp:0,def:0,crit:0.02},look:{weapon:'novice_assn_dagger'}},
  militia_helm:{id:'militia_helm',name:'民兵鐵帽',slot:'helm',classId:null,tier:'unique',rarity:'common',price:58,sell:23,salvage:{ore:2,cloth:2},stats:{atk:0,hp:6,def:2},look:{hat:'novice_paladin_helm'}},
  militia_chest:{id:'militia_chest',name:'民兵皮鎧',slot:'chest',classId:null,tier:'unique',rarity:'common',price:84,sell:34,salvage:{leather:3,ore:2},stats:{atk:0,hp:18,def:3},look:{top:'novice_paladin_armor'}},
  militia_belt:{id:'militia_belt',name:'鐵扣腰帶',slot:'belt',classId:null,tier:'unique',rarity:'common',price:46,sell:18,salvage:{leather:2,ore:1},stats:{atk:0,hp:4,def:1},look:{}},
  militia_legs:{id:'militia_legs',name:'民兵護腿',slot:'legs',classId:null,tier:'unique',rarity:'common',price:64,sell:26,salvage:{ore:2,cloth:2},stats:{atk:0,hp:9,def:2},look:{bottom:'novice_paladin_legs'}},
  militia_boots:{id:'militia_boots',name:'行軍皮靴',slot:'boots',classId:null,tier:'unique',rarity:'common',price:52,sell:21,salvage:{leather:3},stats:{atk:0,hp:5,def:1},look:{shoes:'novice_paladin_boots'}},
  militia_gloves:{id:'militia_gloves',name:'皮製護手',slot:'gloves',classId:null,tier:'unique',rarity:'common',price:48,sell:19,salvage:{leather:2,cloth:1},stats:{atk:1,hp:4,def:1},look:{}},

  // H) 【綠裝・精良 uncommon】容易取得（22 件：青銅鍛造 11 件 + 2 套入門綠裝 8 件 + 3 件實用綠裝散件）
  bronze_sword:{id:'bronze_sword',name:'青銅闊劍',slot:'weapon',wtype:'sword',classId:null,tier:'unique',rarity:'uncommon',craftSeries:'bronze',price:135,sell:58,salvage:{ore:5,wood:3},stats:{atk:11,hp:0,def:0,hpPct:0.04},look:{weapon:'craft_sword'}},
  bronze_hammer:{id:'bronze_hammer',name:'青銅重錘',slot:'weapon',wtype:'blunt',classId:null,tier:'unique',rarity:'uncommon',craftSeries:'bronze',price:135,sell:58,salvage:{ore:5,wood:3},stats:{atk:10,hp:0,def:4,shieldBonus:0.02},look:{weapon:'craft_hammer'}},
  bronze_bow:{id:'bronze_bow',name:'複合獵弓',slot:'weapon',wtype:'bow',classId:null,tier:'unique',rarity:'uncommon',craftSeries:'bronze',price:135,sell:58,salvage:{wood:5,leather:3},stats:{atk:11,hp:0,def:0,crit:0.04},look:{weapon:'craft_bow'}},
  bronze_staff:{id:'bronze_staff',name:'翡翠魔杖',slot:'weapon',wtype:'staff',classId:null,tier:'unique',rarity:'uncommon',craftSeries:'bronze',price:135,sell:58,salvage:{wood:5,herb:3},stats:{atk:11,hp:0,def:0,skillPct:0.05,healPct:0.05},look:{weapon:'craft_staff'}},
  bronze_dagger:{id:'bronze_dagger',name:'青銅刺刃',slot:'weapon',wtype:'dagger',classId:null,tier:'unique',rarity:'uncommon',craftSeries:'bronze',price:135,sell:58,salvage:{ore:5,leather:3},stats:{atk:12,hp:0,def:0,crit:0.05,critDmg:0.06},look:{weapon:'craft_dagger'}},
  bronze_helm:{id:'bronze_helm',name:'青銅頭盔',slot:'helm',classId:null,tier:'unique',rarity:'uncommon',craftSeries:'bronze',price:110,sell:48,salvage:{ore:4,cloth:3},stats:{atk:0,hp:10,def:3},look:{hat:'craft_helm'}},
  bronze_chest:{id:'bronze_chest',name:'青銅鱗甲',slot:'chest',classId:null,tier:'unique',rarity:'uncommon',craftSeries:'bronze',price:165,sell:72,salvage:{ore:6,leather:4},stats:{atk:0,hp:29,def:5},look:{top:'craft_armor'}},
  bronze_belt:{id:'bronze_belt',name:'青銅腰帶',slot:'belt',classId:null,tier:'unique',rarity:'uncommon',craftSeries:'bronze',price:90,sell:39,salvage:{leather:4,ore:2},stats:{atk:0,hp:7,def:2},look:{}},
  bronze_legs:{id:'bronze_legs',name:'青銅腿甲',slot:'legs',classId:null,tier:'unique',rarity:'uncommon',craftSeries:'bronze',price:130,sell:56,salvage:{ore:5,cloth:3},stats:{atk:0,hp:15,def:3},look:{bottom:'craft_greaves'}},
  bronze_boots:{id:'bronze_boots',name:'青銅戰靴',slot:'boots',classId:null,tier:'unique',rarity:'uncommon',craftSeries:'bronze',price:95,sell:42,salvage:{leather:4,ore:2},stats:{atk:0,hp:7,def:2,atkSpd:0.02},look:{shoes:'craft_boots'}},
  bronze_gloves:{id:'bronze_gloves',name:'青銅護手',slot:'gloves',classId:null,tier:'unique',rarity:'uncommon',craftSeries:'bronze',price:88,sell:38,salvage:{cloth:3,leather:3},stats:{atk:2,hp:6,def:2},look:{}},

  adv_helm:{id:'adv_helm',name:'冒險羽帽',slot:'helm',classId:null,tier:'unique',rarity:'uncommon',setId:'novice_set',price:125,sell:54,salvage:{cloth:4,leather:2},stats:{atk:1,hp:10,def:3,goldPct:0.05},look:{hat:'archer_hood'}},
  adv_chest:{id:'adv_chest',name:'冒險皮衣',slot:'chest',classId:null,tier:'unique',rarity:'uncommon',setId:'novice_set',price:180,sell:78,salvage:{leather:5,cloth:4},stats:{atk:2,hp:30,def:4,atkSpd:0.02},look:{top:'archer_vest'}},
  adv_boots:{id:'adv_boots',name:'疾步皮靴',slot:'boots',classId:null,tier:'unique',rarity:'uncommon',setId:'novice_set',price:110,sell:48,salvage:{leather:4,cloth:2},stats:{atk:0,hp:8,def:2,atkSpd:0.03},look:{shoes:'archer_boots'}},
  adv_gloves:{id:'adv_gloves',name:'採集手套',slot:'gloves',classId:null,tier:'unique',rarity:'uncommon',setId:'novice_set',price:105,sell:45,salvage:{cloth:4,leather:2},stats:{atk:2,hp:7,def:2,goldPct:0.05},look:{}},

  oak_helm:{id:'oak_helm',name:'硬木頭盔',slot:'helm',classId:null,tier:'unique',rarity:'uncommon',setId:'oakguard',price:130,sell:56,salvage:{wood:5,cloth:2},stats:{atk:0,hp:12,def:4},look:{hat:'paladin_helm'}},
  oak_chest:{id:'oak_chest',name:'橡木護胸',slot:'chest',classId:null,tier:'unique',rarity:'uncommon',setId:'oakguard',price:195,sell:85,salvage:{wood:7,leather:3},stats:{atk:0,hp:34,def:6},look:{top:'paladin_armor'}},
  oak_belt:{id:'oak_belt',name:'樹皮腰帶',slot:'belt',classId:null,tier:'unique',rarity:'uncommon',setId:'oakguard',price:105,sell:46,salvage:{wood:4,leather:2},stats:{atk:0,hp:9,def:3},look:{}},
  oak_legs:{id:'oak_legs',name:'硬木護腿',slot:'legs',classId:null,tier:'unique',rarity:'uncommon',setId:'oakguard',price:145,sell:62,salvage:{wood:5,cloth:3},stats:{atk:0,hp:18,def:4},look:{bottom:'paladin_greaves'}},

  lucky_belt:{id:'lucky_belt',name:'幸運商旅腰帶',slot:'belt',classId:null,tier:'unique',rarity:'uncommon',price:120,sell:52,salvage:{leather:4,cloth:3},stats:{atk:0,hp:8,def:2,goldPct:0.12},look:{}},
  swift_boots:{id:'swift_boots',name:'輕羽跑靴',slot:'boots',classId:null,tier:'unique',rarity:'uncommon',price:125,sell:54,salvage:{leather:4,cloth:3},stats:{atk:1,hp:8,def:2,atkSpd:0.05},look:{shoes:'archer_boots'}},
  hunter_gloves:{id:'hunter_gloves',name:'精準射擊手套',slot:'gloves',classId:null,tier:'unique',rarity:'uncommon',price:125,sell:54,salvage:{leather:4,cloth:3},stats:{atk:3,hp:6,def:2,crit:0.04},look:{}},

  // I) 【藍裝・稀有 rare】中階主力（15 件：符文鋼鍛造 11 件 + 暴風遊俠套裝 4 件）
  rune_sword:{id:'rune_sword',name:'符文騎士劍',slot:'weapon',wtype:'sword',classId:null,tier:'unique',rarity:'rare',craftSeries:'runesteel',price:260,sell:115,salvage:{ore:8,wood:5},stats:{atk:17,hp:0,def:0,hpPct:0.06,crit:0.03},look:{weapon:'craft_sword'}},
  rune_hammer:{id:'rune_hammer',name:'符文聖錘',slot:'weapon',wtype:'blunt',classId:null,tier:'unique',rarity:'rare',craftSeries:'runesteel',price:260,sell:115,salvage:{ore:8,wood:5},stats:{atk:15,hp:0,def:7,shieldBonus:0.03},look:{weapon:'craft_hammer'}},
  rune_bow:{id:'rune_bow',name:'符文長弓',slot:'weapon',wtype:'bow',classId:null,tier:'unique',rarity:'rare',craftSeries:'runesteel',price:260,sell:115,salvage:{wood:8,ore:5},stats:{atk:17,hp:0,def:0,crit:0.06,atkSpd:0.03},look:{weapon:'craft_bow'}},
  rune_staff:{id:'rune_staff',name:'符文奧杖',slot:'weapon',wtype:'staff',classId:null,tier:'unique',rarity:'rare',craftSeries:'runesteel',price:260,sell:115,salvage:{wood:7,ore:6},stats:{atk:17,hp:0,def:0,skillPct:0.08,healPct:0.08},look:{weapon:'craft_staff'}},
  rune_dagger:{id:'rune_dagger',name:'符文影刃',slot:'weapon',wtype:'dagger',classId:null,tier:'unique',rarity:'rare',craftSeries:'runesteel',price:260,sell:115,salvage:{ore:7,leather:6},stats:{atk:19,hp:0,def:0,crit:0.07,critDmg:0.12},look:{weapon:'craft_dagger'}},
  rune_helm:{id:'rune_helm',name:'符文戰盔',slot:'helm',classId:null,tier:'unique',rarity:'rare',craftSeries:'runesteel',price:210,sell:92,salvage:{ore:7,cloth:4},stats:{atk:2,hp:16,def:4},look:{hat:'craft_helm'}},
  rune_chest:{id:'rune_chest',name:'符文胸甲',slot:'chest',classId:null,tier:'unique',rarity:'rare',craftSeries:'runesteel',price:310,sell:135,salvage:{ore:10,leather:6},stats:{atk:2,hp:46,def:7},look:{top:'craft_armor'}},
  rune_belt:{id:'rune_belt',name:'符文腰帶',slot:'belt',classId:null,tier:'unique',rarity:'rare',craftSeries:'runesteel',price:175,sell:76,salvage:{leather:6,ore:4},stats:{atk:1,hp:12,def:3},look:{}},
  rune_legs:{id:'rune_legs',name:'符文腿甲',slot:'legs',classId:null,tier:'unique',rarity:'rare',craftSeries:'runesteel',price:240,sell:105,salvage:{ore:8,cloth:5},stats:{atk:1,hp:24,def:5},look:{bottom:'craft_greaves'}},
  rune_boots:{id:'rune_boots',name:'符文戰靴',slot:'boots',classId:null,tier:'unique',rarity:'rare',craftSeries:'runesteel',price:180,sell:78,salvage:{leather:6,ore:4},stats:{atk:0,hp:12,def:4,atkSpd:0.03},look:{shoes:'craft_boots'}},
  rune_gloves:{id:'rune_gloves',name:'符文護手',slot:'gloves',classId:null,tier:'unique',rarity:'rare',craftSeries:'runesteel',price:170,sell:74,salvage:{cloth:5,leather:5},stats:{atk:3,hp:10,def:3,crit:0.02},look:{}},

  storm_helm:{id:'storm_helm',name:'疾風頭帶',slot:'helm',classId:null,tier:'unique',rarity:'rare',setId:'stormrunner',price:250,sell:110,salvage:{cloth:7,leather:5},stats:{atk:3,hp:16,def:4,atkSpd:0.04},look:{hat:'assn_mask'}},
  storm_chest:{id:'storm_chest',name:'風行皮鎧',slot:'chest',classId:null,tier:'unique',rarity:'rare',setId:'stormrunner',price:350,sell:155,salvage:{leather:9,cloth:7},stats:{atk:5,hp:46,def:6,atkSpd:0.05},look:{top:'assn_garb',cape:'assn_scarf'}},
  storm_legs:{id:'storm_legs',name:'疾風護腿',slot:'legs',classId:null,tier:'unique',rarity:'rare',setId:'stormrunner',price:270,sell:118,salvage:{leather:7,cloth:6},stats:{atk:3,hp:24,def:5,crit:0.03},look:{bottom:'assn_legs'}},
  storm_boots:{id:'storm_boots',name:'馭風長靴',slot:'boots',classId:null,tier:'unique',rarity:'rare',setId:'stormrunner',price:225,sell:98,salvage:{leather:7,cloth:4},stats:{atk:2,hp:14,def:4,atkSpd:0.06},look:{shoes:'assn_boots'}},

  // J) 【紫裝・史詩 heroic】（6 件：暗月魔導套 4 件 + 2 件史詩散件）
  darkmoon_helm:{id:'darkmoon_helm',name:'暗月法冠',slot:'helm',classId:null,tier:'unique',rarity:'heroic',setId:'darkmoon',price:660,sell:290,salvage:{cloth:14,ore:10},stats:{atk:8,hp:26,def:6,skillPct:0.10},look:{hat:'sorc_hat'}},
  darkmoon_chest:{id:'darkmoon_chest',name:'暗月法袍',slot:'chest',classId:null,tier:'unique',rarity:'heroic',setId:'darkmoon',price:900,sell:395,salvage:{cloth:18,herb:14},stats:{atk:11,hp:78,def:9,skillPct:0.12,healPct:0.10},look:{top:'sorc_robe'}},
  darkmoon_belt:{id:'darkmoon_belt',name:'星月腰帶',slot:'belt',classId:null,tier:'unique',rarity:'heroic',setId:'darkmoon',price:540,sell:238,salvage:{cloth:12,ore:8},stats:{atk:7,hp:22,def:5,crit:0.05},look:{}},
  darkmoon_gloves:{id:'darkmoon_gloves',name:'冥月手套',slot:'gloves',classId:null,tier:'unique',rarity:'heroic',setId:'darkmoon',price:560,sell:245,salvage:{cloth:12,herb:10},stats:{atk:9,hp:20,def:5,skillPct:0.08,healPct:0.08},look:{}},
  vamp_chest:{id:'vamp_chest',name:'鮮血伯爵禮服',slot:'chest',classId:null,tier:'unique',rarity:'heroic',price:920,sell:405,salvage:{cloth:18,leather:14},stats:{atk:12,hp:84,def:9,lifesteal:0.05},look:{top:'assn_garb',cape:'assn_scarf'}},
  berserk_gloves_epic:{id:'berserk_gloves_epic',name:'狂戰霸王拳套',slot:'gloves',classId:null,tier:'unique',rarity:'heroic',price:600,sell:265,salvage:{ore:14,leather:12},stats:{atk:13,hp:24,def:6,critDmg:0.22},look:{}},

  // K) 【金裝・傳說 legendary】（6 件：龍帝霸權套 4 件 + 2 件傳說散件）
  dlord_helm:{id:'dlord_helm',name:'龍帝王冠',slot:'helm',classId:null,tier:'unique',rarity:'legendary',setId:'dragonlord',price:1120,sell:490,salvage:{ore:22,leather:14},stats:{atk:12,hp:44,def:11,crit:0.05},look:{hat:'berserk_helm'}},
  dlord_chest:{id:'dlord_chest',name:'龍帝魔鎧',slot:'chest',classId:null,tier:'unique',rarity:'legendary',setId:'dragonlord',price:1500,sell:660,salvage:{ore:28,leather:18},stats:{atk:16,hp:130,def:16,hpPct:0.06,critDmg:0.15},look:{top:'berserk_armor'}},
  dlord_legs:{id:'dlord_legs',name:'龍帝重腿',slot:'legs',classId:null,tier:'unique',rarity:'legendary',setId:'dragonlord',price:1160,sell:510,salvage:{ore:22,leather:16},stats:{atk:11,hp:66,def:12,lifesteal:0.03},look:{bottom:'berserk_legs'}},
  dlord_boots:{id:'dlord_boots',name:'龍帝戰靴',slot:'boots',classId:null,tier:'unique',rarity:'legendary',setId:'dragonlord',price:960,sell:420,salvage:{leather:20,ore:14},stats:{atk:9,hp:36,def:9,atkSpd:0.07},look:{shoes:'berserk_boots'}},
  phoenix_belt:{id:'phoenix_belt',name:'不死鳥腰帶',slot:'belt',classId:null,tier:'unique',rarity:'legendary',price:980,sell:430,salvage:{cloth:18,herb:16},stats:{atk:8,hp:36,def:9,healPct:0.20,hpPct:0.12},look:{}},
  shadow_gloves_leg:{id:'shadow_gloves_leg',name:'影王刺殺手甲',slot:'gloves',classId:null,tier:'unique',rarity:'legendary',price:1020,sell:450,salvage:{leather:18,ore:16},stats:{atk:16,hp:28,def:7,crit:0.10,critDmg:0.25},look:{}},

  // L) 【紅裝・神話 mythic】（6 件：永恆創世套 4 件 + 2 件神話極品散件）
  eternal_helm:{id:'eternal_helm',name:'永恆之冕',slot:'helm',classId:null,tier:'unique',rarity:'mythic',setId:'eternity',price:1720,sell:755,salvage:{ore:28,cloth:24},stats:{atk:16,hp:60,def:16,healPct:0.16,skillPct:0.16},look:{hat:'priest_veil'}},
  eternal_chest:{id:'eternal_chest',name:'永恆聖衣',slot:'chest',classId:null,tier:'unique',rarity:'mythic',setId:'eternity',price:2280,sell:1000,salvage:{ore:36,cloth:28},stats:{atk:18,hp:166,def:22,shieldBonus:0.08,hpPct:0.10},look:{top:'priest_robe'}},
  eternal_belt:{id:'eternal_belt',name:'永恆星帶',slot:'belt',classId:null,tier:'unique',rarity:'mythic',setId:'eternity',price:1560,sell:685,salvage:{cloth:26,ore:22},stats:{atk:14,hp:46,def:12,skillPct:0.14,healPct:0.14},look:{}},
  eternal_boots:{id:'eternal_boots',name:'星界行靴',slot:'boots',classId:null,tier:'unique',rarity:'mythic',setId:'eternity',price:1600,sell:700,salvage:{cloth:26,leather:22},stats:{atk:12,hp:48,def:13,atkSpd:0.10,hpPct:0.06},look:{shoes:'priest_boots'}},
  god_gloves:{id:'god_gloves',name:'黃昏之握',slot:'gloves',classId:null,tier:'unique',rarity:'mythic',price:1800,sell:790,salvage:{ore:30,leather:24},stats:{atk:24,hp:44,def:11,atkPct:0.12,crit:0.10,critDmg:0.30},look:{}},
  void_legs:{id:'void_legs',name:'虛空行者',slot:'legs',classId:null,tier:'unique',rarity:'mythic',price:1840,sell:810,salvage:{cloth:28,leather:26},stats:{atk:18,hp:82,def:14,atkSpd:0.12,lifesteal:0.06},look:{bottom:'assn_legs'}},
};

// ── 2026-12-25 全 6 職業專屬套裝（初階綠 → 中階藍 → 高階紫 → 最高階神話紅，6 職業 × 4 階 × 4 件 = 96 件，總裝備 322 件）──
const CLASS_GEAR_TIERS=[
  {key:'t1',rarity:'uncommon',price:150,sell:66,wAtk:12,aHp:[12,34,16],aDef:[3,5,3],sal:4,src:'野外一般魔物／旅人補給箱'},
  {key:'t2',rarity:'rare',price:320,sell:142,wAtk:20,aHp:[20,56,28],aDef:[5,8,5],sal:8,src:'野外生態區／地下城 F5–30／秘寶箱'},
  {key:'t3',rarity:'heroic',price:760,sell:335,wAtk:36,aHp:[34,94,48],aDef:[9,13,8],sal:16,src:'首領討伐／地下城 F25–55／秘寶箱'},
  {key:'t4',rarity:'mythic',price:2100,sell:920,wAtk:64,aHp:[62,168,84],aDef:[15,22,14],sal:30,src:'噩夢首領／地下城 F60+／神話星域箱'},
];
const CLASS_GEAR_PLANS=[
  {cid:'berserker',wtype:'sword',slots:['weapon','helm','chest','gloves'],
   looks:[{weapon:'berserk_sword'},{hat:'berserk_helm'},{top:'berserk_armor'},{}],salMats:['ore','leather'],
   tiers:[
     {set:'cls_ber_1',setNm:'狂蠻見習套裝',names:['粗鋼戰劍','蠻骨頭環','獸皮戰甲','粗鐵護腕'],
      wSub:{hpPct:0.04,lifesteal:0.02},aSub:[{atkPct:0.02},{hpPct:0.04},{crit:0.03}],
      b2:['生命 +8%、吸血 +2%',{hpPct:0.08,lifesteal:0.02}],b4:['攻擊 +8%、反傷 +10%',{atkPct:0.08,thorns:0.10}]},
     {set:'cls_ber_2',setNm:'血怒狂戰套裝',names:['嗜血斬劍','血狼戰盔','狂怒重鎧','碎骨護手'],
      wSub:{hpPct:0.08,lifesteal:0.03,bossDmg:0.08},aSub:[{crit:0.04},{hpPct:0.06,thorns:0.08},{critDmg:0.12}],
      b2:['吸血 +3%、攻擊 +10%',{lifesteal:0.03,atkPct:0.10}],b4:['暴傷 +20%、首領增傷 +15%',{critDmg:0.20,bossDmg:0.15}]},
     {set:'cls_ber_3',setNm:'破軍戰神套裝',names:['破軍大劍','戰神角盔','血鋼魔鎧','裂地拳套'],
      wSub:{hpPct:0.12,lifesteal:0.05,bossDmg:0.15},aSub:[{atkPct:0.06,crit:0.05},{hpPct:0.10,dmgRed:0.05},{critDmg:0.20,thorns:0.12}],
      b2:['攻擊 +14%、吸血 +4%',{atkPct:0.14,lifesteal:0.04}],b4:['首領增傷 +25%、暴傷 +28%、反傷 +18%',{bossDmg:0.25,critDmg:0.28,thorns:0.18}]},
     {set:'cls_ber_4',setNm:'屠龍霸皇套裝',names:['屠龍滅世劍','霸皇龍盔','龍血神鎧','屠龍神手'],
      wSub:{hpPct:0.20,atkPct:0.12,lifesteal:0.07,bossDmg:0.25},aSub:[{atkPct:0.10,crit:0.08},{hpPct:0.14,dmgRed:0.08,thorns:0.18},{critDmg:0.32,atkSpd:0.08}],
      b2:['攻擊 +18%、吸血 +6%、首領增傷 +25%',{atkPct:0.18,lifesteal:0.06,bossDmg:0.25}],b4:['暴傷 +40%、全減傷 +10%、反傷 +25%',{critDmg:0.40,dmgRed:0.10,thorns:0.25}]},
   ]},
  {cid:'paladin',wtype:'blunt',slots:['weapon','helm','chest','legs'],
   looks:[{weapon:'paladin_hammer'},{hat:'paladin_helm'},{top:'paladin_armor',shield:'paladin_shield'},{bottom:'paladin_greaves'}],salMats:['ore','cloth'],
   tiers:[
     {set:'cls_pal_1',setNm:'見習聖衛套裝',names:['誓言短錘','白銀鐵盔','聖衛胸甲','衛士重腿'],
      wSub:{def:4,shieldBonus:0.02},aSub:[{dmgRed:0.02},{hpPct:0.04,thorns:0.08},{def:3}],
      b2:['防禦 +6、減傷 +4%',{def:6,dmgRed:0.04}],b4:['反傷 +12%、生命 +8%',{thorns:0.12,hpPct:0.08}]},
     {set:'cls_pal_2',setNm:'光輝騎士套裝',names:['聖光重錘','騎士羽盔','光輝板甲','聖盾腿甲'],
      wSub:{def:10,shieldBonus:0.04,cdr:0.05},aSub:[{dmgRed:0.04},{hpPct:0.07,thorns:0.12},{cdr:0.05}],
      b2:['防禦 +12、全減傷 +6%',{def:12,dmgRed:0.06}],b4:['反傷 +18%、冷卻縮減 +8%',{thorns:0.18,cdr:0.08}]},
     {set:'cls_pal_3',setNm:'聖殿守護套裝',names:['懲戒巨錘','聖殿王盔','不動聖鎧','誓約重腿'],
      wSub:{def:18,shieldBonus:0.07,cdr:0.08},aSub:[{dmgRed:0.06,hpPct:0.06},{hpPct:0.12,thorns:0.18},{cdr:0.08,def:8}],
      b2:['全減傷 +10%、防禦 +20',{dmgRed:0.10,def:20}],b4:['反傷 +25%、冷卻縮減 +12%、聖盾 +8%',{thorns:0.25,cdr:0.12,shieldBonus:0.08}]},
     {set:'cls_pal_4',setNm:'天界聖皇套裝',names:['天界神判錘','聖皇光盔','不滅神鎧','聖皇神腿'],
      wSub:{def:30,shieldBonus:0.12,cdr:0.12,bossDmg:0.18},aSub:[{dmgRed:0.09,hpPct:0.10},{hpPct:0.16,thorns:0.25,dmgRed:0.08},{cdr:0.10,def:16}],
      b2:['全減傷 +14%、防禦 +32、生命 +20%',{dmgRed:0.14,def:32,hpPct:0.20}],b4:['反傷 +35%、冷卻縮減 +16%、治療 +20%',{thorns:0.35,cdr:0.16,healPct:0.20}]},
   ]},
  {cid:'sorcerer',wtype:'staff',slots:['weapon','helm','chest','gloves'],
   looks:[{weapon:'sorc_staff'},{hat:'sorc_hat'},{top:'sorc_robe'},{}],salMats:['cloth','herb'],
   tiers:[
     {set:'cls_sor_1',setNm:'星徒秘法套裝',names:['星火學徒杖','學徒尖帽','星紋法袍','秘法手套'],
      wSub:{skillPct:0.06,cdr:0.04},aSub:[{xpPct:0.08},{skillPct:0.05},{crit:0.03}],
      b2:['技能傷害 +10%、冷卻縮減 +5%',{skillPct:0.10,cdr:0.05}],b4:['技能傷害 +12%、經驗 +12%',{skillPct:0.12,xpPct:0.12}]},
     {set:'cls_sor_2',setNm:'元素導師套裝',names:['元素晶杖','魔導星帽','奧能長袍','元素法手'],
      wSub:{skillPct:0.12,cdr:0.07},aSub:[{cdr:0.06},{skillPct:0.10,crit:0.04},{critDmg:0.14}],
      b2:['技能傷害 +16%、冷卻縮減 +8%',{skillPct:0.16,cdr:0.08}],b4:['暴擊 +8%、首領增傷 +16%',{crit:0.08,bossDmg:0.16}]},
     {set:'cls_sor_3',setNm:'大魔導師套裝',names:['星穹秘杖','大魔導冠','星辰法袍','奧術手套'],
      wSub:{skillPct:0.22,cdr:0.10,bossDmg:0.14},aSub:[{cdr:0.08,crit:0.05},{skillPct:0.16,atkPct:0.06},{critDmg:0.22}],
      b2:['技能傷害 +24%、冷卻縮減 +12%',{skillPct:0.24,cdr:0.12}],b4:['暴擊 +10%、暴傷 +30%、首領增傷 +20%',{crit:0.10,critDmg:0.30,bossDmg:0.20}]},
     {set:'cls_sor_4',setNm:'星界創世套裝',names:['星界真理杖','創世星冠','虛空神袍','星界神手'],
      wSub:{skillPct:0.36,cdr:0.14,bossDmg:0.24},aSub:[{cdr:0.12,crit:0.08},{skillPct:0.24,atkPct:0.10},{critDmg:0.35,skillPct:0.15}],
      b2:['技能傷害 +35%、冷卻縮減 +16%',{skillPct:0.35,cdr:0.16}],b4:['暴擊 +14%、暴傷 +42%、首領增傷 +30%',{crit:0.14,critDmg:0.42,bossDmg:0.30}]},
   ]},
  {cid:'archer',wtype:'bow',slots:['weapon','helm','chest','boots'],
   looks:[{weapon:'archer_bow'},{hat:'archer_hood'},{top:'archer_vest',back:'archer_quiver'},{shoes:'archer_boots'}],salMats:['wood','leather'],
   tiers:[
     {set:'cls_arc_1',setNm:'林野巡守套裝',names:['杉木獵弓','巡林兜帽','輕羽獵衣','巡野長靴'],
      wSub:{crit:0.04,atkSpd:0.04},aSub:[{crit:0.03},{atkSpd:0.03},{atkSpd:0.04,goldPct:0.06}],
      b2:['攻速 +6%、暴擊 +4%',{atkSpd:0.06,crit:0.04}],b4:['攻擊 +8%、經驗 +10%',{atkPct:0.08,xpPct:0.10}]},
     {set:'cls_arc_2',setNm:'鷹眼遊俠套裝',names:['鷹翼長弓','鷹眼獵帽','疾風獵鎧','追風長靴'],
      wSub:{crit:0.08,atkSpd:0.07,bossDmg:0.08},aSub:[{crit:0.05},{atkSpd:0.05,critDmg:0.10},{atkSpd:0.06}],
      b2:['攻速 +10%、暴擊 +7%',{atkSpd:0.10,crit:0.07}],b4:['暴傷 +20%、首領增傷 +15%',{critDmg:0.20,bossDmg:0.15}]},
     {set:'cls_arc_3',setNm:'逐風神射套裝',names:['蒼穹長弓','逐風戰盔','羽翼輕鎧','流風神靴'],
      wSub:{crit:0.14,atkSpd:0.10,bossDmg:0.16},aSub:[{crit:0.07,critDmg:0.15},{atkSpd:0.08,atkPct:0.06},{atkSpd:0.10,cdr:0.06}],
      b2:['攻速 +14%、暴擊 +10%',{atkSpd:0.14,crit:0.10}],b4:['暴傷 +30%、首領增傷 +24%',{critDmg:0.30,bossDmg:0.24}]},
     {set:'cls_arc_4',setNm:'星穹神狩套裝',names:['星隕神弓','神狩羽冠','天翼神鎧','逐星神靴'],
      wSub:{crit:0.22,atkSpd:0.14,critDmg:0.30,bossDmg:0.26},aSub:[{crit:0.10,critDmg:0.22},{atkSpd:0.12,atkPct:0.10},{atkSpd:0.14,cdr:0.10}],
      b2:['攻速 +18%、暴擊 +14%、首領增傷 +25%',{atkSpd:0.18,crit:0.14,bossDmg:0.25}],b4:['暴傷 +45%、攻擊 +18%、冷卻縮減 +12%',{critDmg:0.45,atkPct:0.18,cdr:0.12}]},
   ]},
  {cid:'assassin',wtype:'dagger',slots:['weapon','helm','chest','boots'],
   looks:[{weapon:'assn_dagger'},{hat:'assn_mask'},{top:'assn_garb',cape:'assn_scarf'},{shoes:'assn_boots'}],salMats:['ore','leather'],
   tiers:[
     {set:'cls_asn_1',setNm:'暗巷影行套裝',names:['黑鐵短刃','夜行面巾','暗影輕衣','無聲軟靴'],
      wSub:{crit:0.05,critDmg:0.10},aSub:[{crit:0.03},{lifesteal:0.02},{atkSpd:0.04}],
      b2:['暴擊 +5%、暴傷 +14%',{crit:0.05,critDmg:0.14}],b4:['吸血 +3%、攻速 +6%',{lifesteal:0.03,atkSpd:0.06}]},
     {set:'cls_asn_2',setNm:'夜刃密探套裝',names:['淬毒影刃','夜幕面罩','影紋皮甲','幻步戰靴'],
      wSub:{crit:0.10,critDmg:0.20,lifesteal:0.03},aSub:[{crit:0.05,cdr:0.04},{critDmg:0.15,lifesteal:0.02},{atkSpd:0.06}],
      b2:['暴擊 +8%、暴傷 +22%',{crit:0.08,critDmg:0.22}],b4:['吸血 +4%、首領增傷 +18%',{lifesteal:0.04,bossDmg:0.18}]},
     {set:'cls_asn_3',setNm:'幽冥鬼影套裝',names:['幽冥雙刃','鬼影面具','幽冥夜衣','無影長靴'],
      wSub:{crit:0.16,critDmg:0.32,lifesteal:0.04,bossDmg:0.18},aSub:[{crit:0.08,cdr:0.06},{critDmg:0.22,lifesteal:0.03},{atkSpd:0.10}],
      b2:['暴擊 +12%、暴傷 +32%',{crit:0.12,critDmg:0.32}],b4:['吸血 +5%、首領增傷 +26%、冷卻縮減 +10%',{lifesteal:0.05,bossDmg:0.26,cdr:0.10}]},
     {set:'cls_asn_4',setNm:'永夜影帝套裝',names:['永夜弒神刃','影帝鬼面','暗域神衣','瞬影神靴'],
      wSub:{crit:0.24,critDmg:0.50,lifesteal:0.06,bossDmg:0.28},aSub:[{crit:0.12,cdr:0.10},{critDmg:0.32,lifesteal:0.05},{atkSpd:0.14,atkPct:0.10}],
      b2:['暴擊 +16%、暴傷 +48%、首領增傷 +28%',{crit:0.16,critDmg:0.48,bossDmg:0.28}],b4:['吸血 +7%、攻擊 +20%、冷卻縮減 +14%',{lifesteal:0.07,atkPct:0.20,cdr:0.14}]},
   ]},
  {cid:'priest',wtype:'staff',slots:['weapon','helm','chest','belt'],
   looks:[{weapon:'priest_staff'},{hat:'priest_veil'},{top:'priest_robe'},{}],salMats:['cloth','herb'],
   tiers:[
     {set:'cls_pri_1',setNm:'晨光修道套裝',names:['晨露聖杖','修女頭紗','祈禱白袍','祝聖腰帶'],
      wSub:{healPct:0.08,cdr:0.04},aSub:[{healPct:0.05},{hpPct:0.04,dmgRed:0.02},{xpPct:0.08}],
      b2:['治療 +12%、冷卻縮減 +5%',{healPct:0.12,cdr:0.05}],b4:['生命 +10%、經驗 +12%',{hpPct:0.10,xpPct:0.12}]},
     {set:'cls_pri_2',setNm:'聖詠大祭套裝',names:['聖詠金杖','聖詠光冠','輝耀祭袍','恩典腰帶'],
      wSub:{healPct:0.16,cdr:0.07,skillPct:0.10},aSub:[{healPct:0.10,cdr:0.05},{hpPct:0.07,dmgRed:0.04},{healPct:0.08}],
      b2:['治療 +20%、冷卻縮減 +8%',{healPct:0.20,cdr:0.08}],b4:['全減傷 +6%、技能傷害 +16%',{dmgRed:0.06,skillPct:0.16}]},
     {set:'cls_pri_3',setNm:'神諭聖女套裝',names:['神諭權杖','神諭聖冠','聖潔神袍','救贖腰帶'],
      wSub:{healPct:0.26,cdr:0.10,skillPct:0.18},aSub:[{healPct:0.16,cdr:0.08},{hpPct:0.12,dmgRed:0.07},{healPct:0.14,shieldBonus:0.05}],
      b2:['治療 +30%、冷卻縮減 +12%',{healPct:0.30,cdr:0.12}],b4:['全減傷 +10%、技能傷害 +24%、生命 +14%',{dmgRed:0.10,skillPct:0.24,hpPct:0.14}]},
     {set:'cls_pri_4',setNm:'太初聖母套裝',names:['太初生命杖','太初神冠','聖母神袍','永恆聖帶'],
      wSub:{healPct:0.40,cdr:0.15,skillPct:0.30},aSub:[{healPct:0.22,cdr:0.12},{hpPct:0.16,dmgRed:0.10,shieldBonus:0.08},{healPct:0.20,cdr:0.10}],
      b2:['治療 +42%、冷卻縮減 +18%、生命 +20%',{healPct:0.42,cdr:0.18,hpPct:0.20}],b4:['全減傷 +14%、技能傷害 +35%、攻速 +12%',{dmgRed:0.14,skillPct:0.35,atkSpd:0.12}]},
   ]},
];
const CLASS_GEAR_SETS_MAP={};
for(const plan of CLASS_GEAR_PLANS){
  plan.tiers.forEach((tr,ti)=>{
    const tm=CLASS_GEAR_TIERS[ti];
    CLASS_GEAR_SETS_MAP[tr.set]={id:tr.set,name:tr.setNm,rarity:tm.rarity,classId:plan.cid,source:tm.src,
      bonuses:[{need:2,desc:tr.b2[0],stats:tr.b2[1]},{need:4,desc:tr.b4[0],stats:tr.b4[1]}]};
    plan.slots.forEach((slot,si)=>{
      const id=`${tr.set}_${slot}`;
      const isW=slot==='weapon';
      const price=Math.round(tm.price*(isW?1.15:si===2?1.2:0.9));
      const sell=Math.round(tm.sell*(isW?1.15:si===2?1.2:0.9));
      const s1=Math.max(2,Math.round(tm.sal*(isW?1.2:si===2?1.25:0.85)));
      const s2=Math.max(1,Math.round(tm.sal*0.65));
      const stats=isW
        ?{atk:tm.wAtk,hp:0,def:0,...tr.wSub}
        :{atk:Math.round(ti*4),hp:tm.aHp[si-1],def:tm.aDef[si-1],...(tr.aSub[si-1]||{})};
      EQUIPMENT[id]={id,name:tr.names[si],slot,...(isW?{wtype:plan.wtype}:{}),classId:plan.cid,tier:'unique',rarity:tm.rarity,setId:tr.set,
        price,sell,salvage:{[plan.salMats[0]]:s1,[plan.salMats[1]]:s2},stats,look:plan.looks[si]};
    });
  });
}

// ── 2026-12-25 暮影村原創高自由度散裝擴充（60 件無套裝綁定散件 → 總裝備 382 件）──
// A) 30 件原創「暮影奇物散件」（iconic:true，單件即具 Build 核心定位，含高風險高回報取捨，永不被自動賣出）
const MIST_ICONIC_ITEMS=[
  ['mist_crimson_crown','赤血狂面','helm','legendary',1250,550,{ore:20,cloth:14},{atk:20,hp:30,def:4,atkPct:0.18,critDmg:0.55,dmgRed:-0.10},{hat:'berserk_helm'},'極致爆發散件：暴傷 +55%、攻 +18%，代價是承受傷害 +10%'],
  ['mist_heart_plate','暮谷巨心鎧','chest','legendary',1550,680,{ore:26,leather:18},{atk:0,hp:280,def:18,hpPct:0.30,thorns:0.25},{top:'paladin_armor'},'血牛反傷核心：生命 +280、最大生命 +30%、反傷 +25%'],
  ['mist_pure_robe','素靈啟蒙袍','chest','rare',480,210,{cloth:16,herb:6},{atk:0,hp:10,def:0,skillPct:0.28,cdr:0.18,xpPct:0.25},{top:'priest_robe'},'轉世衝等神衣：零防禦換取技能 +28%、冷卻 -18%、經驗 +25%'],
  ['mist_huntlord_belt','獵首束帶','belt','mythic',2400,1050,{leather:30,ore:22},{atk:24,hp:60,def:10,atkPct:0.15,atkSpd:0.14,crit:0.10,goldPct:0.35,bossDmg:0.25},{},'終局刷圖核心：爆發、攻速、打寶與首領斬殺一次到位'],
  ['mist_aether_belt','魔血腰帶','belt','mythic',2400,1050,{cloth:28,ore:24},{atk:14,hp:90,def:16,dmgRed:0.14,atkSpd:0.12,cdr:0.14,hpPct:0.15,healPct:0.20},{},'終局生存核心：全減傷 +14%、冷卻 -14%、攻速與治療全面強化'],
  ['mist_gilded_boots','流金商旅靴','boots','rare',380,168,{leather:10,cloth:8},{atk:0,hp:16,def:4,goldPct:0.45,xpPct:0.15,atkSpd:0.05},{shoes:'archer_boots'},'經濟打寶核心：打怪金幣 +45%、經驗 +15%'],
  ['mist_ironfist_gloves','碎岩霸拳','gloves','heroic',820,360,{leather:16,ore:12},{atk:22,hp:24,def:5,atkPct:0.18,critDmg:0.45,bossDmg:0.20},{},'純物理重擊核心：暴傷 +45%、攻擊 +18%、首領增傷 +20%'],
  ['mist_veil_robe','霧影星紋袍','chest','legendary',1480,650,{cloth:26,herb:16},{atk:14,hp:96,def:12,skillPct:0.30,healPct:0.25,dmgRed:0.10,cdr:0.12},{top:'sorc_robe'},'法系治療夢幻散件：兼顧技能爆發、治療與全減傷'],
  ['mist_fortune_sash','豐收金穗腰帶','belt','heroic',680,300,{cloth:14,leather:10},{atk:6,hp:26,def:5,goldPct:0.35,xpPct:0.25,atkSpd:0.06},{},'雙效發育腰帶：金幣 +35%、經驗 +25%，養村必備'],
  ['mist_starbreaker_sword','破星巨劍','weapon','mythic',2500,1100,{ore:42,wood:24},{atk:70,hp:0,def:0,hpPct:0.18,bossDmg:0.35,critDmg:0.30},{weapon:'berserk_sword'},'物理單體天花板：超高基礎攻擊與首領增傷 +35%','sword'],
  ['mist_storm_maul','轟雷審判錘','weapon','mythic',2500,1100,{ore:42,wood:24},{atk:58,hp:0,def:28,skillPct:0.30,cdr:0.16,thorns:0.30},{weapon:'paladin_hammer'},'雷電法坦神錘：技能 +30%、冷卻 -16%、反傷 +30%','blunt'],
  ['mist_gale_bow','疾風金羽弓','weapon','legendary',1520,670,{wood:28,leather:16},{atk:45,hp:0,def:0,crit:0.18,atkSpd:0.16,goldPct:0.30,xpPct:0.20},{weapon:'archer_bow'},'遠程打寶神弓：高暴擊攻速並大幅提升金幣與經驗','bow'],
  ['mist_echo_staff','迴響秘法杖','weapon','legendary',1520,670,{wood:26,cloth:18},{atk:44,hp:0,def:0,skillPct:0.35,cdr:0.18,healPct:0.25},{weapon:'sorc_staff'},'技能連發權杖：冷卻 -18%、技能 +35%、治療 +25%','staff'],
  ['mist_nightfang_dagger','夜蝠吸血刃','weapon','legendary',1520,670,{ore:24,herb:20},{atk:48,hp:0,def:0,crit:0.18,critDmg:0.45,lifesteal:0.08,atkSpd:0.12},{weapon:'assn_dagger'},'極致續航刺客刃：暴傷 +45%、吸血 +8%','dagger'],
  ['mist_swift_helm','疾影戰盔','helm','heroic',740,325,{ore:14,cloth:12},{atk:8,hp:36,def:9,atkSpd:0.12,dmgRed:0.06,cdr:0.08,atkPct:0.08},{hat:'paladin_helm'},'高速清圖頭盔：攻速 +12%、冷卻 -8%、減傷 +6%'],
  ['mist_keen_gloves','鷹爪精準手','gloves','heroic',720,315,{leather:14,cloth:12},{atk:12,hp:22,def:5,crit:0.14,critDmg:0.32,atkSpd:0.06},{},'萬用暴擊手套：暴擊 +14%、暴傷 +32%'],
  ['mist_miststep_boots','霧步輕靴','boots','heroic',740,325,{leather:16,cloth:10},{atk:6,hp:32,def:8,dmgRed:0.10,atkSpd:0.10,cdr:0.08},{shoes:'assn_boots'},'高難度閃避減傷靴：全減傷 +10%、攻速 +10%、冷卻 -8%'],
  ['mist_sanguine_boots','緋血舞靴','boots','rare',420,185,{leather:12,herb:6},{atk:4,hp:24,def:5,lifesteal:0.06,atkSpd:0.08,hpPct:0.08},{shoes:'berserk_boots'},'中期續航吸血靴：吸血 +6%、攻速 +8%'],
  ['mist_wild_hood','荒野狼首帽','helm','rare',440,195,{leather:12,cloth:8},{atk:6,hp:30,def:6,crit:0.10,atkSpd:0.08,hpPct:0.12},{hat:'archer_hood'},'中期萬用戰術頭盔：血量、暴擊、攻速一次到位'],
  ['mist_vital_jerkin','巨獸心皮甲','chest','heroic',880,388,{leather:20,cloth:12},{atk:4,hp:115,def:10,hpPct:0.25,dmgRed:0.08,healPct:0.12},{top:'archer_vest'},'萬用高血量軟甲：最大生命 +25%、全減傷 +8%'],
  ['mist_nova_staff','星核聚能杖','weapon','mythic',2500,1100,{wood:36,ore:28},{atk:62,hp:0,def:0,skillPct:0.42,crit:0.18,critDmg:0.35,cdr:0.12},{weapon:'sorc_staff'},'終局法爆神杖：技能 +42%、暴擊 +18%、暴傷 +35%','staff'],
  ['mist_pierce_bow','穿雲破甲弓','weapon','heroic',860,380,{wood:20,ore:12},{atk:36,hp:0,def:0,atkPct:0.14,crit:0.12,critDmg:0.25,bossDmg:0.20},{weapon:'archer_bow'},'首領攻略獵弓：攻擊 +14%、暴傷 +25%、首領增傷 +20%','bow'],
  ['mist_dusk_gloves','暮影雙星手','gloves','legendary',1220,535,{cloth:20,leather:16},{atk:18,hp:34,def:8,crit:0.12,critDmg:0.35,lifesteal:0.05,cdr:0.10},{},'攻守續航全能手套：暴擊、吸血與冷卻縮減兼具'],
  ['mist_seer_crown','真視魔眼冠','helm','legendary',1260,555,{ore:20,cloth:16},{atk:16,hp:42,def:10,atkPct:0.16,skillPct:0.24,crit:0.10,bossDmg:0.20},{hat:'sorc_hat'},'魔武雙修核心冠：攻 +16%、技 +24%、首領增傷 +20%'],
  ['mist_bastion_legs','磐石重腿甲','legs','heroic',840,370,{ore:18,leather:12},{atk:4,hp:110,def:13,hpPct:0.15,dmgRed:0.10,thorns:0.20},{bottom:'paladin_greaves'},'前排抗壓重腿：高血量、全減傷 +10%、反傷 +20%'],
  ['mist_astral_boots','星軌神靴','boots','mythic',2250,990,{cloth:28,ore:22},{atk:16,hp:52,def:13,cdr:0.16,atkSpd:0.14,crit:0.10,skillPct:0.20},{shoes:'sorc_boots'},'終局冷卻神靴：冷卻 -16%、攻速 +14%、暴擊 +10%'],
  ['mist_fortress_plate','穹頂鐵壁鎧','chest','legendary',1520,670,{ore:32,leather:14},{atk:0,hp:135,def:34,dmgRed:0.16,thorns:0.28},{top:'paladin_armor'},'鋼鐵堡壘重鎧：超高防禦 +34、全減傷 +16%、反傷 +28%'],
  ['mist_spark_garb','雷紋裂心甲','chest','heroic',920,405,{cloth:18,ore:14},{atk:12,hp:82,def:10,skillPct:0.24,atkSpd:0.10,crit:0.08,bossDmg:0.18},{top:'assn_garb'},'清怪爆發輕鎧：技能 +24%、攻速 +10%、首領增傷 +18%'],
  ['mist_pact_belt','血誓束帶','belt','rare',400,176,{leather:10,cloth:8},{atk:4,hp:22,def:4,lifesteal:0.05,dmgRed:0.06,critDmg:0.15},{},'中階萬用吸血腰帶：吸血 +5%、全減傷 +6%'],
  ['mist_volt_legs','電光疾腿','legs','rare',430,190,{leather:12,cloth:8},{atk:4,hp:28,def:6,atkSpd:0.10,crit:0.08,goldPct:0.15},{bottom:'assn_legs'},'中階極速打寶腿：攻速 +10%、暴擊 +8%、金幣 +15%'],
];
for(const [id,name,slot,rarity,price,sell,salvage,stats,look,lore,wtype] of MIST_ICONIC_ITEMS){
  EQUIPMENT[id]={id,name,slot,...(wtype?{wtype}:{}),classId:null,tier:'unique',rarity,iconic:true,lore,price,sell,salvage,stats,look};
}

// B) 30 件全品階功能特化散裝基底（白／綠／藍／紫，每件皆針對單一實用定位，開局到後期各有用途！）
const MIST_BASE_STANDALONES=[
  // 白裝特化基底（8 件，PoE 白裝風格：純材質基底名，不帶魔法詞彙）
  ['base_leech_gloves','縫線粗皮手套','gloves','common',46,19,{leather:2},{atk:1,hp:3,def:1,lifesteal:0.02},{},'散裝基底：固有吸血 +2%'],
  ['base_xp_helm','灰布軟帽','helm','common',48,20,{cloth:2},{atk:0,hp:5,def:1,xpPct:0.10},{hat:'novice_sorc_hat'},'散裝基底：固有經驗 +10%'],
  ['base_gold_belt','寬版皮帶','belt','common',44,18,{leather:2},{atk:0,hp:4,def:1,goldPct:0.10},{},'散裝基底：固有金幣 +10%'],
  ['base_spd_boots','編織草鞋','boots','common',44,18,{cloth:2},{atk:0,hp:4,def:1,atkSpd:0.03},{shoes:'novice_archer_boots'},'散裝基底：固有攻速 +3%'],
  ['base_thorn_chest','粗木胸板','chest','common',62,25,{wood:3,leather:1},{atk:0,hp:14,def:2,thorns:0.08},{top:'novice_berserk_armor'},'散裝基底：固有反傷 +8%'],
  ['base_cdr_legs','素麻長褲','legs','common',48,20,{cloth:2},{atk:0,hp:7,def:1,cdr:0.03},{bottom:'novice_assn_legs'},'散裝基底：固有冷卻 -3%'],
  ['base_crit_dagger','磨尖骨刀','weapon','common',56,23,{ore:2,wood:1},{atk:6,hp:0,def:0,crit:0.03},{weapon:'novice_assn_dagger'},'散裝基底：固有暴擊 +3%','dagger'],
  ['base_boss_sword','鍛鐵闊劍','weapon','common',56,23,{ore:2,wood:1},{atk:6,hp:0,def:0,bossDmg:0.08},{weapon:'novice_berserk_sword'},'散裝基底：固有首領傷 +8%','sword'],
  // 綠裝特化基底（8 件，青銅／鍛鐵／初階職裝語氣）
  ['base_cdr_helm','灰紋布帽','helm','uncommon',125,54,{cloth:4,herb:2},{atk:1,hp:10,def:3,cdr:0.06},{hat:'sorc_hat'},'散裝基底：固有冷卻 -6%'],
  ['base_dr_chest','環扣鎖甲','chest','uncommon',185,80,{ore:6,leather:3},{atk:0,hp:32,def:6,dmgRed:0.05},{top:'paladin_armor'},'散裝基底：固有全減傷 +5%'],
  ['base_thorn_legs','鉚釘鐵護腿','legs','uncommon',140,60,{ore:5,leather:2},{atk:0,hp:18,def:4,thorns:0.14},{bottom:'paladin_greaves'},'散裝基底：固有反傷 +14%'],
  ['base_xp_belt','書記皮帶','belt','uncommon',118,52,{cloth:4,herb:2},{atk:0,hp:8,def:2,xpPct:0.15},{},'散裝基底：固有經驗 +15%'],
  ['base_heal_gloves','草藥師手套','gloves','uncommon',118,52,{cloth:4,herb:2},{atk:1,hp:8,def:2,healPct:0.10},{},'散裝基底：固有治療 +10%'],
  ['base_boss_bow','硬木獵弓','weapon','uncommon',145,62,{wood:5,leather:3},{atk:12,hp:0,def:0,bossDmg:0.14,crit:0.03},{weapon:'archer_bow'},'散裝基底：固有首領傷 +14%','bow'],
  ['base_skill_staff','石英法杖','weapon','uncommon',145,62,{wood:4,ore:4},{atk:12,hp:0,def:0,skillPct:0.10,cdr:0.04},{weapon:'sorc_staff'},'散裝基底：固有技能 +10%、冷卻 -4%','staff'],
  ['base_tank_hammer','厚頭鐵錘','weapon','uncommon',145,62,{ore:6,wood:2},{atk:10,hp:0,def:5,dmgRed:0.05},{weapon:'paladin_hammer'},'散裝基底：固有全減傷 +5%','blunt'],
  // 藍裝特化基底（8 件，精鋼／荒野／中階冒險語氣）
  ['base_vamp_belt','赤骨扣帶','belt','rare',240,106,{leather:7,ore:4},{atk:4,hp:16,def:4,lifesteal:0.04,hpPct:0.04},{},'散裝基底：固有吸血 +4%'],
  ['base_cd_gloves','銀絲法手套','gloves','rare',245,108,{cloth:7,herb:4},{atk:4,hp:14,def:3,cdr:0.08,skillPct:0.06},{},'散裝基底：固有冷卻 -8%'],
  ['base_boss_helm','精準獵手盔','helm','rare',270,118,{ore:7,leather:5},{atk:5,hp:20,def:5,bossDmg:0.18,crit:0.04},{hat:'archer_hood'},'散裝基底：固有首領傷 +18%'],
  ['base_xp_boots','遠行皮靴','boots','rare',235,104,{leather:6,cloth:5},{atk:2,hp:16,def:4,xpPct:0.20,atkSpd:0.04},{shoes:'sorc_boots'},'散裝基底：固有經驗 +20%'],
  ['base_dr_legs','精鋼重護腿','legs','rare',285,125,{ore:9,cloth:4},{atk:2,hp:32,def:7,dmgRed:0.07},{bottom:'craft_greaves'},'散裝基底：固有全減傷 +7%'],
  ['base_crit_chest','黑羽輕皮鎧','chest','rare',360,158,{leather:10,cloth:6},{atk:6,hp:48,def:6,crit:0.06,critDmg:0.14},{top:'assn_garb'},'散裝基底：固有暴擊 +6%、暴傷 +14%'],
  ['base_gold_sword','鍍金傭兵劍','weapon','rare',290,128,{ore:8,wood:5},{atk:18,hp:0,def:0,goldPct:0.22,atkSpd:0.04},{weapon:'craft_sword'},'散裝基底：固有金幣 +22%','sword'],
  ['base_heal_staff','清泉牧者杖','weapon','rare',290,128,{wood:7,herb:6},{atk:17,hp:0,def:0,healPct:0.18,cdr:0.06},{weapon:'priest_staff'},'散裝基底：固有治療 +18%、冷卻 -6%','staff'],
  // 紫裝高階特化散件（6 件）
  ['base_epic_cdr_helm','虛空計時冠','helm','heroic',680,300,{cloth:14,ore:10},{atk:8,hp:30,def:7,cdr:0.12,skillPct:0.10},{hat:'sorc_hat'},'高階散裝：極致冷卻 -12%、技能 +10%'],
  ['base_epic_boss_belt','屠王戰利腰帶','belt','heroic',640,280,{leather:14,ore:10},{atk:10,hp:28,def:6,bossDmg:0.26,critDmg:0.16},{},'高階散裝：首領斬殺專用，首領增傷 +26%'],
  ['base_epic_dr_boots','不屈鋼鐵戰靴','boots','heroic',620,272,{ore:14,leather:10},{atk:4,hp:34,def:9,dmgRed:0.10,hpPct:0.08},{shoes:'paladin_boots'},'高階散裝：坦克散件，全減傷 +10%、生命 +8%'],
  ['base_epic_xp_legs','大賢者冥想褲','legs','heroic',660,290,{cloth:16,herb:10},{atk:6,hp:40,def:7,xpPct:0.28,goldPct:0.18},{bottom:'archer_legs'},'高階散裝：終極練等腿甲，經驗 +28%、金幣 +18%'],
  ['base_epic_thorn_gloves','煉獄棘刺護手','gloves','heroic',630,278,{ore:14,leather:10},{atk:10,hp:26,def:7,thorns:0.28,lifesteal:0.03},{},'高階散裝：反傷流核心護手，反傷 +28%、吸血 +3%'],
  ['base_epic_spd_chest','風暴獵手胸甲','chest','heroic',910,400,{leather:18,cloth:14},{atk:12,hp:82,def:9,atkSpd:0.14,crit:0.08},{top:'archer_vest'},'高階散裝：極速攻速胸甲，攻速 +14%、暴擊 +8%'],
];
for(const [id,name,slot,rarity,price,sell,salvage,stats,look,lore,wtype] of MIST_BASE_STANDALONES){
  EQUIPMENT[id]={id,name,slot,...(wtype?{wtype}:{}),classId:null,tier:'unique',rarity,lore,price,sell,salvage,stats,look};
}

// ── 2026-12-25 進階秘傳鍛造系列（5 階完整鍛造線：青銅綠 → 符文鋼藍 → 秘銀 → 龍鱗紫 → 星辰神鑄金，共 55 件）──
// 2026-12-27 平衡：實際材料改由 advancedCraftCost(itemId) 依「武器類型／防具部位權重」計算並同步分解返還材料，分散鐵礦與星晶壓力；costBase 僅保留向後相容參考。
export const ADVANCED_CRAFT_SERIES=Object.freeze([
  {id:'bronze',name:'青銅精鍛（綠）',rarity:'uncommon',forgeLv:1,bestFloor:0,desc:'鐵匠鋪 Lv.1 即可鍛造；新手第一套帶副屬性的精良裝備',
    items:['bronze_sword','bronze_hammer','bronze_bow','bronze_staff','bronze_dagger','bronze_helm','bronze_chest','bronze_belt','bronze_legs','bronze_boots','bronze_gloves'],
    budget:{mats:18,gold:110,gems:0},
    costBase:{weapon:{ore:11,wood:7,gold:110},armor:{ore:8,cloth:6,leather:6,gold:95}}},
  {id:'runesteel',name:'符文鋼鍛（藍）',rarity:'rare',forgeLv:2,bestFloor:5,desc:'鐵匠鋪 Lv.2 且地下城通過 F5 解鎖；高性價比藍裝主力',
    items:['rune_sword','rune_hammer','rune_bow','rune_staff','rune_dagger','rune_helm','rune_chest','rune_belt','rune_legs','rune_boots','rune_gloves'],
    budget:{mats:30,gold:210,gems:0},
    costBase:{weapon:{ore:18,wood:12,gold:210},armor:{ore:14,cloth:10,leather:10,gold:185}}},
  {id:'mithril',name:'秘銀鍛造（藍紫）',rarity:'superior',forgeLv:3,bestFloor:10,desc:'鐵匠鋪 Lv.3 且地下城通過 F10 解鎖；自帶副屬性與品質骰',
    items:['mithril_sword','mithril_hammer','mithril_bow','mithril_staff','mithril_dagger','mithril_helm','mithril_chest','mithril_belt','mithril_legs','mithril_boots','mithril_gloves'],
    budget:{mats:42,gold:330,gems:0},
    costBase:{weapon:{ore:25,wood:17,gold:330},armor:{ore:20,cloth:14,leather:12,gold:280}}},
  {id:'dragonscale',name:'龍鱗鍛造（紫）',rarity:'heroic',forgeLv:4,bestFloor:25,desc:'鐵匠鋪 Lv.4 且地下城通過 F25 解鎖；高機率鍛出史詩／雙詞綴',
    items:['dragon_sword','dragon_hammer','dragon_bow','dragon_staff','dragon_dagger','dragon_helm','dragon_chest','dragon_belt','dragon_legs','dragon_boots','dragon_gloves'],
    budget:{mats:64,gold:640,gems:3},
    costBase:{weapon:{ore:38,wood:26,gems:3,gold:640},armor:{ore:32,leather:24,herb:16,gems:3,gold:560}}},
  {id:'celestial',name:'星辰神鑄（金）',rarity:'legendary',forgeLv:5,bestFloor:45,desc:'鐵匠鋪 Lv.5 且地下城通過 F45 解鎖；終局畢業鍛造，高機率傳說／神話品質',
    items:['celestial_sword','celestial_hammer','celestial_bow','celestial_staff','celestial_dagger','celestial_helm','celestial_chest','celestial_belt','celestial_legs','celestial_boots','celestial_gloves'],
    budget:{mats:88,gold:1180,gems:8},
    costBase:{weapon:{ore:53,wood:35,gems:8,gold:1180},armor:{ore:45,cloth:28,leather:24,gems:8,gold:1100}}},
]);
const ADVANCED_CRAFT_SERIES_MAP=Object.freeze(Object.fromEntries(ADVANCED_CRAFT_SERIES.map(s=>[s.id,s])));
const ADVANCED_CRAFT_SLOT_WEIGHTS=Object.freeze({
  weapon:{mats:1.00,gold:1.00,gems:1.00},
  chest:{mats:1.15,gold:1.15,gems:1.00},
  legs:{mats:0.90,gold:0.90,gems:0.70},
  helm:{mats:0.80,gold:0.80,gems:0.70},
  boots:{mats:0.65,gold:0.65,gems:0.45},
  belt:{mats:0.65,gold:0.65,gems:0.45},
  gloves:{mats:0.65,gold:0.65,gems:0.45},
});
const ADVANCED_CRAFT_PROFILES=Object.freeze({
  sword:{ore:0.60,wood:0.40},
  blunt:{ore:0.65,wood:0.35},
  bow:{wood:0.60,leather:0.40},
  staff:{wood:0.50,herb:0.30,cloth:0.20},
  dagger:{ore:0.50,leather:0.35,herb:0.15},
  chest:{ore:0.50,leather:0.30,cloth:0.20},
  legs:{ore:0.45,cloth:0.35,leather:0.20},
  helm:{ore:0.45,cloth:0.35,herb:0.20},
  boots:{leather:0.60,cloth:0.25,ore:0.15},
  belt:{leather:0.55,cloth:0.25,herb:0.20},
  gloves:{cloth:0.45,leather:0.40,herb:0.15},
});
const ADVANCED_CRAFT_COST_CACHE=new Map();
/** 進階秘傳鍛造的單件實際材料成本（依系列預算 × 部位權重 × 武器類型／部位配比；不含 0 值欄位）。 */
export function advancedCraftCost(itemId){
  if(ADVANCED_CRAFT_COST_CACHE.has(itemId))return ADVANCED_CRAFT_COST_CACHE.get(itemId);
  const it=itemId&&EQUIPMENT[itemId];
  const ser=it&&it.craftSeries&&ADVANCED_CRAFT_SERIES_MAP[it.craftSeries];
  if(!ser||!ser.budget)return null;
  const w=ADVANCED_CRAFT_SLOT_WEIGHTS[it.slot]||ADVANCED_CRAFT_SLOT_WEIGHTS.weapon;
  const prof=ADVANCED_CRAFT_PROFILES[it.slot==='weapon'?it.wtype:it.slot]||ADVANCED_CRAFT_PROFILES.sword;
  const cost={};
  const matTotal=ser.budget.mats*w.mats;
  for(const [k,share] of Object.entries(prof)){
    const q=Math.max(1,Math.round(matTotal*share));
    cost[k]=q;
  }
  if(ser.budget.gems>0) cost.gems=Math.max(1,Math.round(ser.budget.gems*w.gems));
  cost.gold=Math.max(1,Math.round(ser.budget.gold*w.gold));
  const frozen=Object.freeze(cost);
  ADVANCED_CRAFT_COST_CACHE.set(itemId,frozen);
  return frozen;
}
// 讓 55 件進階鍛造裝的分解返還與實際製作材料種類對齊（約返還 45% 材料，不含金幣與星晶，杜絕憑空產礦或套利）
for(const ser of ADVANCED_CRAFT_SERIES){
  for(const iid of ser.items){
    const it=EQUIPMENT[iid],cost=advancedCraftCost(iid);
    if(!it||!cost)continue;
    const sal={};
    for(const [k,v] of Object.entries(cost)) if(MATERIALS[k]) sal[k]=Math.max(1,Math.round(v*0.45));
    it.salvage=sal;
  }
}

// ── 2026-12-27 裝備工藝品質（與稀有度脫鉤，對齊 PoE 品質概念：精工／卓越／大師／秘鑄／神鑄，不跟「史詩／傳說」稀有度打架）──
export const GEAR_QUALITIES=Object.freeze({
  normal:{id:'normal',name:'普通',mult:1.00,color:'#d3cab2'},
  fine:{id:'fine',name:'精工',mult:1.08,color:'#8fd694'},
  rare:{id:'rare',name:'卓越',mult:1.18,color:'#6caeee'},
  epic:{id:'epic',name:'大師',mult:1.30,color:'#c184e1'},
  legendary:{id:'legendary',name:'秘鑄',mult:1.45,color:'#efb955'},
  mythic:{id:'mythic',name:'神鑄',mult:1.65,color:'#ff6b6b'},
});
export const GEAR_QUALITY_KEYS=Object.freeze(Object.keys(GEAR_QUALITIES));
export const GEAR_STAR_MAX=5;
export const GEAR_STAR_STEP=0.10;   // 每星基礎攻血防 +10%，5★ = +50%

// ── 2026-12-25 12 種戰術後綴（與 10 種前綴組合出 120 種雙詞綴）──
export const GEAR_SUFFIXES=Object.freeze({
  titan:{id:'titan',name:'泰坦之',desc:'最大生命 +12%、防禦 +4',stats:{hpPct:0.12,def:4}},
  phoenix:{id:'phoenix',name:'鳳凰之',desc:'治療 +15%、生命 +8%',stats:{healPct:0.15,hpPct:0.08}},
  assassin:{id:'assassin',name:'刺客之',desc:'暴擊 +6%、暴傷 +16%',stats:{crit:0.06,critDmg:0.16}},
  archmage:{id:'archmage',name:'大魔導之',desc:'技能傷害 +14%',stats:{skillPct:0.14}},
  guardian:{id:'guardian',name:'守護之',desc:'防禦 +8、聖盾減傷 +4%',stats:{def:8,shieldBonus:0.04}},
  greed:{id:'greed',name:'貪婪之',desc:'打怪金幣 +22%',stats:{goldPct:0.22}},
  tempest:{id:'tempest',name:'風暴之',desc:'攻速 +8%、暴擊 +3%',stats:{atkSpd:0.08,crit:0.03}},
  vampire:{id:'vampire',name:'血族之',desc:'普攻吸血 +4%、攻擊 +5%',stats:{lifesteal:0.04,atkPct:0.05}},
  colossus:{id:'colossus',name:'巨像之',desc:'攻擊 +8%、生命 +8%',stats:{atkPct:0.08,hpPct:0.08}},
  eclipse:{id:'eclipse',name:'日蝕之',desc:'攻擊 +10%、暴傷 +15%',stats:{atkPct:0.10,critDmg:0.15}},
  starlight:{id:'starlight',name:'星光之',desc:'技能 +10%、治療 +10%、攻速 +4%',stats:{skillPct:0.10,healPct:0.10,atkSpd:0.04}},
  immortal:{id:'immortal',name:'不朽之',desc:'生命 +14%、吸血 +3%、防禦 +4',stats:{hpPct:0.14,lifesteal:0.03,def:4}},
  chronos:{id:'chronos',name:'時空之',desc:'冷卻縮減 +10%、攻速 +5%',stats:{cdr:0.10,atkSpd:0.05}},
  bastion:{id:'bastion',name:'堡壘之',desc:'全傷害減免 +8%、防禦 +6',stats:{dmgRed:0.08,def:6}},
  bramble:{id:'bramble',name:'棘甲之',desc:'荊棘反傷 +20%、生命 +8%',stats:{thorns:0.20,hpPct:0.08}},
  kingslayer:{id:'kingslayer',name:'弒王之',desc:'首領增傷 +25%、暴傷 +15%',stats:{bossDmg:0.25,critDmg:0.15}},
  sage:{id:'sage',name:'賢者之',desc:'獲得經驗 +22%、技能 +8%',stats:{xpPct:0.22,skillPct:0.08}},
  overlord:{id:'overlord',name:'霸主之',desc:'攻擊 +10%、首領增傷 +15%、吸血 +3%',stats:{atkPct:0.10,bossDmg:0.15,lifesteal:0.03}},
});
export const GEAR_SUFFIX_KEYS=Object.freeze(Object.keys(GEAR_SUFFIXES));

// ── 2026-12-25 套裝加成定義（2 件／4 件同時穿戴即生效）──
export const GEAR_SETS=Object.freeze({
  verdant:{id:'verdant',name:'翠葉遊俠套裝',rarity:'rare',source:'向陽草原／白樺花原／地下城 F1–15',
    bonuses:[{need:2,desc:'攻速 +6%',stats:{atkSpd:0.06}},{need:4,desc:'生命 +10%、暴擊 +5%',stats:{hpPct:0.10,crit:0.05}}]},
  treant:{id:'treant',name:'森王古木套裝',rarity:'superior',source:'森林領主／橡木密林／地下城 F10–25',
    bonuses:[{need:2,desc:'防禦 +8、生命 +8%',stats:{def:8,hpPct:0.08}},{need:4,desc:'聖盾減傷 +5%、治療 +12%',stats:{shieldBonus:0.05,healPct:0.12}}]},
  frost:{id:'frost',name:'寒霜雪原套裝',rarity:'superior',source:'霜杉林地／白霜雪原／地下城 F20–40',
    bonuses:[{need:2,desc:'技能傷害 +12%',stats:{skillPct:0.12}},{need:4,desc:'暴擊 +8%、技能傷害 +18%',stats:{crit:0.08,skillPct:0.18}}]},
  sunfire:{id:'sunfire',name:'赤沙烈陽套裝',rarity:'heroic',source:'灼熱沙丘／地下城 F30–55',
    bonuses:[{need:2,desc:'暴擊傷害 +18%',stats:{critDmg:0.18}},{need:4,desc:'吸血 +4%、暴擊 +10%',stats:{lifesteal:0.04,crit:0.10}}]},
  starforged:{id:'starforged',name:'星輝鐵脊套裝',rarity:'legendary',source:'鐵脊山麓／高難度首領／地下城 F45+',
    bonuses:[{need:2,desc:'防禦 +15、生命 +15%',stats:{def:15,hpPct:0.15}},{need:4,desc:'攻速 +10%、技能 +22%、治療 +20%',stats:{atkSpd:0.10,skillPct:0.22,healPct:0.20}}]},
  abyssal:{id:'abyssal',name:'深淵暗影套裝',rarity:'legendary',source:'地下城 F50+／深淵傳說箱',
    bonuses:[{need:2,desc:'暴擊 +10%、暴傷 +25%',stats:{crit:0.10,critDmg:0.25}},{need:4,desc:'攻擊 +15%、攻速 +12%、吸血 +5%',stats:{atkPct:0.15,atkSpd:0.12,lifesteal:0.05}}]},
  wolfpack:{id:'wolfpack',name:'狼嚎狩獵套裝',rarity:'rare',source:'霜杉林地／向陽草原／地下城 F5–20',
    bonuses:[{need:2,desc:'暴擊 +5%、攻速 +5%',stats:{crit:0.05,atkSpd:0.05}},{need:4,desc:'攻擊 +10%、暴傷 +18%',stats:{atkPct:0.10,critDmg:0.18}}]},
  pharaoh:{id:'pharaoh',name:'古墓秘法套裝',rarity:'superior',source:'赤金沙地／地下城 F15–35',
    bonuses:[{need:2,desc:'技能 +12%、治療 +12%',stats:{skillPct:0.12,healPct:0.12}},{need:4,desc:'技能 +20%、暴擊 +8%',stats:{skillPct:0.20,crit:0.08}}]},
  titan:{id:'titan',name:'岩甲泰坦套裝',rarity:'heroic',source:'鐵脊山麓／地下城 F25–45',
    bonuses:[{need:2,desc:'防禦 +14、生命 +12%',stats:{def:14,hpPct:0.12}},{need:4,desc:'聖盾減傷 +8%、防禦 +18',stats:{shieldBonus:0.08,def:18}}]},
  bloodmoon:{id:'bloodmoon',name:'血月狂襲套裝',rarity:'heroic',source:'高難度野外／首領／地下城 F35–60',
    bonuses:[{need:2,desc:'吸血 +4%、攻擊 +8%',stats:{lifesteal:0.04,atkPct:0.08}},{need:4,desc:'吸血 +5%、暴傷 +28%、攻速 +8%',stats:{lifesteal:0.05,critDmg:0.28,atkSpd:0.08}}]},
  sacred:{id:'sacred',name:'聖殿審判套裝',rarity:'legendary',source:'地下城 F55+／深淵傳說箱',
    bonuses:[{need:2,desc:'生命 +15%、治療 +18%',stats:{hpPct:0.15,healPct:0.18}},{need:4,desc:'聖盾減傷 +8%、技能 +24%、防禦 +16',stats:{shieldBonus:0.08,skillPct:0.24,def:16}}]},
  chaos:{id:'chaos',name:'混沌神域套裝',rarity:'mythic',source:'地下城 F70+／神話星域箱',
    bonuses:[{need:2,desc:'攻擊 +12%、暴擊 +10%、暴傷 +25%',stats:{atkPct:0.12,crit:0.10,critDmg:0.25}},{need:4,desc:'攻擊 +18%、攻速 +14%、吸血 +6%、技能 +25%',stats:{atkPct:0.18,atkSpd:0.14,lifesteal:0.06,skillPct:0.25}}]},
  novice_set:{id:'novice_set',name:'見習冒險者套裝',rarity:'uncommon',source:'野外一般魔物／旅人補給箱',
    bonuses:[{need:2,desc:'金幣 +10%、生命 +5%',stats:{goldPct:0.10,hpPct:0.05}},{need:4,desc:'攻速 +5%、暴擊 +4%',stats:{atkSpd:0.05,crit:0.04}}]},
  oakguard:{id:'oakguard',name:'橡木守衛套裝',rarity:'uncommon',source:'橡木密林／野外一般魔物',
    bonuses:[{need:2,desc:'防禦 +4、生命 +6%',stats:{def:4,hpPct:0.06}},{need:4,desc:'聖盾減傷 +4%、防禦 +6',stats:{shieldBonus:0.04,def:6}}]},
  stormrunner:{id:'stormrunner',name:'暴風遊俠套裝',rarity:'rare',source:'白樺花原／地下城 F10–25',
    bonuses:[{need:2,desc:'攻速 +7%',stats:{atkSpd:0.07}},{need:4,desc:'暴擊 +6%、攻速 +6%',stats:{crit:0.06,atkSpd:0.06}}]},
  darkmoon:{id:'darkmoon',name:'暗月魔導套裝',rarity:'heroic',source:'赤金沙地／地下城 F25–50',
    bonuses:[{need:2,desc:'技能 +16%',stats:{skillPct:0.16}},{need:4,desc:'暴擊 +8%、技能 +22%、治療 +15%',stats:{crit:0.08,skillPct:0.22,healPct:0.15}}]},
  dragonlord:{id:'dragonlord',name:'龍帝霸權套裝',rarity:'legendary',source:'高難度首領／深淵傳說箱',
    bonuses:[{need:2,desc:'攻擊 +12%、防禦 +14',stats:{atkPct:0.12,def:14}},{need:4,desc:'暴傷 +30%、生命 +18%、吸血 +4%',stats:{critDmg:0.30,hpPct:0.18,lifesteal:0.04}}]},
  eternity:{id:'eternity',name:'永恆創世套裝',rarity:'mythic',source:'地下城 F75+／神話星域箱',
    bonuses:[{need:2,desc:'生命 +20%、防禦 +20、減傷 +10%',stats:{hpPct:0.20,def:20,shieldBonus:0.10}},{need:4,desc:'技能 +30%、治療 +30%、攻速 +15%',stats:{skillPct:0.30,healPct:0.30,atkSpd:0.15}}]},
  ...CLASS_GEAR_SETS_MAP,
});

// ── 2026-12-25 裝備前綴（18 種，與 18 種後綴組合出 324 種雙詞綴！）──
export const GEAR_AFFIXES=Object.freeze({
  fierce:{id:'fierce',name:'狂怒',desc:'攻擊 +10%',stats:{atkPct:0.10}},
  vital:{id:'vital',name:'堅韌',desc:'生命 +10%',stats:{hpPct:0.10}},
  ironclad:{id:'ironclad',name:'鐵壁',desc:'防禦 +5',stats:{def:5}},
  keen:{id:'keen',name:'銳利',desc:'暴擊 +5%',stats:{crit:0.05}},
  brutal:{id:'brutal',name:'致命',desc:'暴擊傷害 +18%',stats:{critDmg:0.18}},
  swift:{id:'swift',name:'迅捷',desc:'攻速 +6%',stats:{atkSpd:0.06}},
  arcane:{id:'arcane',name:'奧能',desc:'技能傷害 +10%',stats:{skillPct:0.10}},
  blessed:{id:'blessed',name:'聖佑',desc:'治療效果 +12%',stats:{healPct:0.12}},
  vampiric:{id:'vampiric',name:'嗜血',desc:'普攻吸血 +3%',stats:{lifesteal:0.03}},
  fortune:{id:'fortune',name:'幸運',desc:'打怪金幣 +15%',stats:{goldPct:0.15}},
  haste_cd:{id:'haste_cd',name:'時光',desc:'冷卻縮減 +8%',stats:{cdr:0.08}},
  aegis:{id:'aegis',name:'神盾',desc:'全傷害減免 +6%',stats:{dmgRed:0.06}},
  spiked:{id:'spiked',name:'荊棘',desc:'荊棘反傷 +15%',stats:{thorns:0.15}},
  slayer:{id:'slayer',name:'屠龍',desc:'對首領增傷 +18%',stats:{bossDmg:0.18}},
  scholar:{id:'scholar',name:'博學',desc:'獲得經驗 +18%',stats:{xpPct:0.18}},
  warlord:{id:'warlord',name:'戰神',desc:'攻擊 +8%、暴擊 +4%',stats:{atkPct:0.08,crit:0.04}},
  juggernaut:{id:'juggernaut',name:'重裝',desc:'生命 +8%、防禦 +6',stats:{hpPct:0.08,def:6}},
  radiant:{id:'radiant',name:'輝耀',desc:'技能 +8%、治療 +8%',stats:{skillPct:0.08,healPct:0.08}},
});
export const GEAR_AFFIX_KEYS=Object.freeze(Object.keys(GEAR_AFFIXES));

// 生態區對應主題裝備掉落池
export const GEAR_UNIQUE_BY_BIOME=Object.freeze({
  meadow:['verdant_helm','verdant_chest','verdant_boots','verdant_gloves','wolf_helm','wolf_boots'],
  birch:['verdant_helm','verdant_chest','verdant_boots','verdant_gloves','wind_recurve'],
  forest:['treant_helm','treant_chest','treant_belt','treant_legs','oak_maul','wild_claymore'],
  pine:['frost_helm','frost_chest','frost_legs','frost_boots','wolf_chest','wolf_belt'],
  snow:['frost_helm','frost_chest','frost_legs','frost_boots','frost_scepter'],
  desert:['sunfire_helm','sunfire_chest','sunfire_belt','sunfire_gloves','pharaoh_helm','pharaoh_chest','pharaoh_belt','pharaoh_gloves','venom_fang'],
  mountain:['star_helm','star_chest','star_legs','star_boots','titan_helm','titan_chest','titan_legs','titan_boots'],
});
export const GEAR_HEROIC_WEAPONS=Object.freeze(['wild_claymore','oak_maul','wind_recurve','frost_scepter','venom_fang']);
export const GEAR_RELIC_WEAPONS=Object.freeze(['relic_greatsword','relic_warhammer','relic_longbow','relic_staff','relic_dagger']);
export const GEAR_MYTHIC_WEAPONS=Object.freeze(['mythic_excalibur','mythic_mjolnir','mythic_artemis','mythic_astrum','mythic_eclipse']);
export const GEAR_BY_RARITY=Object.freeze({
  common:Object.freeze(Object.values(EQUIPMENT).filter(it=>it.tier==='unique'&&it.rarity==='common').map(it=>it.id)),
  uncommon:Object.freeze(Object.values(EQUIPMENT).filter(it=>it.tier==='unique'&&it.rarity==='uncommon').map(it=>it.id)),
  rare:Object.freeze(Object.values(EQUIPMENT).filter(it=>it.tier==='unique'&&(it.rarity==='rare'||it.rarity==='superior')).map(it=>it.id)),
  heroic:Object.freeze(Object.values(EQUIPMENT).filter(it=>it.tier==='unique'&&it.rarity==='heroic').map(it=>it.id)),
  legendary:Object.freeze(Object.values(EQUIPMENT).filter(it=>it.tier==='unique'&&it.rarity==='legendary').map(it=>it.id)),
  mythic:Object.freeze(Object.values(EQUIPMENT).filter(it=>it.tier==='unique'&&it.rarity==='mythic').map(it=>it.id)),
});
export const GEAR_CHEST_POOLS=Object.freeze({
  traveler:[
    ...Object.values(EQUIPMENT).filter(it=>it.tier==='unique'&&(it.rarity==='common'||it.rarity==='uncommon'||it.rarity==='rare')).map(it=>it.id),
  ],
  relic:[
    ...Object.values(EQUIPMENT).filter(it=>it.tier==='unique'&&(it.rarity==='rare'||it.rarity==='superior'||it.rarity==='heroic')).map(it=>it.id),
  ],
  abyss:[
    ...Object.values(EQUIPMENT).filter(it=>it.tier==='unique'&&(it.rarity==='heroic'||it.rarity==='legendary')).map(it=>it.id),
  ],
  mythic:[
    ...Object.values(EQUIPMENT).filter(it=>it.tier==='unique'&&(it.rarity==='legendary'||it.rarity==='mythic')).map(it=>it.id),
  ],
});

// ── 2026-12-25 消耗品與戰術道具（12 種：5 種全村增益藥劑／卷軸、5 種即時戰術成長道具、2 種開箱寶箱）──
export const CONSUMABLES=Object.freeze({
  atk_elixir:{id:'atk_elixir',name:'狂戰秘藥',kind:'buff',buffKey:'atk',val:0.20,duration:300,rarity:'rare',icon:'atk',
    desc:'全體獵人攻擊 +20%，持續 5 分鐘',craft:{herb:12,leather:6,gold:120}},
  def_tonic:{id:'def_tonic',name:'鐵壁合劑',kind:'buff',buffKey:'def',val:0.25,hpPct:0.15,duration:300,rarity:'rare',icon:'def',
    desc:'全體獵人防禦 +25%、最大生命 +15%，持續 5 分鐘',craft:{ore:10,herb:10,gold:120}},
  swift_brew:{id:'swift_brew',name:'疾風藥劑',kind:'buff',buffKey:'swift',val:0.15,crit:0.08,duration:300,rarity:'rare',icon:'compass',
    desc:'全體獵人攻速 +15%、暴擊 +8%，持續 5 分鐘',craft:{flour:12,herb:10,gold:120}},
  gold_charm:{id:'gold_charm',name:'聚財護符',kind:'buff',buffKey:'gold',val:0.35,duration:480,rarity:'superior',icon:'gold',
    desc:'全村打怪金幣與掉落 +35%，持續 8 分鐘',craft:{cloth:15,gems:2,gold:200}},
  xp_scroll:{id:'xp_scroll',name:'賢者經驗卷軸',kind:'buff',buffKey:'xp',val:0.50,duration:480,rarity:'superior',icon:'scroll',
    desc:'全體獵人獲得經驗 +50%，持續 8 分鐘',craft:{cloth:12,herb:12,wood:10,gold:180}},
  mega_feast:{id:'mega_feast',name:'慶典大餐',kind:'instant',rarity:'rare',icon:'food',
    desc:'立即將所有活著的獵人生命、飽食、精力、心情全補滿',craft:{flour:16,leather:8,herb:8,gold:150}},
  revive_feather:{id:'revive_feather',name:'鳳凰羽毛',kind:'instant',rarity:'superior',icon:'hp',
    desc:'立即免費復活所有倒下或待復活的獵人',craft:{cloth:14,herb:14,gems:3,gold:220}},
  xp_tome:{id:'xp_tome',name:'英雄密典',kind:'instant',rarity:'superior',icon:'scroll',
    desc:'全體未滿級獵人立即獲得 1 級份經驗值',craft:{cloth:18,wood:14,gems:4,gold:350}},
  whetstone:{id:'whetstone',name:'星輝磨刀石',kind:'hunter',rarity:'heroic',icon:'anvil',
    desc:'為指定獵人免費 +1 武器強化（上限 +10，需先裝備精鐵或傳說武器）',craft:{ore:30,gems:8,gold:500}},
  reforge_stone:{id:'reforge_stone',name:'鍛造秘石',kind:'reforge',rarity:'heroic',icon:'gems',
    desc:'為裝備倉庫或獵人身上的一件裝備隨機賦予／洗鍊一條詞綴',craft:{ore:18,herb:12,gems:3,gold:240}},
  relic_chest:{id:'relic_chest',name:'秘寶箱',kind:'chest',pool:'relic',rarity:'heroic',icon:'chest',
    desc:'開啟隨機獲得 1 件主題套裝裝備（稀有～英雄）＋隨機道具',craft:{gems:12,gold:800}},
  abyss_chest:{id:'abyss_chest',name:'深淵傳說箱',kind:'chest',pool:'abyss',rarity:'legendary',icon:'chest',
    desc:'開啟必得 1 件英雄／傳說主題裝備或 5 大傳說專武（必帶詞綴與高品質）',craft:{gems:28,gold:2000}},
  star_stone:{id:'star_stone',name:'升星結晶',kind:'starup',rarity:'heroic',icon:'gems',
    desc:'將裝備倉庫或獵人身上的非初始裝備升星（0★→5★，每星基礎攻血防 +10%）',craft:{ore:24,gems:5,gold:380}},
  suffix_scroll:{id:'suffix_scroll',name:'後綴銘刻卷軸',kind:'suffix',rarity:'legendary',icon:'scroll',
    desc:'為裝備銘刻或重洗一條戰術後綴（與前綴疊加雙詞綴！）',craft:{cloth:20,herb:16,gems:6,gold:460}},
  mythic_chest:{id:'mythic_chest',name:'神話星域箱',kind:'chest',pool:'mythic',rarity:'mythic',icon:'chest',
    desc:'開啟必得傳說／神話主題裝備或 5 大神話終極武器（必帶雙詞綴與史詩以上品質！）',craft:{gems:55,gold:4500}},
  traveler_chest:{id:'traveler_chest',name:'旅人補給箱',kind:'chest',pool:'traveler',rarity:'uncommon',icon:'chest',
    desc:'新手超值寶箱！開啟獲得 1 件普通（白）／精良（綠）／稀有（藍）裝備',craft:{wood:15,ore:12,gold:180}},
});
export const CONSUMABLE_KEYS=Object.freeze(Object.keys(CONSUMABLES));
// 新招募獵人的初始七件套(武器 + 六格防具)。物品一建立就穿在身上,不是背包道具。
// 武器類型(2026-11-24):技能依「武器類型」變招(見 pixel-skills skillFor),不看是哪一把武器;每個職業只能拿自己的類型。
// 每把武器都有固定的 wtype(包括鐵匠鋪的精鐵武器:打造時就決定類型,見 RECIPES)。
export const WEAPON_TYPES=Object.freeze({sword:'劍',blunt:'錘',bow:'弓',staff:'杖',dagger:'匕首'});
// 職業 → 能拿的武器類型(第一個 = 預設類型)。聖騎士只用錘、狂戰士用劍;其他職業照目前畫的武器。
export const CLASS_WEAPON_TYPES=Object.freeze({paladin:Object.freeze(['blunt']),berserker:Object.freeze(['sword']),archer:Object.freeze(['bow']),sorcerer:Object.freeze(['staff']),priest:Object.freeze(['staff']),assassin:Object.freeze(['dagger'])});
/** 這把武器(物品 id)在這個職業手上的武器類型;不認得 → null。 */
export function weaponTypeOf(itemId,classId){   // classId 保留:舊介面;2026-11-24 起每把武器的類型都固定
  const it=itemId&&EQUIPMENT[itemId];if(!it||it.slot!=='weapon')return null;
  return it.wtype||null;
}
/** 這個職業能不能拿這件裝備(武器看武器類型；職業專屬裝備看 classId)。 */
export function canWield(itemId,classId){
  const it=itemId&&EQUIPMENT[itemId];if(!it)return false;
  if(it.tier==='unique'&&it.classId&&classId&&it.classId!==classId)return false;
  if(it.slot!=='weapon')return true;
  const t=weaponTypeOf(itemId,classId),ok=CLASS_WEAPON_TYPES[classId];
  return !!t&&(!ok||ok.includes(t));
}
// 武器類型 → 鐵匠鋪的精鐵武器物品 id。
export const CRAFT_WEAPON_ITEMS=Object.freeze(Object.fromEntries(RECIPES.filter(r=>r.type==='weapon').map(r=>[r.wtype,r.item])));
/** 這個職業能拿的精鐵武器(預設類型);不認得的職業 → 精鐵長劍。 */
export const craftWeaponFor=classId=>CRAFT_WEAPON_ITEMS[CLASS_WEAPON_TYPES[classId]?.[0]]||CRAFT_WEAPON_ITEMS.sword;
// 退役物品 id → 現在的物品 id(讀檔時換掉;階級 grade 照帶)。2026-11-24:聖騎士劍 → 戰錘。
export const LEGACY_GEAR_IDS=Object.freeze({paladin_sword:'paladin_hammer'});
// 舊「精鐵武器」craft_weapon(拿在誰手上就算誰的類型)在 2026-11-24 拆成五個固定類型的物品。
// 拿在獵人/流浪英雄手上的 → 換成那個職業的類型;倉庫裡沒有主人的(classId 給 null)→ 精鐵長劍。
export const LEGACY_CRAFT_WEAPON='craft_weapon';
/** 讀檔用:舊物品 id → 現在的物品 id。classId = 拿著它的職業(倉庫/庫存給 null)。 */
export function migrateGearId(id,classId=null){
  if(typeof id!=='string')return id;
  if(id===LEGACY_CRAFT_WEAPON)return classId?craftWeaponFor(classId):CRAFT_WEAPON_ITEMS.sword;
  return LEGACY_GEAR_IDS[id]||id;
}
export const currentGearId=id=>migrateGearId(id,null);

export const CLASS_STARTER={
  archer:{weapon:'archer_bow',helm:'archer_hood',chest:'archer_vest',belt:'archer_belt',legs:'archer_legs',boots:'archer_boots',gloves:'archer_gloves'},
  sorcerer:{weapon:'sorc_staff',helm:'sorc_hat',chest:'sorc_robe',belt:'sorc_cord',legs:'sorc_wraps',boots:'sorc_boots',gloves:'sorc_gloves'},
  priest:{weapon:'priest_staff',helm:'priest_band',chest:'priest_robe',belt:'priest_sash',legs:'priest_legs',boots:'priest_sandals',gloves:'priest_gloves'},
  paladin:{weapon:'paladin_hammer',helm:'paladin_helm',chest:'paladin_plate',belt:'paladin_belt',legs:'paladin_legs',boots:'paladin_boots',gloves:'paladin_gloves'},
  berserker:{weapon:'berserk_axe',helm:'berserk_helm',chest:'berserk_vest',belt:'berserk_belt',legs:'berserk_legs',boots:'berserk_boots',gloves:'berserk_gloves'},
  assassin:{weapon:'assn_dagger',helm:'assn_band',chest:'assn_vest',belt:'assn_belt',legs:'assn_legs',boots:'assn_sandals',gloves:'assn_gloves'},
};
// mult = 魔物生命與獎勵的倍率;atk = 魔物攻擊的倍率;nerve = 獵人肯冒的險:舒適度 ≥ 威脅 × nerve 的區也算能去,撤退的預留秒數也 × nerve(沒有 nerve = 只去打得動的區、照原本時機撤退)。
// 2026-11-18 分開,見 docs/BALANCE.md「難度的風險」。初級 atk 1、沒有 nerve,行為不變。
export const DIFFICULTIES=[{id:0,name:'初級',mult:1,atk:1,rebirths:0},{id:1,name:'普通',mult:1.7,atk:2.2,nerve:0.5,rebirths:1},{id:2,name:'困難',mult:2.8,atk:4.5,nerve:0.45,rebirths:3},{id:3,name:'專家',mult:4.5,atk:8,nerve:0.35,rebirths:5},{id:4,name:'噩夢',mult:7,atk:12,nerve:0.3,rebirths:10}];

// ── 2026-11-16 裝備經濟(docs/EQUIPMENT-ECONOMY.md)──
// 售價: 一律 標價 × 40%(四捨五入) → 賣掉永遠比標價便宜,不會變成刷錢機器。
// 分解: starter = 依部位給 1–3 個基礎素材;craft = 製作成本的一半(向上取整),所以分解不會比重新打造更賺。
// 取得管道: starter = 新獵人初始套裝(招募即穿);craft = 鐵匠鋪製作 / 獵人與流浪英雄到鐵匠鋪購買 /
//          首領討伐(45%) / 地下城每 2 層 / 章節委託(指定件)。
export const GEAR_SELL_RATE=0.4;
// 'craft_weapon' 在掉落表/委託獎勵裡是「某一把精鐵武器」的記號(不是物品):掉落時由 pixel-game rollGearDrop 用同一個亂數決定類型
// (不多抽亂數,其他掉落的結果不變),委託獎勵給村裡獵人最多人能拿的類型。武器在掉落表的比重維持 1/7。
export const GEAR_CRAFT_POOL=[LEGACY_CRAFT_WEAPON,'craft_helm','craft_chest','craft_belt','craft_legs','craft_boots','craft_gloves'];
export const GEAR_STARTER_POOL=Object.values(EQUIPMENT).filter(item=>item.tier==='starter').map(item=>item.id);
// chance = 每次觸發機率;every = 地下城每幾層給一件;quest = 章節索引 → 指定裝備。
export const GEAR_DROP={
  monster:{chance:0.025,pool:GEAR_STARTER_POOL},
  boss:{chance:0.45,pool:GEAR_CRAFT_POOL},
  dungeon:{every:2,pool:GEAR_CRAFT_POOL},
  quest:{3:'craft_helm',4:'craft_weapon',6:'craft_chest'},
};
// 2026-11-17 地下城寶箱的升級件階級跟著樓層走(第 1–10 層 Ⅰ、11–20 層 Ⅱ…41 層起 Ⅴ);只有第一次打過的樓層開寶箱。
export const dungeonGearGrade=floor=>Math.min(GEAR_TIER_MAX,1+Math.floor(Math.max(0,(Number(floor)||1)-1)/10));
// craft 售價/分解公式的係數(docs/EQUIPMENT-ECONOMY.md §3–4):售價 = 材料價值 × 0.8;分解 = 每種材料的一半(進位)。
export const GEAR_CRAFT_SELL_RATE=0.8;
// 物品實例 → 實際生效的物品資料。starter 與第 1 階升級件就是 EQUIPMENT 原物件(數值/售價/分解完全不變);
// 第 2 階以上的升級件:名稱加羅馬數字、數值/標價/材料照 gearAt(GEAR_TIERS 倍率),售價與分解沿用 craft 公式。
// 回傳物件多帶 grade(1..5)與 numeral。遊戲邏輯、獵人卡、倉庫列一律經過這裡,不要直接讀 EQUIPMENT[inst.itemId]。
const GEAR_VIEW=new Map();
export const gearGradeOf=inst=>{const it=inst&&EQUIPMENT[inst.itemId];return it&&it.tier==='craft'?Math.min(GEAR_TIER_MAX,Math.max(1,Math.floor(Number(inst.grade))||1)):0;};
export function gearItemView(inst){
  const base=inst&&EQUIPMENT[inst.itemId];if(!base)return null;
  const grade=gearGradeOf(inst);
  const affixId=inst.affix&&GEAR_AFFIXES[inst.affix]?inst.affix:'';
  const suffixId=inst.suffix&&GEAR_SUFFIXES[inst.suffix]?inst.suffix:'';
  const qId=inst.quality&&inst.quality!=='normal'&&GEAR_QUALITIES[inst.quality]?inst.quality:'';
  const stars=base.tier!=='starter'&&Number.isFinite(inst.stars)?Math.min(GEAR_STAR_MAX,Math.max(0,Math.floor(inst.stars))):0;
  if(!grade&&!affixId&&!suffixId&&!qId&&!stars)return base;
  const key=`${base.id}@${grade}@${qId}@${stars}@${affixId}@${suffixId}`;if(GEAR_VIEW.has(key))return GEAR_VIEW.get(key);
  let view;
  if(grade===1){
    view={...base,grade:1,numeral:GEAR_TIERS[0].numeral,stats:{...base.stats}};
  }else if(grade>1){
    const r=gearAt(base.recipe||base.slot,grade),value=Object.entries(r.cost).reduce((n,[k,v])=>n+v*(MATERIALS[k]?.price||0),0);
    view={...base,grade,numeral:r.numeral,name:`${base.name} ${r.numeral}`,price:r.price,sell:Math.round(value*GEAR_CRAFT_SELL_RATE),
      salvage:Object.fromEntries(Object.entries(r.cost).map(([k,v])=>[k,Math.ceil(v/2)])),
      stats:base.slot==='weapon'?{atk:r.bonus,hp:0,def:0,...(r.subStats||{})}:{atk:0,hp:r.hp||0,def:r.def||0}};
  }else{
    view={...base,stats:{...base.stats}};
  }
  const st={...view.stats};
  const qMult=qId?GEAR_QUALITIES[qId].mult:1;
  const sMult=1+stars*GEAR_STAR_STEP;
  const flatMult=qMult*sMult;
  if(flatMult!==1){
    if(st.atk)st.atk=Math.round(st.atk*flatMult);
    if(st.hp)st.hp=Math.round(st.hp*flatMult);
    if(st.def)st.def=Math.round(st.def*flatMult);
  }
  let name=view.name;
  let extra={};
  if(affixId){
    const af=GEAR_AFFIXES[affixId];
    for(const [k,v] of Object.entries(af.stats)) st[k]=Math.round(((st[k]||0)+v)*1000)/1000;
    name=`${af.name}的 ${name}`;
    extra={...extra,affix:affixId,affixName:af.name,affixDesc:af.desc};
  }
  if(suffixId){
    const sf=GEAR_SUFFIXES[suffixId];
    for(const [k,v] of Object.entries(sf.stats)) st[k]=Math.round(((st[k]||0)+v)*1000)/1000;
    const sfLabel=sf.name.replace(/之$/,'');
    name=`${name} 之 ${sfLabel}`;
    extra={...extra,suffix:suffixId,suffixName:sfLabel,suffixDesc:sf.desc};
  }
  if(qId){
    const q=GEAR_QUALITIES[qId];
    name=`【${q.name}】${name}`;
    extra={...extra,quality:qId,qualityName:q.name,qualityColor:q.color};
  }
  if(stars>0){
    name=`${name} ${'★'.repeat(stars)}`;
    extra={...extra,stars};
  }
  view={...view,...extra,name,stats:st};
  GEAR_VIEW.set(key,view);return view;
}

// 2026-11-18 使用者:怪物區域兩倍大、怪物量也兩倍(密度不變)。同時在場上限、補怪速度、開局與派遣時的補怪數量都乘這個倍率。
export const MONSTER_POP=2;
// 2026-10-30:每個狩獵區的立牌(2026-11-26 起在村莊圍籬旁)切換「怪物數量」三級(羅馬數字)。只改同時出現的數量與補怪速度,魔物本身不變強。
// cap = 目前狩獵區的上限、other = 沒人在打的區的上限、every = 補一隻的間隔(秒)。下表是一倍的基準,實際值再乘 MONSTER_POP:
// 第 2 級 = 主狩獵區 28 隻/1.25 秒、其他區 12 隻/4 秒。
export const REGION_DENSITY=[
  {level:1,numeral:'I',name:'稀疏',cap:8,other:4,every:4,otherEvery:12},
  {level:2,numeral:'II',name:'標準',cap:14,other:6,every:2.5,otherEvery:8},
  {level:3,numeral:'III',name:'密集',cap:22,other:9,every:1.8,otherEvery:6},
].map(d=>({...d,cap:d.cap*MONSTER_POP,other:d.other*MONSTER_POP,every:d.every/MONSTER_POP,otherEvery:d.otherEvery/MONSTER_POP}));
// 2026-10-31 使用者:怪物移動速度 ×1.5、攻擊速度 ×1.3。
// 攻擊速度是「間隔變短」→ 攻擊間隔 ÷1.3(近戰 1.8→1.385 秒、首領 1.5→1.154、遠程 each÷1.3);走路動畫照位移距離推進,會自己跟著變快。
// 只影響魔物(含首領),英雄、流浪英雄、村民都不動。
export const MONSTER_SPEED_MULT = 1.5;
export const MONSTER_ATTACK_RATE = 1.3;
export const DEFAULT_REGION_DENSITY=2;
export const HUNT_ZONE={x:18,z:-1,radius:8};
// 手動操控的攻擊節奏(秒)。動畫本身 = (攻擊列格數 − 出手格數) × 每格時間 + 命中停頓
// = 最長 (9−4)×0.075 + 0.07 ≈ 0.445;這裡取 0.45 蓋掉所有職業。
// 攻擊 CD 0.5 秒(兩次出手最短間隔);動作結束後再加 0.2 秒僵直,期間不能走。
export const PILOT_ATTACK={cd:0.5,anim:0.45,recover:0.2};
// 手動操控的法師魔法球(2026-10-25 使用者:「空打時候要朝攻擊方向發射魔法球,朝攻擊時候當下的朝向角度發射,
// 球體設定一個作用範圍,路徑上碰到的怪物要被攻擊到」):真的會飛的球,不再是出手瞬間就扣血。
// 方向:3.2 格內有魔物就朝牠(跟原本一樣自動瞄準),沒有就朝目前面向的角度(不吸附 8 方向)。
// 速度 12 格/秒(原本特效 0.25 秒飛 3.2 格),飛完法師射程(CLASSES sorcerer range,2026-10-27 起 6 格)就消失;
// 作用半徑 0.7 格(球本身約 0.15 格＋魔物身體約 0.55 格),路徑上碰到的每隻魔物各打一次(穿透)。
export const PILOT_ORB={speed:12,radius:.7};
// AI 獵人／流浪英雄出手後的短僵直(秒):這段時間不移動(收招感),但不受攻擊 CD 限制。
export const AI_ATTACK_LOCK=0.15;
// 遠程風箏(2026-10-27 使用者:「敵人靠近到一定距離後他要會自己拉開距離」):AI 獵人與流浪英雄的遠程職業(射程 ≥ 3)才有;
// 近戰職業、手動操控(pilot)完全不走這段。距離門檻都是「乘以自己的射程」。
// enter:最近的魔物進到 射程×0.4 以內就開始後撤(弓箭手 3、法師 2.4、祭司 2.2;都在魔物近身 1.7 之外)。
// exit:拉到 射程×0.65 以外(弓箭手 4.9、法師 3.9、祭司 3.6)才停 —— 進出門檻不同 = 遲滯,不會在邊界上一進一出抖動。
// minTime / maxTime:一次後撤至少走 0.35 秒、最多 1 秒(快的魔物追得上也不會一直逃、一直不出手)。
// cooldown:後撤結束後 2.5 秒內不再後撤,原地出手(保證拉開後真的有打,也讓快的魔物有機會咬到遠程)。
// stuckRest:被逼到牆角/區界走不了 → 2.5 秒內原地開打,不每幀重試(不抖動)。
// afterShot:出手後 0.45 秒(= 攻擊動畫全長,PILOT_ATTACK.anim)才開始走,免得攻擊動作還沒播完就滑步;同時也蓋過 AI_ATTACK_LOCK。
// windup:下一箭/法球再 0.55 秒內就要出手(畫面正在播蓄力;最長是弓箭手 7 格 × 0.075 = 0.525 秒)→ 先打完這一下再撤,
//   不然蓄力動作會在後撤時繼續播完(倒退滑步)。出手 → 收招 afterShot → 才開始走,節奏是「射一箭、退一步」。
// look:往前多探 0.6 格檢查牆/區界,貼牆時改走斜角或側面,不會一步一停。
export const KITE={enter:.4,exit:.65,minTime:.35,maxTime:1,cooldown:2.5,stuckRest:2.5,afterShot:.45,windup:.55,look:.6};
// 被打的魔物會反擊:最近 4 秒內挨過打,對「遠程」獵物的主動攻擊範圍至少 9 格(> 弓箭手射程 7.5)。
// 不然射程拉遠後,遠程站在小魔物的主動攻擊範圍(4~8.5 格)外放箭,魔物完全不還手。近戰獵物的判定不變。
export const PROVOKE={time:4,aggro:9};
// 遠程魔物(2026-10-30 使用者:「各種地形內選一隻怪物作為遠程攻擊怪」):每區一隻,站在射程內丟飛行物,不搶近身名額。
// range = 射程(格,主動攻擊範圍至少 range+1);every = 出手間隔(秒,近戰魔物是 1.8);speed = 飛行速度(格/秒);
// release = 攻擊動作開始到飛行物離手(秒);傷害在飛行物「打到」的那一刻才結算(半路上目標倒下、進了地下城就作廢)。
// shot = assets/ui/fx-mshots.png 的格(0 種子 1 孢子 2 苔泥 3 雪球 4 石彈 5 仙人掌刺 6 花粉光球 7 命中塵爆;l0veyou GPT Image 2 生);
// lob = 拋物線高度(世界像素,0 = 直線);size = 畫面大小(世界像素);spin = 飛行時旋轉(圓的東西),沒有就順著飛行方向。
export const MONSTER_RANGED={
 sprout:{range:5,every:2.3,speed:8,release:.25,shot:0,lob:3,size:9},           // 向陽草原 花芽妖:吐種子
 shroom:{range:4.5,every:2.4,speed:5.5,release:.25,shot:1,lob:4,size:11,spin:1}, // 暮林 蕈菇怪:噴孢子團
 moss:{range:5,every:2.6,speed:7,release:.3,shot:2,lob:10,size:12,spin:1},      // 寒杉林 苔蘚巨魔:扔苔泥塊
 snowman:{range:5.5,every:2.3,speed:8,release:.25,shot:3,lob:8,size:10,spin:1},  // 雪原 雪人哨兵:丟雪球
 kobold:{range:5.5,every:2.2,speed:10,release:.25,shot:4,lob:5,size:7,spin:1},   // 山地 礦穴地精:投石
 cactus:{range:5,every:2.4,speed:12,release:.2,shot:5,lob:0,size:12},           // 沙漠 仙人掌怪:射刺
 floraspirit:{range:5.5,every:2.3,speed:7,release:.25,shot:6,lob:2,size:11,spin:1}, // 白樺林 花妖精:花粉光球
};
export const MSHOT_IMPACT=7;
// 營地:廣場(東南角那一格,雕像在正中)靠十字路口的那一角(空的石板地,不在大街上、不壓到雕像與路燈)。2026-11-28 十字大街版面
export const CAMP={x:blockCenter(0,0).x-1.75,z:blockCenter(0,0).z-1.75};
export const SAVE_KEY='mistvale-pixel-v2';
export const LEGACY_LAYOUT_V15={hall:{x:-20,z:-10},trading:{x:-12,z:-7},restaurant:{x:-12,z:0},inn:{x:-20,z:11},tavern:{x:-3,z:11},clinic:{x:8,z:10},forge:{x:4,z:0},academy:{x:-4,z:-4},training:{x:-3,z:19},sanctuary:{x:7,z:-12},house:{x:-21,z:17},bounty:{x:4,z:18},enhancement:{x:-20,z:-16},dungeon:{x:19,z:-9.5}};
export const LEGACY_LAYOUT_V16={hall:{x:-20,z:-10},trading:{x:-12,z:-7},restaurant:{x:-12,z:0},inn:{x:-20,z:11},tavern:{x:-16,z:13},clinic:{x:5,z:10},forge:{x:4,z:0},academy:{x:1,z:-7},training:{x:-3,z:19},sanctuary:{x:5,z:-18},house:{x:-23,z:16},bounty:{x:5,z:17},enhancement:{x:-25,z:-17},dungeon:{x:19,z:-9.5}};
// v1.6 前的預設布局（概念圖重排前）：存檔還是這個布局就自動搬到新預設。
export const ART_LAYOUT_HISTORY=[{hall:{x:-17,z:-7},trading:{x:-24,z:0},restaurant:{x:-18,z:2},inn:{x:-20,z:11},tavern:{x:-10,z:14},clinic:{x:-23,z:16},forge:{x:-11,z:-15},academy:{x:-3,z:-15},training:{x:-26,z:-6},sanctuary:{x:5,z:-18},house:{x:5,z:10},bounty:{x:1,z:1},enhancement:{x:-16,z:20},dungeon:{x:19,z:-9.5}}];
let artLayout={...LEGACY_LAYOUT_V16};
for(const change of [
 {bounty:{x:0,z:6}},
 {restaurant:{x:-18,z:2}},
 {forge:{x:-11,z:-15}},
 {trading:{x:-24,z:-3}},
 {tavern:{x:-10,z:14}},
 {clinic:{x:-23,z:16},house:{x:5,z:10}},
 {academy:{x:-3,z:-19}},
 {academy:{x:-5,z:-12}},
 {academy:{x:-3,z:-15}},
 {training:{x:-26,z:-12}},
 {training:{x:-26,z:-6},trading:{x:-24,z:0}},
 {enhancement:{x:-16,z:20}}
]){artLayout={...artLayout,...change};ART_LAYOUT_HISTORY.push(artLayout);}
// 獵人小屋舊預設 (6.2,4.2) 擋在東門路上 → 移到路北 (4.6,0.6),門朝路。舊預設的存檔自動搬。
ART_LAYOUT_HISTORY.push(Object.fromEntries(BUILDINGS.map(b=>[b.id,b.id==='house'?{x:6.2,z:4.2}:{x:b.x,z:b.z}])));
// 2026-10-03 棋盤格村莊:前一版(概念圖構圖)預設也記進歷史,再把預設位置改成棋盤街區中心(src/village-grid.js)。
ART_LAYOUT_HISTORY.push(Object.fromEntries(BUILDINGS.map(b=>[b.id,{x:b.x,z:b.z}])));
// 2026-10-19 村莊收攏成緊湊棋盤、野外縮小一半:棋盤格第一版(街區間距 10.5)的預設佈局也記進歷史,存檔還是這個布局就搬到新預設。
export const LEGACY_LAYOUT_V17={hall:{x:-18.5,z:-8.5},trading:{x:-18.5,z:2},restaurant:{x:-18.5,z:12.5},inn:{x:-29,z:12.5},tavern:{x:-8,z:12.5},clinic:{x:-8,z:-8.5},forge:{x:-18.5,z:-19},academy:{x:-8,z:-19},training:{x:-39.5,z:-8.5},sanctuary:{x:2.5,z:-19},house:{x:2.5,z:2},bounty:{x:2.5,z:-7.9},enhancement:{x:-29,z:-19},dungeon:{x:19,z:-9.5}};
ART_LAYOUT_HISTORY.push(LEGACY_LAYOUT_V17);
for(const b of BUILDINGS){const slot=BUILDING_SLOTS[b.id];if(slot&&b.id!=='dungeon'){b.x=slot.x;b.z=slot.z;}}

export const LEGACY_LAYOUT_V14={"hall": {"x": -5.0, "z": -8.0}, "trading": {"x": -12.0, "z": -7.0}, "restaurant": {"x": -12.0, "z": 0.0}, "inn": {"x": -12.0, "z": 7.0}, "tavern": {"x": -4.0, "z": 7.0}, "clinic": {"x": 4.0, "z": 7.0}, "forge": {"x": 4.0, "z": 0.0}, "academy": {"x": -4.0, "z": 0.0}, "training": {"x": -3.0, "z": 14.0}, "sanctuary": {"x": 4.0, "z": -8.0}, "house": {"x": -12.0, "z": 14.0}, "bounty": {"x": 5.0, "z": 14.0}, "enhancement": {"x": -12.0, "z": -14.0}, "dungeon": {"x": 24, "z": -11}};
