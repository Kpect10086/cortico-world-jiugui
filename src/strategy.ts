// 只给香草回合风险提示。洗牌前的瓶子不绑定杯位，实际增量还要看卡和梵诡。
export function ruleSummary(text:string){
  const effects:string[]=[];
  if(/(?:^|\|)终杯宣告(?:\||$)/.test(text) || /只能被超醉|终杯宣告/.test(text)&&/上限\+10/.test(text))effects.push('终杯须超上限+10，普通过线会恢复');
  if(/酒.卡将需要消耗硬币|诡计税/.test(text))effects.push('出牌扣币');
  const fog=text.match(/(?:使用酒.卡所需醉酒度|脑雾[^|]{0,18}醉酒度)\+(\d+)/);
  if(fog)effects.push('脑雾，门槛+'+fog[1]+'，以牌面为准');
  if(/只可使用1种|(?:^|\|)限制(?:本回合|\||$)/.test(text))effects.push('只可用一种牌');
  if(/全部变为3倍|(?:^|\|)三倍(?:获得|\||$)/.test(text))effects.push('酒度三倍');
  if(/末日决战/.test(text))effects.push('水与生命之水');
  if(/殊死一搏|候选酒瓶[^|]*度数5及以上/.test(text))effects.push('殊死一搏，酒池仅≥5度');
  if(/混沌.计|卡变为随机酒诡卡/.test(text))effects.push('混沌诡计，手牌随机重置，肝与烂醉除外');
  if(/双倍/.test(text)&&/硬币/.test(text))effects.push('双倍，核对本轮酒度和硬币');
  if(/恶魔谕令|梵的醉酒度会按所饮之酒的度数减少/.test(text))effects.push('恶魔谕令，梵饮酒会减醉');
  return effects.join('，');
}
export function riskText(note:string,text:string,freeReroll=false,changedCups=false,canReroll=true) {
  if(text.includes('呕吐之吻本轮上升量转给梵'))return '转移已出，选高正度';
  const m=text.match(/我(\d+)\/(\d+)/) ?? note.match(/我(\d+)\/(\d+)/);
  const reserve=/双[杯怀]双饮|选定2杯酒/.test(text)?'双饮仅拿特效牌或留超高度给梵':'';
  if(!m)return reserve;
  const n=Number(m[1]), cap=Number(m[2]);
  if(cap<=n || cap>999)return '';
  const room=cap-n-1;
  const values=changedCups?undefined:note.split('洗牌前 ')[1]?.split('/').map(s=>{
    const matched=s.match(/(-?\d+)度$/);
    return matched?Number(matched[1]):NaN;
  }).sort((a,b)=>b-a);
  const plan=n>30?'优先降回20–30':n<20 && room>=20-n?'可稳升至20–30':'控度留余量';
  const details=[plan+'，本轮总增量最多'+room];
  if(values?.length===3 && values.every(Number.isFinite)) {
    const twice=!!reserve && !/^手牌|^搭配/.test(text);
    const max=values[0]+(twice?values[1]:0);
    const min=values[2]+(twice?values[1]:0);
    if(twice)details.push('双饮不减半最多'+(max>0?'+':'')+max+(max>room?'会倒':''));
    else if(min>room)details.push(freeReroll?'原度全倒，无转移或减免先免费换酒':'原度全倒，先减免或转移');
    else if(max>room)details.push('原度最高+'+max+'会倒，优先查验');
    else if(n<20 && max<=room)details.push('原度最高'+(max>0?'+':'')+max);
  }
  if(room===0 && freeReroll && !details.some(t=>t.includes('免费换酒')))details.push('无余量，缺保命牌先免费换酒');
  if(room===0 && /^搭配/.test(text) && canReroll && !freeReroll && /换酒费[1-9]/.test(text))
    details.push('正度即倒，G付费随机换酒，未必有水');
  if(changedCups)details.push('杯已受牌影响，以当前杯面为准');
  if(/连饮|上升量/.test(text))details.push('算倍率，勿赌减免');
  if(reserve)details.push(reserve);
  if(/选杯|卡牌目标/.test(text)){
    const bad=[...text.matchAll(/([左中右])杯(-?\d+)度/g)].filter(m=>Number(m[2])>room).map(m=>m[1]);
    if(bad.length)details.push(bad.join('')+'自饮会倒');
  }
  if(/卡牌目标|选杯/.test(text) && /碎[杯怀]破局|砸碎/.test(text) && !text.includes('梵喝正度会回血'))details.push('砸低留高');
  return details.join('，');
}

export function doubleRisk(note:string,values:(string|undefined)[]){
  const n=note.match(/我(\d+)\/(\d+)/);
  if(!n || values.length!==3)return '';
  const free=Number(n[2])-Number(n[1])-1;
  const known=values.map((v,i)=>({amount:v&&/^-?\d+$/.test(v)?Number(v):NaN,seat:'左中右'[i]}))
    .filter(v=>Number.isFinite(v.amount)).sort((a,b)=>a.amount-b.amount);
  if(known.length!==3)return '';
  const cost=known[0].amount+known[1].amount;
  if(cost>free)return '最轻两杯也会倒，留牌';
  const last=known[2];
  if(last.amount>9 && last.amount>known[1].amount)return '可留'+last.seat+last.amount+'度给梵，自饮合计'+cost+'度';
  return '';
}
