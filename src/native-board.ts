import {expectedCard, type PairBook} from './wines.ts';
import {doubleRisk,ruleSummary} from './strategy.ts';
import type {StateMessage,DecisionRequestMessage,LegalActionDto,CupPosteriorDto} from '../vendor/dgr/src/protocol.ts';

export type Table=StateMessage & {
  roomBusy?:boolean; roundUi?:string; doorReady?:boolean; interacting?:boolean;
  playerBusted?:boolean; femmeBusted?:boolean; mustDrink?:number; forceOpponent?:number; redirected?:boolean; halved?:boolean;
};
export type Offer=DecisionRequestMessage & {cupOrderEpoch?:number};
export type Option=LegalActionDto & {code:string;cost:number};
export type Brief={text:string;input:string;choices:Option[]};
export function tidy(v:unknown,n=40){
  return String(v??'').replace(/<[^>]+>/g,'').replace(/[\s@|]+/g,'').replace(/---/g,'').slice(0,n);
}
const pct=(v:number)=>Math.round(Math.min(1,Math.max(0,v))*100)+'%';
const seat=(n:number)=>'左中右'[n]||'杯'+(n+1);
export function tableFocus(s:Table){
  const u=s.uiFocus,top=u?.activeSubWidgetClass||u?.activeWidgetClass;
  return Boolean(u&&!s.exploration?.activeSoulChoice&&!u.choiceCount&&!u.dialogueWaitingForNext&&
    !u.isGameMenuOpen&&!u.isDifficultySelectOpen&&!u.isDangerSaveResetModal&&!u.isSettingConfirmModalOpen&&
    (top==='WB_Choise_C'||top==='WB_MainGame_BeforeStart_V2_C'||
      u.actorSelectionEnabled&&(u.selectedActorClass==='BP_Glass_C'||
        u.selectedCupSlot!=null&&u.selectedCupSlot>=0&&u.selectedCupSlot<=2)));
}
export const roomDoor=(s:Table)=>Boolean(s.exploration&&!s.exploration.isWinSearch&&!s.exploration.activeSoulChoice&&
  s.doorReady&&!s.roomBusy&&!s.interacting&&!tableFocus(s)&&!s.uiFocus?.choiceCount&&!s.uiFocus?.dialogueWaitingForNext&&
  !s.uiFocus?.isGameMenuOpen&&!s.uiFocus?.isDangerSaveResetModal&&!s.uiFocus?.isSettingConfirmModalOpen&&!s.uiFocus?.isDifficultySelectOpen);
// After a win the bar keeps inMatch, turn and the old caps even when the rack is gone.
export const tableEvidence=(s:Table)=>Boolean(tableFocus(s) || s.rackPreview?.bottles?.length ||
  s.ruleSuggestion || s.cups?.length || s.isDiscardMode || /SelectGlass|SelectTrickCard|DrawCard/.test(s.roundUi??''));
// The bar shares its phase and turn number with the previous rack.
// Only the caller that just confirmed the level page may start walking from this state.
export function freeAtBar(s:Table){
  const u=s.uiFocus;
  return Boolean(s.inMatch && s.phase==='bottle_rack_setup' && !tableEvidence(s) &&
    !s.exploration && !s.roomBusy && !s.interacting && !s.doorReady &&
    u && u.actorSelectionEnabled===false && !u.activeWidgetClass && !u.activeSubWidgetClass &&
    !u.dialogueWaitingForNext && !u.waitingInputCooldown && !u.choiceCount && !u.choiceTexts?.length &&
    !u.isDifficultySelectOpen && !u.isGameMenuOpen && !u.isSettingConfirmModalOpen && !u.isDangerSaveResetModal);
}
export const atTable=(s:Table)=>Boolean(s.inMatch && !s.exploration &&
  (tableEvidence(s) || (s.turn??0)>0));
export const score=(s:Table)=>atTable(s) && s.player && s.femme && s.player.cap>0 && s.femme.cap>0 ?
  '我'+s.player.drunk+'/'+s.player.cap+' 梵'+s.femme.drunk+'/'+s.femme.cap:'';
