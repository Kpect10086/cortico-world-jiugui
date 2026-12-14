import type {History,Scene} from './decision.ts';

// Only public facts for the running show's host. No action codes, image handles,
// untrusted dialogue, or guessed identities of unrevealed cups.
export class ShowNotes {
  private lastTurn?:string;
  private lastPoints='';
  private lastRule='';
  private lastCup='';
  private full=false;
  private prize=false;
  private wheel?:{seat:number;wanted:number};
  watchWheel(seat:number,wanted:number){
    if(seat>=0&&seat<3&&(wanted===9||wanted===-3))this.wheel={seat,wanted};
  }
  update(s:Scene,h:History){
    const score=h.note.match(/我(\d+)\/(\d+) 梵(\d+)\/(\d+)/);
    const points=score?.[0]??'';
    const turn=h.note.match(/TURN(\d+)/)?.[1];
    if(s.kind==='剧情' && s.moves.get('F')?.label==='推进满度对白' && !this.full && score && +score[3]===+score[4]){
      this.full=true;return points+'。梵已到上限，等结算确认。';
    }
    if(this.full && !this.prize && /女神碎片/.test(s.text)){
      this.prize=true;return '出现了女神碎片奖励。';
    }
    if(s.kind==='梵诡'){
      this.wheel=undefined;
      if(!h.rule || this.lastRule===h.rule)return;
      this.lastRule=h.rule;
      return '候选梵诡，'+h.rule.slice(0,65)+'。';
    }
    if(s.kind==='搭配'){
      this.wheel=undefined;
      if(!points || h.lowerRead || (turn && turn===this.lastTurn))return;
      if(points===this.lastPoints && (!turn || !this.lastTurn)){
        this.lastTurn??=turn;return;
      }
      this.lastTurn=turn;this.lastPoints=points;this.lastRule='';this.lastCup='';
      const vals=h.note.split('洗牌前 ')[1]?.split('/').map(v=>v.match(/(-?\d{1,2})度$/)?.[1]??'?');
      const pool=vals?.length===3?'，候选酒度'+vals.join('、'):'';
      return (turn?'第'+turn+'轮，':'')+points+pool+(h.delta?'。'+h.delta:'')+'。';
    }
    if(this.wheel && (s.kind==='手牌'||s.kind==='选项'||s.kind==='选杯')){
      const {seat,wanted}=this.wheel;
      const c=s.cups?.[seat];
      if(c && !c.hidden && !c.conflict && (c.value==='9'||c.value==='-3')){
        this.wheel=undefined;
        return '天堂地狱目标'+wanted+'度，'+['左','中','右'][seat]+'杯现读'+c.value+'度。';
      }
    }
    if(s.kind==='选杯'){
      const visible=s.cups?.slice(0,3).flatMap((c,i)=>{
        if(c.hidden||c.conflict||!c.value||! /^-?\d{1,2}$/.test(c.value))return [];
        const name=c.detail&&c.name&&/^[\u4e00-\u9fff·]{1,15}$/.test(c.name)?c.name:'';
        return [['左','中','右'][i]+c.value+'度'+name];
      })??[];
      const last=['呕吐之吻','双杯双饮','错乱之钟'].includes(h.card??'')?'已出'+h.card+'，':'';
      const body=last+(visible.length?'已查'+visible.join('、'):'三杯仍未知');
      if(this.lastCup===body || (!visible.length && !last))return;
      this.lastCup=body;
      return (h.lowerRead || !points?'分数待核':points)+'。'+body+'。';
    }
  }
}
