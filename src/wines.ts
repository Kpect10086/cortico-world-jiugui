import type { Frame } from './bridge.ts';

export type Pair={wine:string;card:string};
// Public special-wine associations. Only for a name read from an opened detail or a bottle.
const associated=new Map([
  ['路西法苦艾酒','天堂地狱'],['贝尔芬格蜂蜜酒','错乱之钟'],['阿斯莫德杏仁酒','呕吐之吻'],
  ['撒旦伏特加','碎杯破局'],['玛门君度','恶魔的祝福'],['利维坦阿夸维特','重置一饮'],['别西卜波本','兴奋剂']
]);
export function expectedCard(wine:string){return associated.get(wine);}
const deckCard=/^(查验|冷静|错乱之钟|双杯双饮|恶魔的祝福|重置一饮|呕吐之吻|碎杯破局|兴奋剂|天堂地狱|恶魔之肝|烂醉)$/;
const validWine=/^(水|[\u4e00-\u9fff·]{1,13}(酒|伏特加|龙舌兰|君度|阿夸维特|波本|味美思|威士忌|白兰地|生命之水))$/;
function hand(frame:Frame){
  const raw=frame.lines?.find(l=>l.t.startsWith('按牌序 '));
  if(!raw)return;
  const names=raw.t.trim().split(/\s+/).slice(1).map(item=>item.replace(/锁?≥[?\d]+$/,''));
  if(names.length && names.length===frame.lines?.filter(l=>l.option&&l.t.startsWith('看牌')).length &&
    names.every(s=>deckCard.test(s)))return names;
}

// Only infer from a clean, uninterrupted single-cup draw. A check alone cannot establish rarity.
export function addedCard(before:readonly string[],after:readonly string[]){
  const delta=[...after];
  for(const name of before){
    const idx=delta.indexOf(name);if(idx<0)return;
    delta.splice(idx,1);
  }
  if(delta.length===1 && delta[0]==='查验')return '查验';
  if(delta.length===2 && delta.includes('查验'))return delta.find(s=>s!=='查验'&&deckCard.test(s));
}
export class PairBook {
  private counts=new Map<string,Map<string,number>>();
  add(pair?:Partial<Pair>){
    if(!pair || typeof pair.wine!=='string'||typeof pair.card!=='string'||!validWine.test(pair.wine)||!deckCard.test(pair.card))return;
    const map=this.counts.get(pair.wine)??new Map<string,number>();
    map.set(pair.card,(map.get(pair.card)??0)+1);
    this.counts.set(pair.wine,map);
  }
  lookup(wine:string){
    const match=this.counts.get(wine);
    const expected=expectedCard(wine);
    if(!match)return expected?'专属预计'+expected:'';
    const cards=[...match.keys()].filter(k=>k!=='查验');
    if(cards.length>1 || expected && cards.length && !cards.includes(expected))return '专属待核';
    if(!cards.length)return expected?'专属预计'+expected:'曾得查验';
    return '查验+'+cards[0]+'?×'+match.get(cards[0]);
  }
}
export class DrawTracker {
  private turn=0;
  private before?:string[];
  private pending?:{turn:number;wine:string;cards:string[]};
  private blocked=true;
  private invalid=false;
  observe(frame:Frame,kind:string,note:string):Pair|undefined {
    const raw=frame.lines?.map(l=>l.t).join('|')??'';
    if(kind==='梵诡' || /手牌上限|弃牌|额外抽牌|混沌诡计|随机酒诡卡/.test(raw)){
      this.pending=undefined;this.blocked=true;this.invalid=true;
    }
    if(kind==='搭配'){
      const t=Number(note.match(/TURN\s*(\d+)/i)?.[1]);
      if(!t || t!==this.turn){
        this.turn=t||0;this.before=undefined;this.blocked=this.invalid||!t;this.invalid=false;
        if(this.pending && this.pending.turn+1!==t)this.pending=undefined;
      }
    }
    if(kind!=='手牌')return;
    this.before=hand(frame);
    const event=this.pending;this.pending=undefined;
    if(!event||!this.before||this.blocked||event.turn+1!==this.turn)return;
    const card=addedCard(event.cards,this.before);
    if(card)return {wine:event.wine,card};
  }
  sent(frame:Frame,kind:string,label:string){
    if(label==='出这张牌'){
      if(!frame.lines?.some(l=>/^查验\s*Lv/i.test(l.t)) || !this.before?.includes('查验')){
        this.blocked=true;return;
      }
      this.before.splice(this.before.indexOf('查验'),1);
    }
    const i=['左杯','中杯','右杯'].indexOf(label);
    if(kind!=='选杯'||i<0)return;
    const cup=frame.cups?.[i];
    if(this.blocked || !this.before || this.pending || !cup?.detail || !cup.name ||
       cup.hidden || !validWine.test(cup.name)) this.pending=undefined;
    else this.pending={turn:this.turn,wine:cup.name,cards:[...this.before]};
    this.blocked=true;
  }
}
