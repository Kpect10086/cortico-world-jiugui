import type { History,Scene } from './decision.ts';

// Short, current-turn facts. No assignment of hidden cups from the order of the bottles.
export type RoundReadings={
  opening?:boolean;
  previousDeal?:{self:number;cap:number;opponent?:number;limit?:number};
  ruleSpend?:number;
  resets?:number;
  cooled?:boolean;
  lowerRead?:string;
  changedOne?:{seat:number;old?:string;pool:string};
  lastHand?:string[];
  beforeTarget?:{card:string;deal:string;values:(string|undefined)[];original:boolean};
  doubleFirst?:{me:number;cap:number;amount?:number};
  baseline?:{turn:number;self:number;opponent:number};
  delta?:string;
  lastEffect?:string;
  statusRequested?:boolean;
  statusInfo?:string;
  paid?:number;
  changedCups?:boolean;
  readAgain?:boolean;
  coinBalance?:string;
};
export function acceptDeal(h:History){
  const last=h.note.match(/我(\d+)\/(\d+) 梵([?\d]+)\/([?\d]+)/);
  h.previousDeal=last&&+last[1]<+last[2]?{self:+last[1],cap:+last[2],
    opponent:last[3]==='?'?undefined:+last[3],limit:last[4]==='?'?undefined:+last[4]}:undefined;
  h.ruleSpend=undefined;
  const m=h.note.match(/TURN(\d+) 我(\d+)\/(\d+) 梵(\d+)\/(\d+)/i);
  h.baseline=m&&+m[2]<+m[3]&&+m[4]<+m[5]?{turn:+m[1],self:+m[2],opponent:+m[4]}:undefined;
}
const signed=(value:number)=>value>0?'+'+value:String(value);
export function observeDeal(h:History){
  h.beforeTarget=undefined;h.lastHand=undefined;h.resets=0;h.cooled=false;
  h.lowerRead=undefined;h.changedOne=undefined;
  const m=h.note.match(/TURN(\d+) 我(\d+)\/(\d+) 梵(\d+)\/(\d+)/i);
  const old=h.baseline;
  h.delta=m&&old&&+m[1]===old.turn+1&&+m[2]<+m[3]&&+m[4]<+m[5]?
    '上轮净变 我'+signed(+m[2]-old.self)+' 梵'+signed(+m[4]-old.opponent):undefined;
  h.lastEffect=undefined;h.changedCups=false;h.statusInfo=undefined;h.paid=undefined;h.doubleFirst=undefined;
}

