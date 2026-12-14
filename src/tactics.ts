import type { Scene,History } from './decision.ts';
import { expectedCard } from './wines.ts';

type Cup={seat:string; id?:string; n:number; gift?:string};
const labels=['左','中','右'];
const sum=(cups:Cup[])=>cups.reduce((n,v)=>n+v.n,0);
const byAmount=(a:Cup,b:Cup)=>a.n-b.n;
function shown(s:Scene,h:History){
  const list:Cup[]=[];
  for(const [i,c] of (s.cups??[]).entries()){
    if(i>2||!c||c.hidden||c.conflict||!c.value||! /^-?\d{1,2}$/.test(c.value))continue;
    const seat=labels[i];
    const id=[...s.moves].find(([,action])=>action.label===seat+'杯')?.[0];
    list.push({seat,id,n:Number(c.value),gift:c.detail&&c.name&&h.pairs?.lookup(c.name)!=='专属待核'?expectedCard(c.name):undefined});
  }
  return list.sort(byAmount);
}
// The order on the pre-shuffle deal is useful only for a range, never a seat.
function pool(h:History,visible:Cup[]){
  if(visible.length===3)return visible.map(c=>c.n);
  if(h.changedCups)return;
  const before=h.note.split('洗牌前 ')[1]?.split('/').map(item=>item.match(/(-?\d{1,2})度$/)?.[1]);
  if(!before || before.length!==3 || before.some(t=>t===undefined))return;
  const vals=before.map(Number).sort((a,b)=>a-b);
  const pending=[...vals];
  for(const c of visible){
    const j=pending.indexOf(c.n);
    if(j<0)return;
    pending.splice(j,1);
  }
  return vals;
}
function ruleChoice(s:Scene,h:History){
  const me=s.text.match(/我(\d+)\/(\d+)/);
  const opp=s.text.match(/梵(\d+)\/(\d+)/);
  const accept=[...s.moves].find(([,m])=>m.label==='接受')?.[0];
  const g=s.moves.get('G'), price=g?.cost;
  const last=h.previousDeal;
  const known=me && +me[1]<+me[2] && opp && +opp[1]<+opp[2];
  const mine=known?+me![2]-+me![1]:last?last.cap-last.self:undefined;
  const theirs=known?+opp![2]-+opp![1]:last?.opponent!=null && last.limit?last.limit-last.opponent:undefined;
  const urgent=mine!==undefined && mine<=6 || theirs!==undefined && theirs<=15;
  if(!g)return s.moves.has('P') && /余额\?|更改费\?/.test(s.text)?'P先核实余额和规则费':'';
  const rule=h.rule??'';
  if(accept && price && !urgent){
    if(h.ruleSpend)return accept+'接受，已经付过一次，留币防下轮';
    if(theirs!==undefined && theirs>15 && rule.includes('超上限+10') && !rule.includes('梵饮酒会减醉'))
      return accept+'接受，梵尚未接近上限，暂不为终杯付费';
    if(!known && s.moves.has('P'))return 'P先复查被遮的分数，不凭残字花币';
    if(!known && !last)return accept+'接受，未确认紧迫风险，留币';
  }
  if(accept && price && h.ruleSpend && !known)
    return accept+'接受，余额有限，不凭上轮分数连付';
  if(accept && price && h.ruleSpend && (h.rerolls??0)>=2)
    return accept+'接受，不连续三次付费';
  if(accept && mine!==undefined && mine>6 && rule.includes('水与生命之水') && rule.includes('梵饮酒会减醉'))
    return accept+'接受，可给梵留水，别给她留烈酒';
  const why=rule.includes('梵饮酒会减醉')?'正度让梵回血':
    rule.includes('超上限+10')?'普通过线会回血':
    rule.includes('门槛+')?'抬高出牌门槛':
    rule.includes('只可用一种牌')?'会截断连招':'';
  if(!why)return '';
  const name=['恶魔谕令','终杯宣告','脑雾','限制','只可使用','只能被超醉','醉酒度会按'].find(t=>s.text.includes(t));
  if(!name)return '';
  const code=s.moves.get('G')?.cost?'G'+name+'不利':'G';
  return why+'，考虑重抽。选重抽只答'+code;
}
function dealChoice(s:Scene,h:History,room:number,need:number,vals?:number[]){
  const g=s.moves.get('G'),peek=h.peek??'';
  if(!vals && s.moves.has('P'))return 'P免费补读后再定，先不花币';
  if(!vals)return '';
  const [low,mid,high]=vals;
  const kiss=/呕吐之吻(?:\d|MAX)(?!锁)/.test(peek);
  const rescue=/(冷静|碎杯破局|恶魔之肝|兴奋剂|天堂地狱)(?:\d|MAX)(?!锁)/.test(peek);
  if(kiss && low>=0 && low+mid>=need)return 'K后转移，按两杯最低+'+(low+mid)+'已够，留好吻';
  if(g?.cost && room>=high && low<=1 && high>=5 && !h.rule?.includes('梵饮酒会减醉'))
    return 'K保留高低搭配，不为同档酒花币';
  if(h.rule?.includes('酒池仅≥5度')&&room<5)return '换酒仍≥5，须靠转移、免饮或减免';
  if(g && g.cost===0){
    if(low>room && !rescue && !(kiss&&high+mid>=need))return 'G免费换，当前原度全倒';
    if(high<=1 && room<6 && high<need && need!==Infinity && !rescue)
      return 'G免费找能压梵的高杯，这组全低且余量少';
    if(kiss && high+mid>=need && low+mid<need && room===0)
      return 'G免费争取三高，K则先查再转移，最差还差'+(need-low-mid);
    if(low>=5 && low+5>room && !rescue && !kiss && high<need)
      return 'G免费找高低混搭，别把下轮逼到绝境';
  }
  if(low>room && !rescue && !kiss && g?.cost && room>0 && !h.rule?.includes('酒池仅≥5度'))
    return '要换低度可答G原度全倒需低度';
  if(room===0 && low>0 && !rescue && !kiss)return '普通池换成1度也会倒，别反复付费赌水';
  if(kiss && high+mid<need && room<6 && rescue)return '吻接最高两杯也不够，保留其他救命牌';
  return '';
}
function target(s:Scene,h:History,cups:Cup[],need:number){
  const prior=h.beforeTarget;
  const saved:string[]=[];
  if(prior && prior.card===h.card && prior.deal===h.note){
    for(const [i,raw] of prior.values.entries()){
      if(!raw || !/^-?\d{1,2}$/.test(raw))continue;
      const current=s.cups?.[i];
      if(current?.conflict || current&&!current.hidden&&current.value&&current.value!==raw)
        return labels[i]+'杯两次读数不符，不按旧值算';
      if(current?.value && !current.hidden)continue;
      const id=[...s.moves].find(([,m])=>m.label===labels[i]+'杯')?.[0];
      if(!id)continue;
      saved.push(labels[i]+raw);
      cups.push({seat:labels[i],id,n:Number(raw)});
    }
  }
  const note=saved.length?'出牌前已见'+saved.join('/')+'度，':'';
  const choices=cups.filter(c=>c.id).sort(byAmount);
  if(!choices.length || h.card==='查验')return '';
  const low=choices[0],high=choices.at(-1)!;
  if(h.card==='恶魔的祝福' && prior?.original && prior.card===h.card && prior.deal===h.note){
    const raw=pool({...h,changedCups:false},choices);
    if(raw && high.n<raw[2] && choices.length<3)
      return note+'原池另有'+raw[2]+'度，别翻已查的低杯';
  }
  if(h.card==='恶魔的祝福' && high.n>0 && high.n<99)
    return note+high.id+'加倍已知最高'+high.seat+high.n+'，给梵或用吻转移';
  if(h.card==='碎杯破局' && choices.length===3){
    if(h.rule?.includes('梵饮酒会减醉'))return note+high.id+'砸高，少给梵回血';
    return note+low.id+'砸'+low.seat+'，留'+choices[1].n+'和'+high.n+(choices[1].n>=need?'，两杯都够':'');
  }
  if(h.card==='碎杯破局' && prior?.original && prior.card===h.card && prior.deal===h.note && !h.rule?.includes('梵饮酒会减醉')){
    const vals=pool({...h,changedCups:false},choices);
    if(vals && low.n===vals[0])return note+low.id+'砸已知最低杯';
    if(vals && high.n===vals[2] && vals[0]<vals[2])return note+'保留'+high.seat+'杯，砸其他低杯';
  }
  return note.slice(0,-1);
}
// Only the selected cup changed. Keep the other two as an unordered range.
// Require a fresh reading on the changed seat, and reject any conflicting evidence.
function untouched(s:Scene,h:History,visible:Cup[]){
  const change=h.changedOne;
  if(!change || !h.changedCups || h.doubleFirst || s.cups?.length!==3 ||
     s.cups.some(c=>c.conflict) || h.note.split('洗牌前 ')[1]!==change.pool)return;
  const rest=pool({...h,changedCups:false},[]);
  const altered=visible.find(c=>c.seat===labels[change.seat]);
  if(!rest || !altered || altered.n<=rest[2])return;
  if(change.old){
    if(!/^-?\d{1,2}$/.test(change.old))return;
    const i=rest.indexOf(+change.old);
    if(i<0)return;
    rest.splice(i,1);
  }
  for(const c of visible){
    if(c===altered)continue;
    const i=rest.indexOf(c.n);
    if(i<0)return;
    rest.splice(i,1);
  }
  if(!rest.length)return;
  return {altered,max:rest.at(-1)!};
}
function drinking(s:Scene,h:History,visible:Cup[],me:number,room:number,need:number){
  const cups=visible.filter(c=>c.id);
  if(s.moves.has('P') && (s.cups?.some(c=>!c.hidden&&c.conflict)||!cups.length))return 'P复查杯面，冲突读数不作选择依据';
  if(!cups.length)return '';
  const high=cups.at(-1)!;
  if(h.card==='呕吐之吻')return high.n>0?high.id+'转移已知最高'+high.n+'度'+(high.n>=need?'，单转已够':''):'';
  const reverse=h.rule?.includes('梵饮酒会减醉');
  if(h.card==='双杯双饮'){
    const first=h.doubleFirst;
    if(first && first.amount!==undefined && cups.length===2){
      const total=first.amount+cups[0].n;
      return cups[0].id+'两杯共'+total+'，留'+high.n+'给梵'+(first.me+total>=first.cap?'，不减免会倒':'');
    }
    if(cups.length===3){
      const amt=sum(cups)-high.n;
      return cups[0].id+'先喝低杯，最轻两杯共'+amt+(amt>room?'，不减免会倒':'，留'+high.n+'给梵');
    }
    return '';
  }
  const safe=cups.filter(c=>c.n<=room);
  if(!reverse && cups.length<3 && !safe.some(c=>c!==high) && h.card!=='错乱之钟'){
    const hold=untouched(s,h,cups);
    const other=[...s.moves].find(([,m])=>/^[左中右]杯$/.test(m.label) &&
      s.cups?.[labels.indexOf(m.label[0])]?.hidden);
    if(hold && other && hold.max<=room)
      return other[0]+'选未改杯，按原池最多'+hold.max+'度，留'+hold.altered.seat+hold.altered.n+'给梵';
  }
  if(!safe.length)return cups.length===3?'未计减免，三杯均危险':'已知杯原度均危险，未查杯仍未知';
  const score=(c:Cup)=>{
    const rest=cups.filter(v=>v!==c),after=me+c.n;
    const wins=!reverse && cups.length===3 && rest.every(v=>v.n>=need);
    const reserve=after>30?(after-30)*6:after<20?(20-after)*2:0;
    const perk=c.gift==='呕吐之吻'&&room-c.n<=4?16:c.gift?7:0;
    const pressure=reverse?c.n:-c.n;
    return (wins?500:0)+perk+pressure-reserve;
  };
  const best=safe.sort((a,b)=>score(b)-score(a))[0];
  const rest=cups.filter(c=>c!==best);
  const end=cups.length===3 && !reverse && rest.every(c=>c.n>=need);
  const effect=end?'，余两杯都够':best.gift?'，可拿'+best.gift:'';
  return best.id+'选'+best.seat+'按杯面到'+(me+best.n)+effect;
}

