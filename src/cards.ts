import type {Frame} from './bridge.ts';

const known=/^(查验|双杯双饮|冷静|碎杯破局|天堂地狱|呕吐之吻|错乱之钟|恶魔的祝福|重置一饮|兴奋剂|恶魔之肝)$/;
type Card={name:string; level:string; need:string; fee:number; effect:string; speed:string; locked:boolean};
export function readCard(raw:string):Card|undefined {
  const text=raw.normalize('NFKC').replace(/\s/g,'');
  const title=text.match(/(?:^|\|)([\u4e00-\u9fff]{2,7})Lv\.?([1-9]|MAX)(?=\||$)/i);
  if(!title || !known.test(title[1]))return;
  const name=title[1],level=title[2].toUpperCase();
  const need=text.match(/要求:(\d{1,3})(?!\d)/)?.[1]??'?';
  const fee=Number(text.match(/出牌费用(\d{1,3})(?!\d)/)?.[1]??0);
  const pct=text.match(/(\d{1,3}%)/)?.[1]??'';
  const speed=name==='天堂地狱'?(text.match(/速度降至(\d{1,3}%)/)?.[1]??''):'';
  const amount=text.match(/自身醉酒度[.一−-](\d+)/)?.[1];
  const guard=text.match(/上升量[.一−-](\d{1,2})/)?.[1];
  const expires=text.match(/(\d{1,2})回合后消失/)?.[1];
  const left=text.match(/下次抽牌后手牌仅剩(\d+)张查验/)?.[1];
  const effects:Record<string,string>={
    '天堂地狱':speed?'转速'+speed:'择水或烈酒',
    '双杯双饮':'两杯'+(pct?pct+'减半':''),
    '查验':pct?'额外'+pct:'揭杯',
    '恶魔的祝福':'酒度×'+(text.match(/(\d+)倍/)?.[1]??'?'),
    '呕吐之吻':'转移即饮'+(left?'下轮仅查验×'+left:/清空/.test(text)?'清手牌':''),
    '冷静':amount?'降'+amount+'减上限':'降度减上限',
    '碎杯破局':'破杯免喝'+(pct?pct+'补查':''),
    '错乱之钟':'梵喝两杯'+(pct?'失败'+pct:''),
    '重置一饮':'换手牌'+(pct?pct+'补查':''),
    '兴奋剂':'取恶魔之肝'+(guard?'减'+guard:''),
    '恶魔之肝':'饮酒少升'+(guard??'?')+(expires?'余'+expires+'轮':''),
  };
  return {name,level,need,fee,effect:effects[name],speed,locked:/无法使用|醉酒度未满足|不可使用|锁≥/.test(text)};
}
export function summarizePeek(items:string[]){
  const counts=new Map<string,number>();
  for(const raw of items.slice(0,8)){
    const card=readCard(raw);
    const value=card?card.name+card.level+(card.locked?'锁'+(card.need==='?'?'':'≥'+card.need):
      card.speed?'速'+card.speed:card.name==='查验'||card.name==='冷静'&&!/降\d/.test(card.effect)?'':card.effect)+(card.fee?'费'+card.fee:''):
      (raw.match(/^([\u4e00-\u9fff]{2,7})锁?≥/)?.[1]??'?');
    counts.set(value,(counts.get(value)??0)+1);
  }
  const hand=[...counts].map(([s,n])=>s+(n>1?'×'+n:'')).join(' ');
  return hand.length>135?hand.slice(0,134)+'…':hand;
}
export function confirmed(frame:Frame, wanted:string){
  const card=readCard(frame.lines?.map(l=>l.t).join('|')??'');
  return !!card && !card.locked && signature(card)===wanted;
}
export function signature(c:Card){
  return [c.name,c.level,c.need,c.fee,c.effect].join('/');
}
export function handPlan(data:string,title:string,note:string,rule:string,doubleUnsafe:boolean){
  const card=readCard(data);
  if(!card || !title.startsWith(card.name))return;
  const stats=note.match(/我(\d+)\/(\d+)/);
  const locked=card.locked || title.includes('锁') || (!!stats && card.need!=='?' && Number(stats[1])<Number(card.need));
  const limit=doubleUnsafe && card.name==='双杯双饮';
  const safe=!locked && !limit && card.need!=='?' && title.endsWith('≥'+card.need) &&
    (!rule.includes('出牌扣币')||card.fee>0) && (card.name!=='天堂地狱'||card.level==='1'||!!card.speed);
  const summary=card.name+card.level+(locked?'锁≥'+card.need:limit?'两杯会倒':card.effect)+(card.fee?'费'+card.fee:'');
  return {name:card.name,effect:card.effect,locked:locked||limit,summary,intent:safe?signature(card):undefined};
}
