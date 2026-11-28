// 村莊棋盤格(單一來源):建築預設位置、街道、村界、柵欄、出入口、街區用途都從這裡來。
// 2026-10-19 整個村子收攏成緊湊的棋盤(村界與柵欄的大小從那時起就固定,見下面 LEGACY_GRID)。
// 2026-11-28 使用者:「村莊建築布局設計修改，原地面不變，設計明顯十字道路和道路建築底部邊界」
//   村界、柵欄、四個出村口、整片石板地面都不變;建築改成圍著一個明顯的「十字大街」排:
//   南北大街 + 東西大街從村中央穿過、接到四個出村口(寬 = 出村口缺口寬 3 = 6 排地磚),把村子切成四個象限,
//   每個象限 2×2 個建地(plot)。建地之間是窄巷(門前小路),大街是保留地(不能蓋、不能把建築搬上去)。
//   欄 i=-2..1(西→東)、列 j=-2..1(北→南)的編號跟舊棋盤一樣(存檔遷移照編號一對一搬,見 pixel-game restore)。
export const TILE=.5;                 // 一片地磚(石板)的邊長,世界單位;石板貼圖的一格 = 一片地磚
export const GAP=5*TILE;              // 五排地磚(舊棋盤的街寬,村界大小由它決定)
export const CELL={w:4.4,d:3.6};      // 最大的建築佔地(城鎮大廳)
// ── 舊棋盤(2026-10-19 ～ 2026-11-27,layoutRevision 3):村界大小由它算出,存檔遷移用它找「舊街區」。不要改這些數字。
export const LEGACY_GRID={cx:-6.5,cz:5,pitchX:CELL.w+GAP,pitchZ:CELL.d+GAP,cols:[-2,-1,0,1],rows:[-2,-1,0,1]};
export const legacyBlockCenter=(i,j)=>({x:LEGACY_GRID.cx+LEGACY_GRID.pitchX*i,z:LEGACY_GRID.cz+LEGACY_GRID.pitchZ*j});
export const legacyBlockIndex=(x,z)=>({i:Math.max(-2,Math.min(1,Math.round((x-LEGACY_GRID.cx)/LEGACY_GRID.pitchX))),j:Math.max(-2,Math.min(1,Math.round((z-LEGACY_GRID.cz)/LEGACY_GRID.pitchZ)))});
// 村界 = 舊棋盤最外圈建築的地基外推 GAP，再往外擴展 FENCE_EXPAND（2026-11-28：圍欄外擴一圈，讓外圈建築與圍欄之間也有完整環村道路）。
// 村界上放木柵欄(FENCE,往內縮 .25),四個出村口(四個方向的正中央)是柵欄的缺口。
const LG=LEGACY_GRID;
const EDGE={minX:LG.cx+LG.pitchX*LG.cols[0]-CELL.w/2,maxX:LG.cx+LG.pitchX*LG.cols.at(-1)+CELL.w/2,
  minZ:LG.cz+LG.pitchZ*LG.rows[0]-CELL.d/2,maxZ:LG.cz+LG.pitchZ*LG.rows.at(-1)+CELL.d/2};