function play(s:Scene,h:History,cups:Cup[],me:number,cap:number,need:number,vals?:number[]){
  const moves=[...s.moves];
  const id=(name:string)=>moves.find(([,m])=>m.intent && m.label==='预选'+name)?.[0];
  const normal=moves.find(([,m])=>m.label==='对决')?.[0];
  const check=id('查验'),boost=id('恶魔的祝福'),kiss=id('呕吐之吻'),ice=id('冷静'),smash=id('碎杯破局');
  const two=id('双杯双饮'),bell=id('错乱之钟'),liver=id('兴奋剂'),coin=id('天堂地狱');
  const room=cap-me-1;
  const high=cups.at(-1),all=cups.length===3;
  const reverse=h.rule?.includes('梵饮酒会减醉');
  const canWin=Number.isFinite(need)&&!reverse;
  const finish=vals && canWin && vals[0]>=0 && vals[0]+vals[1]>=need;
  const pressure=vals && canWin && vals[2]+vals[1]>=need;
  if(kiss && canWin && high && high.n>=need)
    return kiss+'吻转移'+high.seat+high.n+'已够，勿先冷静降级';
  if(all && canWin){
    const [a,b,c]=cups;
    if(normal && a.n<=room && b.n>=need)return normal+'对决喝'+a.seat+'，剩下两杯都够';
    if(smash && b.n>=need)return smash+'碎杯砸'+a.seat+'，免喝且剩下都够';
    if(two && a.n+b.n<=room && c.n>=need)
      return two+'双饮'+a.seat+b.seat+'共'+(a.n+b.n)+'，留'+c.seat+c.n+'够结束';
    if(boost && c.n>0 && c.n<need && c.n<99 && (kiss||two&&a.n+b.n<=room||bell&&a.n<=room)){
      const mult=s.moves.get(boost)?.effect?.match(/×(\d+)/)?.[1];
      if(mult && c.n*Number(mult)>=need)return boost+'祝福'+c.seat+'到'+Math.min(99,c.n*Number(mult))+'，够后再收尾';
    }
  }
  if(kiss && finish)return kiss+'出吻，自己不涨，'+(vals![0]>=need?'单转最低+'+vals![0]:'转移加梵自饮最低+'+(vals![0]+vals![1]))+'够结束，勿先降度';
  if(boost && high && high.n<need && high.n>0 && !reverse && !all){
    const kept=untouched(s,h,cups);
    const times=s.moves.get(boost)?.effect?.match(/×(\d+)/)?.[1];
    if(kept && times && kept.max<=room && high.n*Number(times)>=need)
      return boost+'祝福'+high.seat+'到'+Math.min(99,high.n*Number(times))+'，未改杯最多'+kept.max+'度，仍要让梵喝到高杯';
  }
  if(smash && kiss && room<5 && !canWin)return smash+'碎杯免喝，保留吻，梵的击倒条件未确认';
  if(smash && kiss && room<5 && !pressure && vals && canWin && !reverse)
    return smash+'碎杯免喝，吻最多+'+(vals[2]+vals[1])+'不够且洗掉后手';
  if(!all && check && (boost || bell || two || kiss&&pressure) &&
    (!vals || vals[2]!==vals[0]) && !h.rule?.includes('只可用一种牌'))
    return check+'先查高低，再决定加倍或收尾';
  if(ice && me>=30 && (!coin || room<3)){
    const minus=s.moves.get(ice)?.effect?.match(/降(\d+)/)?.[1];
    if(!minus||!vals||me-Number(minus)+vals[0]<cap-1)
      return ice+'冷静'+(minus?'到'+(me-Number(minus)):'降度')+'，上限也降，出完重算盘面';
  }
  if(smash && (room<5 || me>=30) && !finish)
    return smash+'碎杯免喝，保住手牌'+(kiss?'，吻会洗掉后手':'');
  if(kiss && room<5 && (pressure || !vals || vals[0]>room))
    return kiss+'转移救命，选高杯'+(!finish?'，下轮可能缺解牌':'');
  if(liver && me>=24 && !all && !h.lastEffect?.includes('兴奋剂'))
    return liver+'兴奋剂争取减免，先看实际拿到的肝';
  if(coin && room<5)return coin+'天堂地狱争取水，出后核实效果';
  if(check && !all && !h.rule?.includes('只可用一种牌') &&
     (!cups.length || !cups.some(c=>c.n<=room) || boost || two || bell) &&
     (!vals || vals[0]!==vals[2] || !h.rule?.includes('出牌扣币')))
    return check+'查未知杯，避免盲饮';
  if(boost && !reverse && high && vals && !all && high.n<vals[2] && high.n<=room && vals[1]===vals[2])
    return boost+'祝福未查杯，原池除已查低杯外均为'+vals[2]+'度，低杯自留';
  if(boost && high && high.n>0 && high.n<99 && !reverse && (!vals || high.n>=vals[2]) &&
      (kiss || cups.some(c=>c!==high && c.n<=room) || smash) && (high.n<need||!canWin))
    return boost+'放大'+high.seat+high.n+'，留给梵';
  if(smash && vals && vals[0]>room)return smash+'碎杯免喝，保命';
  if(all && bell && !reverse && cups[0].n<=room && sum(cups)-cups[0].n>=need)
    return bell+'钟成功时喝'+cups[0].seat+'，余两杯合计够，注意失败率';
  if(normal && two && !h.lastEffect?.includes('呕吐之吻') && (!vals || vals[0]<=room)) {
    if(!all || !high || high.n<10 || !vals || vals[0]+vals[1]>room || reverse)
      return normal+'单饮，不盲双杯或赌减半';
    return two+'双饮低杯留'+high.n+'给梵，先核对两杯合计';
  }
  return '';
}