function detail(w:string,pairs?:PairBook){
  const gift=pairs?.lookup(w);
  return w+(gift==='专属待核'?'(待核)':expectedCard(w)?'→'+(gift?.startsWith('查验+')?gift:expectedCard(w)+'?'):'');
}
export function cupText(c:CupPosteriorDto & {openedWine?:string},pairs?:PairBook){
  const pos=seat(c.slot)+(c.cupMultiplier&&c.cupMultiplier>1?'(×'+c.cupMultiplier+')':'');
  if(c.consumed)return pos+'已饮';
  const risk=c.playerBustProb>0?'我倒'+pct(c.playerBustProb):'';
  const kill=c.femmeBustProb>0?'梵倒'+pct(c.femmeBustProb):'';
  if(c.knowledgeSource==='revealed' && Number.isFinite(c.knownEffectiveProof)){
    return pos+c.knownEffectiveProof+'度'+(c.openedWine?detail(tidy(c.openedWine,16),pairs):'酒名待核')+risk+kill;
  }
  if(c.knowledgeSource==='deduced' && Number.isFinite(c.knownEffectiveProof))return pos+'推'+c.knownEffectiveProof+'度'+risk+kill;
  const possible=Object.entries(c.proofDistribution??{}).filter(([k,v])=>/^-?\d{1,3}$/.test(k)&&v>0)
    .map(([k,v])=>k+'×'+pct(v)).slice(0,5).join('/');
  return pos+'暗'+(possible?'('+possible+')':Number.isFinite(c.expectedProof)?'均'+Number(c.expectedProof.toFixed(1)):'')+risk+kill;
}
export function aligned(s:Table,d:Offer){
  return d.actor==='player' && s.view!=='femme' && (d.round==null||s.round===d.round) &&
    (d.turn==null||s.turn===d.turn) && (d.phase==null||s.phase===d.phase) &&
    (d.cupOrderEpoch==null||s.cupOrderEpoch===d.cupOrderEpoch);
}
const DENY=/删除|覆[写盖]|清除|存档|设置|重置进度|退出|重新开始|新游戏|再来一局|再战|重新挑战|商城|充值|付款|直播|discord|http/i;
function actions(s:Table,d:Offer,done:boolean){
  const opts:Option[]=[];
  for(const a of d.legalActions){
    const id=a.actionId;
    if(id==='search:spot_15'&&!roomDoor(s))continue;
    if(!/^(?:choice:\d+|rack:(confirm|reroll)|rule:(accept|reroll)|soul:(acquire|skip)|turn:duel|trick:[A-Za-z0-9_.:#@-]+|drink:cup_\d+|coinflip:(front|back)|discard:(toggle_\d+|confirm|item_\d+)|search:spot_15)$/.test(id) || DENY.test(a.labelZh))continue;
    if(done && (!id.startsWith('choice:')||/对决|开局|挑战|拼酒|再喝/.test(a.labelZh)))continue;
    let cost=0;
    const rack=s.rackPreview, rule=s.ruleSuggestion, soul=s.exploration?.activeSoulChoice;
    if(id==='rack:reroll')cost=rack?.canReroll ? rack.rerollCoinCost:-1;
    if(id==='rule:reroll')cost=rule?.canChange ? rule.changeCoinCost:-1;
    if(id==='soul:acquire')cost=soul?.canAcquire ? soul.coinCost:-1;
    if(id.startsWith('choice:') && /花费|购买|消费|\d+币/.test(a.labelZh))continue;
    if(id.startsWith('trick:')){
      const card=s.player?.tricks?.find(t=>id.split('#')[1]?.split('@')[0]===t.instanceId);
      if(card && (card.isFaceDown||card.isSealed||!card.usable||card.isPassive))continue;
      // The game includes the current trick tax in each usable card's quote.
      cost=card?.coinCost??s.trickTaxCoinCost??0;
    }
    if(!Number.isInteger(cost)||cost<0||(cost>0&&cost>(s.player?.coins??-1)))continue;
    let label=tidy(a.labelZh,34).replace(/狙击/g,'');
    if(id==='turn:duel')label='不再出牌，选杯';
    if(id.startsWith('trick:')&&/@cup_\d+/.test(id)){
      const place=seat(Number(id.split('@cup_')[1]))+'杯';
      if(!label.includes(place))label=label.replace(/→?\d+号杯|杯[012]/g,'')+'→'+place;
    }
    if(cost && !label.includes(cost+'币'))label+='(-'+cost+'币)';
    opts.push({actionId:id,labelZh:label,cost,code:String(opts.length+1)});
  }
  return opts;
}
export function board(s:Table,d:Offer,pairs?:PairBook,done=false,recent=''):Brief{
  if(!aligned(s,d)||d.waitForever!==true||d.deadlineMs!==0||d.legalActions.length>80)throw Error('局面已过期或桥接未开启纯等待');
  const choices=actions(s,d,done);
  if(!choices.length)throw Error('无安全合法选项，未提交');
  const ids=choices.map(a=>a.actionId), has=(v:string)=>ids.some(x=>x.startsWith(v));
  const cash=s.player?.coins;
  const status=[score(s),cash!=null&&cash>=0?cash+'币':'',...(s.player?.statuses??[]).map(x=>tidy(x,16)),
    s.redirected?'本次转移给梵，选高正度':'',s.halved?'我增量减半':'',s.mustDrink?'我还须喝'+s.mustDrink:'',
    s.forceOpponent?'梵还须喝'+s.forceOpponent:'',s.restrictions?.map(x=>tidy(x,25)).join(' ')].filter(Boolean).join(' ');
  const rule=has('rule:')?s.ruleSuggestion:s.activeRule;
  const desc=rule?ruleSummary(rule.name+'|'+rule.rawDesc)||tidy(rule.rawDesc,53):'';
  const r=rule&&rule.name&&!/^(无|普通|无梵诡)$/.test(rule.name)?
    (has('rule:')?'候选':'')+tidy(rule.name,14)+(rule.proofMultiplier&&rule.proofMultiplier!==1?'×'+rule.proofMultiplier:'')+' '+desc:'';
  const bottles=has('rack:')?s.rackPreview?.bottles:s.remainingPool;
  const pool=bottles?.slice().sort((a,b)=>a.effectiveProof-b.effectiveProof||a.bottleId.localeCompare(b.bottleId))
    .map(b=>b.effectiveProof+'度'+detail(tidy(b.label||b.bottleId,16),pairs)).join('/');
  const poolLine=pool?(has('rack:')?'候选':'无序池')+pool+(has('rack:')&&s.rackPreview?.projectedCoinReward!=null?' 奖'+s.rackPreview.projectedCoinReward+'币':''):'';
  const cups=has('rack:')?'':s.cups?.map(c=>cupText(c,pairs)).join(' ');
  const cards=s.player?.tricks??[];
  const shown=cards.map(t=>{
    const relevant=has('trick:')&&ids.some(id=>id.includes('#'+t.instanceId)) || has('discard:');
    const who=t.isFaceDown?'暗牌':tidy(t.name,20).replace(/Lv\.?(?:\d+|MAX)$/i,'')+(t.level?'L'+t.level:'');
    return who+(t.isFaceDown?'':t.isPassive?'被动':!t.usable?'锁'+(t.minDrunkReq?'≥'+t.minDrunkReq:tidy(t.denyReason,8)):
      relevant?tidy(t.rawDesc,31):'');
  });
  const hand=[...new Set(shown)].map(label=>{
    const count=shown.filter(x=>x===label).length;
    return count>1?label+'×'+count:label;
  }).join(' ');
  const dd=cards.some(t=>/双杯/.test(t.name))?doubleRisk(status,(s.cups??[]).map(c=>c.knowledgeSource==='revealed'?String(c.knownEffectiveProof):undefined)):'';
  const soul=s.exploration?.activeSoulChoice;
  const advice=d.solverTopK.filter(x=>ids.includes(x.actionId)&&Number.isFinite(x.winProb)).slice(0,3)
    .map(x=>choices.find(y=>y.actionId===x.actionId)!.code+'约'+pct(x.winProb)+(x.immediateBustProb?'倒'+pct(x.immediateBustProb):'')).join(' ');
  const first=[has('search:')?'厕所':(s.round??'-')+'轮'+(s.turn!=null?(s.turn+1)+'手':''),status, r,
    has('discard:')?'需弃'+s.discardRequiredCount+' 已选'+s.discardSelectedCount:'',
    soul?tidy(soul.effect,55):'',poolLine,cups].filter(Boolean).join(' ');
  let strategy=has('search:')?'回吧台找梵对决。':has('choice:')?(done?'只收尾，勿开下一局。':'推进本局，找梵对决。'):
    has('discard:')?'弃重复或难用牌，保命牌优先留，够数确认。':
    has('coinflip:')?'选目标面，插件按当次帧停。水自救，+9留梵或转移。':
    '让梵先满。我在不被秒杀下控20到30增强牌。能击倒先斩杀，有爆险先查验或自救。';
  if(has('trick:')&&/双杯/.test(hand))strategy+='双饮只为特效牌或给梵留高酒。';
  if(choices.some(c=>c.cost))strategy+='花币要有明确收益，付费码后附短理由。';
  const header=strategy+'只回一个编号。';
  let menu=choices.map(x=>x.code+'='+x.labelZh).join(' ');
  if(menu.length>480)menu=choices.map(x=>x.code+'='+x.labelZh.slice(0,8)+(x.actionId.includes('@cup_')?seat(+x.actionId.split('@cup_')[1]):'')).join(' ');
  const fixed=[first,dd,advice?'估胜 '+advice:'',recent?tidy(recent,42):''].filter(Boolean).join('\n');
  const max=1200-header.length-menu.length-fixed.length;
  if(max<0)throw Error('本步动作过多，未截断选项');
  const text=[fixed,hand&&max>6?'手 '+hand.slice(0,max):'',menu].filter(Boolean).join('\n');
  return {text,input:header+'\n---\n'+text,choices};
}
export function pick(b:Brief,response:string){
  const m=/^(\d{1,2})(?:[.、，,：:。\s-]*([^\r\n]{0,55}))?$/.exec(response.normalize('NFKC').trim());
  const c=m&&b.choices.find(x=>x.code===m[1]);
  if(!c||c.cost>0&&!/[\u4e00-\u9fff]{2}/.test(m?.[2]??'')||!c.cost && m?.[2]&&!/^[。.]$/.test(m[2]))return;
  return c;
}