export function boardInfo(s:Scene,h:History){
  const isDeal=s.kind==='搭配', isHand=s.kind==='手牌', isCup=s.kind==='选杯', rule=s.kind==='梵诡';
  const detail=s.text.includes('出这张牌');
  if(s.text.includes('弃牌必选') && h.lastHand){
    const repeated=[...new Set(h.lastHand.filter((v,i,a)=>v!=='?' && a.indexOf(v)!==i))];
    return repeated.length?'抽牌前重复 '+repeated.join('/')+'，可翻牌找重复项，保留唯一解牌':'';
  }
  if(!isDeal&&!isHand&&!isCup&&!rule&&!detail&&s.kind!=='指定目标')return '';
  const facts:string[]=[];
  if(h.lowerRead && !rule)facts.push('新读'+h.lowerRead+'待核，余量按较高值');
  if(h.resets && (isHand||detail))facts.push('本轮已用重置一饮'+h.resets+'次');
  if(rule && h.ruleSpend)facts.push('本次已提交改规则费'+h.ruleSpend);
  if(rule && h.previousDeal && /我[?\d]+\/\?|梵\?|梵\d+\/\?/.test(s.text)){
    const p=h.previousDeal;
    facts.push('弹窗遮分，上次选酒时我'+p.self+'/'+p.cap+' 梵'+(p.opponent??'?')+'/'+(p.limit??'?'));
  }
  if(detail && h.lastHand?.length && h.lastHand.length>1)
    facts.push('刚见 '+[...new Set(h.lastHand)].join('/')+'，可翻牌核实');
  const source=rule?s.text:h.note, opponent=source.match(/梵(\d+)\/(\d+)/), me=source.match(/我(\d+)\/(\d+)/);
  if(opponent && +opponent[1]<+opponent[2] && (rule||isDeal||isHand)){
    const left=+opponent[2]-+opponent[1];
    if(h.rule?.includes('超上限+10'))facts.push('梵需至少再+'+(left+10)+'，只过线会回落');
    else if(!h.rule?.includes('梵饮酒会减醉'))facts.push('梵差'+left+'到上限');
  }
  if(isDeal && h.delta)facts.push(h.delta);
  if(h.rule?.includes('梵饮酒会减醉') && rule)facts.push('梵喝正度会降醉');
  if(h.rule?.includes('酒池仅≥5度') && me && +me[2]>+me[1] && +me[2]-+me[1]<=5){
    if(rule)facts.push('原度均致倒，改规则要趁现在');
    if(isDeal)facts.push('换酒也无法低于5度');
  }
  const cost=s.moves.get('G')?.cost;
  const balance=s.text.match(/余额(\d+)/);
  if(cost && balance && +balance[1]>=cost)facts.push('G后余'+(+balance[1]-cost));
  if(isDeal && h.peek && !h.peek.includes('…') && /^查验[0-9MAX锁≥×?]+$/.test(h.peek))
    facts.push('只见查验，能辨杯不能降度');
  if(s.moves.has('H'))facts.push('H查持牌');
  if(s.moves.has('P'))facts.push('P原地复查，不换酒');
  if(s.moves.has('I'))facts.push('I查状态');
  const look=[...s.moves].find(([,m])=>m.intent);
  if(isHand && look)facts.push('V'+look[0]+'只看'+look[0]+'号牌详效，其他同理');
  if((isHand||detail) && /出查验|查验Lv/.test(s.text) && /[左中右]\?|三杯未知/.test(s.text))facts.push('查验揭度，选杯自动查酒名');
  if((isHand||detail) && /出(双杯双饮|呕吐之吻|错乱之钟|碎杯破局)|立即进入选杯/.test(s.text))facts.push('即饮或碎杯放最后');
  if((isHand||detail) && /费\d+|出牌费用/.test(s.text) && h.coinBalance && h.coinBalance!=='?')
    facts.push('搭配时余额'+h.coinBalance+(h.paid?'，已提交牌费'+h.paid:''));
  if(!isDeal&&!rule && h.lastEffect)facts.push(h.lastEffect);
  if(!isDeal&&!rule && h.statusInfo && !/^我[?\d]+\/[?\d]+梵[?\d]+\/[?\d]+$/.test(h.statusInfo))facts.push('状态页 '+h.statusInfo);
  if((isCup||isHand||detail) && me && +me[1]<+me[2] && !h.lastEffect && !/呕吐之吻本轮上升量|双杯双饮按两杯合计/.test(s.text)){
    const vals=[...s.text.matchAll(/([左中右])杯?(-?\d+)度/g)];
    if(vals.length)facts.push('按杯面单饮后'+vals.map(m=>m[1]+(+me[1]+Number(m[2]))).join('/'));
  }
  if(isDeal && me && +me[2]>+me[1]){
    const amounts=h.note.split('洗牌前 ')[1]?.split('/').map(v=>v.match(/(-?\d+)度$/)?.[1]);
    const room=+me[2]-+me[1]-1;
    if(amounts?.length===3 && amounts.every(v=>v!==undefined)){
      const safe=amounts.filter(v=>Number(v)<=room).length;
      if(safe<3)facts.push('原度能喝'+safe+'/3'+(safe===0?'，K后不能换酒':h.peek?.includes('查验')?'，查验定位':''));
    }else if(amounts?.length===3 && amounts.some(v=>v===undefined) &&
      !amounts.some(v=>v!==undefined&&Number(v)<=room)){
      facts.push('未证实有安全杯，?不等于水');
    }
  }
  return facts.join(' · ');
}