export function plan(s:Scene,h:History){
  if(s.kind==='梵诡')return ruleChoice(s,h);
  if(!['搭配','手牌','指定目标','选杯'].includes(s.kind))return '';
  const a=h.note.match(/我(\d+)\/(\d+)/);
  if(!a || +a[1]>=+a[2] || +a[2]>999)return '';
  const me=+a[1],cap=+a[2],room=cap-me-1;
  const b=h.note.match(/梵(\d+)\/(\d+)/);
  const need=b && +b[2]>+b[1] && !h.rule?.includes('梵饮酒会减醉')?
    +b[2]-+b[1]+(h.rule?.includes('超上限+10')?10:0):Infinity;
  const cups=shown(s,h),vals=pool(h,cups);
  if(h.resets && s.kind==='手牌' && h.rule?.includes('只可用一种牌') && vals && vals[2]<=room){
    const choices=[...s.moves];
    const duel=choices.find(([,m])=>m.label==='对决')?.[0];
    if(duel && s.text.includes('重置一饮') && s.text.includes('不可用') && !choices.some(([,m])=>m.intent && m.label!=='预选重置一饮'))
      return duel+'对决，重复重置不会解除限制，保留现有手牌';
  }
  if(s.kind==='搭配')return dealChoice(s,h,room,need,vals);
  if(s.kind==='指定目标')return target(s,h,cups,need);
  if(s.kind==='选杯')return drinking(s,h,cups,me,room,need);
  return play(s,h,cups,me,cap,need,vals);
}