export const FENCE_EXPAND=2;          // 圍欄往外擴展一圈街道格距（2 世界單位 = 4 排地磚 = 一段木柵）
export const VILLAGE_BOUNDS={minX:EDGE.minX-GAP-FENCE_EXPAND,maxX:EDGE.maxX+GAP+FENCE_EXPAND,minZ:EDGE.minZ-GAP-FENCE_EXPAND,maxZ:EDGE.maxZ+GAP+FENCE_EXPAND};
export const FENCE={minX:VILLAGE_BOUNDS.minX+.25,maxX:VILLAGE_BOUNDS.maxX-.25,minZ:VILLAGE_BOUNDS.minZ+.25,maxZ:VILLAGE_BOUNDS.maxZ-.25};
export const FENCE_T=.3;              // 柵欄的半厚(實心)
export const EXIT_GAP=1.5;            // 出村口:柵欄缺口的半寬(缺口總寬 3 = 6 排地磚)
// 村中央 = 十字大街的交叉點(兩條大街剛好對準四個出村口)。
export const MID_X=(FENCE.minX+FENCE.maxX)/2,MID_Z=(FENCE.minZ+FENCE.maxZ)/2;
// ── 十字大街(保留地):半寬 = 出村口缺口的半寬,所以大街一路接到門口,寬度一致。
export const ROAD={x:MID_X,z:MID_Z,half:EXIT_GAP};
// 建築的實心地基(畫面上地基邊緣;碰撞、導航、建地邊框共用)。landscape-layout 的 SOLID 就是這一份。
export const PLOT_SOLID={x:2.3,z:1.9};
// 象限裡的間距(世界單位,地基邊緣到地基邊緣):
//   CURB      靠大街那一側:地基到路緣(大街邊)留 1 格,門口台階、人行道與路口路燈都在這裡
//   LANE_X    同一列兩棟之間(南北向圍繞道路,與舊棋盤街寬 GAP 同寬)
//   LANE_Z    前後兩列之間(東西向圍繞道路,與舊棋盤街寬 GAP 同寬)
// 外圈(地基邊框到柵欄內側)留出約 2.08 世界單位，與內側圍繞道路等寬，讓每棟建築四面都有清晰道路。
export const CURB=1,LANE_X=2.5,LANE_Z=2.5;
const inner=ROAD.half+CURB;
const colIn=inner+PLOT_SOLID.x,colOut=colIn+2*PLOT_SOLID.x+LANE_X;
const rowIn=inner+PLOT_SOLID.z,rowOut=rowIn+2*PLOT_SOLID.z+LANE_Z;
const r3=v=>Math.round(v*1000)/1000;   // 建地中心取到千分位(存檔裡的座標乾淨)
export const COL_X={'-2':r3(MID_X-colOut),'-1':r3(MID_X-colIn),'0':r3(MID_X+colIn),'1':r3(MID_X+colOut)};
export const ROW_Z={'-2':r3(MID_Z-rowOut),'-1':r3(MID_Z-rowIn),'0':r3(MID_Z+rowIn),'1':r3(MID_Z+rowOut)};
// 舊名字保留(其他檔案用 GRID.cols/rows/street):street = 圍繞道路畫線的半寬
export const GRID={cols:[-2,-1,0,1],rows:[-2,-1,0,1],street:.8,cx:MID_X,cz:MID_Z};
export const blockCenter=(i,j)=>({x:COL_X[i],z:ROW_Z[j]});
// 建地(plot):實心地基外加一圈 PLOT_RIM 的石砌邊框(畫面上的「建築底部邊界」),每棟建築單獨一塊地。
export const PLOT_RIM=.22;
export const plotRect=(i,j)=>{const c=blockCenter(i,j);return{minX:c.x-PLOT_SOLID.x-PLOT_RIM,maxX:c.x+PLOT_SOLID.x+PLOT_RIM,minZ:c.z-PLOT_SOLID.z-PLOT_RIM,maxZ:c.z+PLOT_SOLID.z+PLOT_RIM};};
// 街道中心線(5 條南北向 × 5 條東西向，完整包圍 16 塊獨立建地的四面):
// x 方向:西外圈路、西象限路、南北大街、東象限路、東外圈路;z 方向同理。
const fenceIn={minX:FENCE.minX+FENCE_T,maxX:FENCE.maxX-FENCE_T,minZ:FENCE.minZ+FENCE_T,maxZ:FENCE.maxZ-FENCE_T};
export const STREET_X=[(fenceIn.minX+COL_X['-2']-PLOT_SOLID.x-PLOT_RIM)/2,(COL_X['-2']+COL_X['-1'])/2,MID_X,(COL_X['0']+COL_X['1'])/2,(fenceIn.maxX+COL_X['1']+PLOT_SOLID.x+PLOT_RIM)/2];
export const STREET_Z=[(fenceIn.minZ+ROW_Z['-2']-PLOT_SOLID.z-PLOT_RIM)/2,(ROW_Z['-2']+ROW_Z['-1'])/2,MID_Z,(ROW_Z['0']+ROW_Z['1'])/2,(fenceIn.maxZ+ROW_Z['1']+PLOT_SOLID.z+PLOT_RIM)/2];
// 出村口:四個方向各一個,位置在該側柵欄的**正中央**(= 大街的延伸線)。道路鋪到村界(edge)為止、切平;村外沒有路、自由走。
// out 是村外的導航出口點,不畫成路。street = 大街在村內的端點(接柵欄內側)。
export const EXITS=[
  {id:'north',side:'north',x:MID_X,z:FENCE.minZ,out:{x:MID_X,z:VILLAGE_BOUNDS.minZ-.8},street:{x:MID_X,z:fenceIn.minZ},edge:{x:MID_X,z:VILLAGE_BOUNDS.minZ}},
  {id:'east', side:'east', x:FENCE.maxX,z:MID_Z,out:{x:VILLAGE_BOUNDS.maxX+.8,z:MID_Z},street:{x:fenceIn.maxX,z:MID_Z},edge:{x:VILLAGE_BOUNDS.maxX,z:MID_Z}},
  {id:'south',side:'south',x:MID_X,z:FENCE.maxZ,out:{x:MID_X,z:VILLAGE_BOUNDS.maxZ+.8},street:{x:MID_X,z:fenceIn.maxZ},edge:{x:MID_X,z:VILLAGE_BOUNDS.maxZ}},
  {id:'west', side:'west', x:FENCE.minX,z:MID_Z,out:{x:VILLAGE_BOUNDS.minX-.8,z:MID_Z},street:{x:fenceIn.minX,z:MID_Z},edge:{x:VILLAGE_BOUNDS.minX,z:MID_Z}}
];
// 點是否在十字大街(保留地)上;pad = 往外多算的寬度(建地檢查用)。村外不算。
export const onMainRoad=(x,z,pad=0)=>inVillageBounds(x,z)&&(Math.abs(x-ROAD.x)<ROAD.half+pad||Math.abs(z-ROAD.z)<ROAD.half+pad);
// 長方形(建築實心)是否壓到十字大街
export const rectOnMainRoad=r=>(r.minX<ROAD.x+ROAD.half&&r.maxX>ROAD.x-ROAD.half&&r.maxZ>VILLAGE_BOUNDS.minZ&&r.minZ<VILLAGE_BOUNDS.maxZ)||(r.minZ<ROAD.z+ROAD.half&&r.maxZ>ROAD.z-ROAD.half&&r.maxX>VILLAGE_BOUNDS.minX&&r.minX<VILLAGE_BOUNDS.maxX);
// 街區用途。建築 id 對應 pixel-data 的 BUILDINGS;其他是村莊用地(只畫地面):plaza 是空的廣場(雕像),market 是空地,park 有一個池塘。
// 版面:城鎮大廳在十字路口西北角、門正對東西大街;交易所在西南角;廣場(雕像)在東南角;
// 酒館、餐廳、旅館在南邊,鐵匠/強化/學院在北邊工坊區,復活聖所、治療所在東北;獵人小屋、委託所靠東門。
export const BLOCK_PLAN={
  '-2,-2':'enhancement','-1,-2':'forge',     '0,-2':'academy',   '1,-2':'sanctuary',
  '-2,-1':'training',   '-1,-1':'hall',      '0,-1':'clinic',    '1,-1':'bounty',
  '-2,0':'market',      '-1,0':'trading',    '0,0':'plaza',      '1,0':'house',
  '-2,1':'inn',         '-1,1':'restaurant', '0,1':'tavern',     '1,1':'park'
};
// 建築在街區裡的微調:對齊後不再微調(保留匯出給存檔與搬家邏輯用)。
export const BUILDING_NUDGE={};const NUDGE=BUILDING_NUDGE;
export const BUILDING_SLOTS=Object.fromEntries(Object.entries(BLOCK_PLAN).map(([k,use])=>{const [i,j]=k.split(',').map(Number),c=blockCenter(i,j),n=NUDGE[use]||{x:0,z:0};return [use,{x:c.x+n.x,z:c.z+n.z,i,j}];}));
export const BLOCKS=Object.entries(BLOCK_PLAN).map(([k,use])=>{const [i,j]=k.split(',').map(Number);return {i,j,use,...blockCenter(i,j)};});
// 點落在哪個建地(街區)。十字大街上(保留地)與村外回 null:建築不能放在大街上。
// 象限內的分界:兩棟之間的巷子正中。
const COL_SPLIT_W=(COL_X['-2']+COL_X['-1'])/2,COL_SPLIT_E=(COL_X['0']+COL_X['1'])/2,ROW_SPLIT_N=(ROW_Z['-2']+ROW_Z['-1'])/2,ROW_SPLIT_S=(ROW_Z['0']+ROW_Z['1'])/2;
export const blockAt=(x,z)=>{
  if(!inVillageBounds(x,z)||onMainRoad(x,z))return null;
  const i=x<ROAD.x?(x<COL_SPLIT_W?-2:-1):(x<COL_SPLIT_E?0:1),j=z<ROAD.z?(z<ROW_SPLIT_N?-2:-1):(z<ROW_SPLIT_S?0:1);
  return BLOCKS.find(b=>b.i===i&&b.j===j)||null;};
export function inVillageBounds(x,z){return x>VILLAGE_BOUNDS.minX&&x<VILLAGE_BOUNDS.maxX&&z>VILLAGE_BOUNDS.minZ&&z<VILLAGE_BOUNDS.maxZ;}
