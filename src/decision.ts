import type { Command, Frame, Line } from './bridge.ts';
import { riskText, doubleRisk, ruleSummary } from './strategy.ts';
import type { PairBook } from './wines.ts';
import { handPlan,summarizePeek } from './cards.ts';
import { observeDeal,boardInfo,type RoundReadings } from './board-info.ts';
import { plan } from './tactics.ts';

export const RULES = [
  '先保命再让梵满。醉高牌强，控20–30。连出先查再即饮，瓶序≠杯位。双杯仅拿特效或留超高度。',
  '参考试算，只答可用码。K定酒，G换酒或改梵诡，付费附本屏短理由。?未知。F确认B返回T等X终止整局接手。勿购物续局。'
].join('\n');

type Action = Pick<Command,'key'|'ms'|'index'> & { label: string; cost?: number; why?: string; intent?:string; effect?:string };
export type Scene = { kind: string; text: string; moves: Map<string,Action>; halt?: string; cups?:Frame['cups'] };
export type History = RoundReadings & { pairs?:PairBook; rerolls?: number; handChecked?:boolean; peek?:string; canDismiss?:boolean; rule?:string; mode: 'explore'|'table'; recent: string[]; started: boolean; note: string; deckSize?:number; card?:string; viewSteps?:number; checked?:boolean[]; stillFrames?:number };
export const newHistory = ():History => ({mode:'explore',recent:[],started:false,note:''});
export function checkValues(frame:Frame,prior?:Array<string|undefined>){
  frame.cups?.forEach((cup,i)=>{
    if(cup.hidden||!cup.value)return;
    const old=prior?.[i],repeat=cup.again;
    if(!old && !repeat || old===cup.value)return;
    if(repeat===old && old){cup.value=old;return;}
    if(repeat===cup.value)return;
    const estimates=[...new Set([cup.value,repeat,old].filter((s):s is string=>!!s && /^-?\d{1,2}$/.test(s)))];
    if(estimates.length>1){
      cup.conflict=estimates.join('或');
      cup.value=undefined;
    }
  });
}
const irrelevant = /FPS|discord|twitter|alliancearts|问题反馈|制作人员|直播相关|版本号|^E[S5].?$|^[a-z]+$/i;
const unsafe = /删除|刪除|清除存|覆盖|覆写|重置存|清空数据|抹去|初始化|无法恢复|无法撤销|不可撤|丢失.*进度|购买|支付|前往商店|确定退出|放弃本|返回标[题題]|回到标[题題]|结束游戏|退出对局/;
const end = /游戏结束|GAME\s*OVER|你赢了|你输了|你败了|胜利|敗北|败北|战败|挑战成功|本局结束|平局|再来一局|重新挑战|再次挑战|VICTORY|DEFEAT|YOU(?:WIN|LOSE)|本次获得|胜负已分/i;
const battle = /选吧|查看状态|TURN|回合|第.{1,3}手|酒诡|梵诡|干杯|就是它了|更改|选杯|洗牌|手牌|使用卡|挑选一杯|请选.{0,3}酒|喝下去|醉酒度|挑战加|干一杯|轮次|选一杯|选择酒|查看卡|来一杯|饮用|出牌/;
const click = /^(查看状态|确认|出牌|查看效果|选好了|饮用|喝下去|请喝|决定|喝|继续喝|就这杯|喝下|就它了|确定了|使用卡牌|不出牌|跳过演出|查看酒诡卡|开始对决|对决|拼酒|开始拼酒|决斗|挑战|对战|就是它了[!！]?|更改.{0,7}|查看手牌|选杯|选择酒杯|干杯[!！]?|不用|使用|发动|不使用|继续|确定|取消|跳过|接受|同意|好的|是|否|返回|直接选杯|开始对战|开始游戏|喝酒|进入对决|开始挑战|来一局|喝一杯|下一个|继续游戏|新游戏|下一步)$/;

function useful(l: Line) {
  const t=l.t;
  if (l.y<18 || l.h>75 || irrelevant.test(t) || /[囗丨]{2}|^[1Il0《》【】.,！、，〕〗“”\[\]]{4,}/.test(t)) return false;
  if (/^\+?\d{1,3}(?:[.%/×x+\-]\d{0,3})?$/i.test(t)) return l.h<=52;
  return /[\u4e00-\u9fff]{2}|[\d/]{1,4}[杯轮级度张]|^([是否梵我你]|[+\-]\d+)$/.test(t) || /WIN|LOSE|VICTORY|DEFEAT|GAMEOVER|ROUND|TURN|OVERKILL/i.test(t);
}

function cupLabel(frame:Frame,i:number,book?:PairBook) {
  const cup=frame.cups?.[i];
  if(!cup || cup.hidden) return '?';
  const value=cup.conflict?'度数待核('+cup.conflict+')':cup.value && /^-?[0-9]{1,3}$/.test(cup.value)?cup.value+'度':'?';
  const name=cup.detail?(cup.name||'').slice(0,16):'';
  const gain=name && book?.lookup(name);
  return value+(name||'种类?')+(name&&cup.effect?'('+cup.effect.slice(0,32)+')':'')+(gain?'〔'+gain+'〕':'');
}
function refreshScore(all:string,hist:History){
  const stats=all.match(/我(\d+)\/(\d+)梵([?\d]+)\/([?\d]+)/);
  if(!stats || +stats[2]<=+stats[1] || +stats[2]>999 || /手牌上限/.test(all))return;
  const prior=hist.note.match(/我(\d+)\/(\d+) 梵([?\d]+)\/([?\d]+)/);
  // No drink yet. A lower OCR reading with an unchanged cap cannot buy extra room.
  if(prior && +stats[2]===+prior[2] && +stats[1]<+prior[1] && !hist.doubleFirst){
    hist.lowerRead=stats[1]+'/'+stats[2];return;
  }
  if(!prior && !hist.note)hist.note='我'+stats[1]+'/'+stats[2]+' 梵'+stats[3]+'/'+stats[4];
  else if(prior && (stats[2]===prior[2] || hist.cooled && +stats[2]===+prior[2]-1 && +stats[1]<+prior[1])){
    hist.lowerRead=undefined;
    if(stats[2]!==prior[2])hist.cooled=false;
    const opponent=prior[4]==='?'?stats[4]:prior[4];
    hist.note=hist.note.replace(prior[0],'我'+stats[1]+'/'+stats[2]+' 梵'+(stats[3]==='?'?prior[3]:stats[3])+'/'+opponent);
  }
}
export function project(frame: Frame, hist: History, allowNew: boolean): Scene {
  const moves=new Map<string,Action>();
  const halt=(reason:string,kind='保护'):Scene=>({kind,text:reason,moves:new Map(),halt:reason});
  if(frame.status!=='ready' || !frame.frame || !frame.lines) return halt('没有新画面');
  if(frame.ruleActive===false)hist.rule=undefined;
  const entries=frame.lines.map((line,index)=>({...line,t:line.t.normalize('NFKC').replace(/[\s|*<>]/g,'').replace(/^[a-zA-Z]?(交谈|调查)$/,'$1').slice(0,72),index}));
  const all=entries.map(l=>l.t).join('|');
  const title=entries.some(l=>/^(新游戏|继续游戏)$/.test(l.t) && Math.abs(l.x-500)<65 && l.y>500) &&
    /制作人员|Discord|问题反馈|直播相关|退出游戏/i.test(all);
  const add=(id:string,label:string,key?:string,ms=88,index?:number)=>moves.set(id,{label,key,ms,index});
  const finish=(kind:string,body:string):Scene=>{
    add('T','等'); add('X','交还');
    return {kind,text:kind+' '+body.slice(0,370)+' 可用 '+[...moves.keys()].join(' '),moves,cups:frame.cups};
  };
  const intro=entries.find(l=>l.t==='来自地狱酒吧的请求' && l.y>190 && l.y<330);
  if(!hist.started && !title && intro && /现实中.*适度饮酒|本作包含与酒类及饮酒/.test(all) &&
    !unsafe.test(all) && !/存档|新游戏|继续游戏|购买|同意|条款/.test(all)){
    hist.opening=true;
    const twice=hist.recent.some(t=>t.startsWith('点启动提示')&&!t.includes('未发'));
    if(twice)add('F','确认启动提示','ok');
    else add('1','点启动提示','click',95,intro.index);
    return finish('启动提示',twice?'F进入标题页':'1点游戏内提示进入标题页');
  }
  if(title) {
    hist.opening=false;
    if(hist.started) return halt('已返回标题，交还操作','结束');
    const options=entries.filter(l=>Math.abs(l.x-500)<65 && l.y>500 && (l.t==='继续游戏' || (allowNew && l.t==='新游戏')));
    if(!options.length) return halt('没有可续玩的选项，新游戏权限关闭');
    const target=options.find(o=>o.t==='继续游戏')??options[0];
    if(unsafe.test(entries.filter(l=>l.y>250 && l.y<820).map(l=>l.t).join('|'))) return halt('可能出现存档确认');
    if(target.hot) add('F',target.t,'ok');
    else add('1',target.t,'click',90,target.index);
    return finish('标题',(target.hot?'*':'1=')+target.t);
  }
  const restart=entries.find(l=>l.t==='结局页新游戏' && l.option && l.x===910 && l.y===798);
  if(restart && all==='本局结束等级结算|结局页新游戏'){
    if(!hist.canDismiss || hist.started)return halt('本局结束，已停在等级结算','结算');
    if(!allowNew)return halt('上局已结束，无续玩选项，本场未允许新游戏');
    add('1','结局页新游戏','click',90,restart.index);
    return finish('上局结算','上个存档已结束，无续玩。1=新游戏开始本场');
  }
  if(unsafe.test(all) || /新游戏|删除存档|退出游戏|直播相关|Discord|选择存档|新的轮回|选择难度|重新开始|永久强化|灵魂强化|灵魂商店/i.test(all)) return halt('检测到存档、退出或非对局界面');
  // 只允许新授权 play 的第一帧处理前一局遗留的等级页，此局内的同一帧必须停止。
  const prior=entries.find(l=>l.t==='确认上局等级'&&l.option&&l.x===500&&l.y===685);
  if(hist.canDismiss && !hist.started && prior && entries.length===2 && all.startsWith('本局结束等级结算|')){
    add('1','确认上局等级','click',90,prior.index);
    return finish('上局结算','1=确认上局等级后续玩');
  }
  hist.canDismiss=false;
  if(/等级.{0,2}\/20|剩余生命.*蜡烛|初始手牌数.*手牌上限/.test(all) && (hist.mode==='table'||/剩余生命|初始手牌数/.test(all)))
    return halt('等级结算，单局结束','结算');
  if(end.test(all) && !/胜利条件|战败时|获胜时|平局时|胜利时|胜利后|胜利次数/.test(all))
    return halt('可能已结算 '+(all.match(end)?.[0]??''),'结算');
  const visible=entries.filter(useful).sort((a,b)=>Math.abs(a.y-b.y)<15?a.x-b.x:a.y-b.y);
  // The opening movie is before the first title, not a completed match.
  if(!hist.started && hist.opening && !entries.some(l=>l.option) &&
     !/查看状态|对决|已存档|继续|存档|同意|设置|确认|确定/.test(all)){
    const openingSkip=visible.find(l=>l.t==='跳过');
    if(openingSkip && visible.length===1){
      add('1','跳过片头','click',90,openingSkip.index);
      return finish('片头','1跳过片头，T等待标题');
    }
    if(!visible.length)return finish('演出','等待标题');
  }
  hist.opening=false;hist.started=true;
  const full=entries.find(l=>/^梵已满度对白我\d+\/\d+梵\d+\/\d+$/.test(l.t));
  if(full && !entries.some(l=>l.option) && !/跳过|接受|更改|返回|再来|对决|确定|确认|选择|继续|是否|退出|存档|购买|女神碎片|奖励|领取|取消|设置|重试|开始|重新|同意/.test(all)){
    hist.mode='table';hist.note=full.t.replace('梵已满度对白','').replace('梵',' 梵');
    add('F','推进满度对白','ok');
    return finish('剧情','梵已满度，F推进对白，等结算，不续局');
  }
  // 死亡剧情有只剩右下角跳过按钮的静止插画，和仍在播放的动画分别处理。
  const skip=visible.find(l=>l.t==='跳过' && Math.abs(l.x-843)<30 && Math.abs(l.y-816)<25);
  const still=skip && visible.length===1 && !entries.some(l=>l.option);
  hist.stillFrames=still && frame.moved===false?(hist.stillFrames??0)+1:0;
  if(still){
    hist.mode='table';
    if(hist.stillFrames<7)return finish('演出','等待转场');
    add('1','跳过演出','click',90,skip.index);
    return finish('剧情','画面持续静止，仅能1=跳过演出推进剧情');
  }
  const back=entries.find(l=>l.t==='返回'&&l.x>740&&l.y>670);
  const board=entries.find(l=>/^(状态一览|选卡牌目标非喝酒)我[?\d]+\/[?\d]+梵[?\d]+\/[?\d]+/.test(l.t));
  if(back && all.includes('边框待核'))return finish('演出','等边框稳定');
  if(back && board && (hist.statusRequested || board.t.startsWith('状态一览'))){
    hist.mode='table';
    const info=board.t.replace(/^(状态一览|选卡牌目标非喝酒)/,'');
    refreshScore(info,hist);
    hist.statusInfo=info;
    add('B','返回状态前画面','click',85,back.index);
    return finish('查看状态',info+' 只读，B返回');
  }
  if(hist.statusRequested && !entries.some(l=>l.option || l.t==='就是它了') && !all.includes('查牌区')){
    const close=entries.find(l=>/^(返回|关闭|收起)$/.test(l.t)&&l.x>670);
    const info=visible.filter(l=>l!==close && l.t!=='查看状态').map(l=>l.t).join('|').slice(0,220);
    if(close || /状态详情|当前状态|状态一览/.test(all)){
      if(close)add('B','返回状态前画面','click',85,close.index);
      else add('B','返回状态前画面','back');
      if(info)hist.statusInfo=info.slice(0,68);
      return finish('查看状态',(info||'尚未读出')+' B返回');
    }
  }
  if(back && all.includes('查牌区') && !entries.some(l=>l.option) && !/跳过|弃牌|对决/.test(all)){
    hist.mode='table';
    if(frame.peek?.length && hist.handChecked)hist.peek=summarizePeek(frame.peek);
    add('1','返回','click',90,back.index);
    return finish('查牌','手牌 '+(hist.peek||'只读')+' 1=返回');
  }
  if(hist.handChecked && hist.peek && back && Math.abs(back.x-844)<32 && Math.abs(back.y-829)<38 &&
     !entries.some(l=>l.option) && !/跳过|弃牌|对决|就是它了|更改|接受/.test(all))
    return finish('演出','等查牌界面稳定');
  const hud=visible.find(l=>l.y>770 && l.y<860 && Math.abs(l.x-500)<85 &&
    /^.{0,2}(?:返回吧台|查看|交谈|调查|互动|开门|拾取)$/.test(l.t));
  const prompt=hud?.t.match(/返回吧台|查看|交谈|调查|互动|开门|拾取/)?.[0];
  if(hud && prompt)hud.t=prompt;
  const talk=!!prompt || visible.some(l=>/交谈|调查|互动|对话|搭话|交淡|交互|开门|出去|回到酒吧|返回酒吧|进入酒吧|查看画|观察|拾取|敲门|离开厕所/.test(l.t) && l.y>490);
  if(hist.mode==='table' && talk) return halt('已离开对局，回到探索','结束');
  if(!talk && battle.test(all)) hist.mode='table';
  const kind=talk?'探索':hist.mode==='table'?'对局':visible.length?'交互':'探索/转场';
  const change=entries.find(l=>l.t.includes('更改') && l.x<390);
  const permitChange=(label:string)=>{
    const n=frame.numbers;
    if((hist.rerolls??0)>=3 || !change || !n || !/^\d{1,5}$/.test(n[8]) || !/^\d{1,5}$/.test(n[7])) return;
    const cost=Number(n[8]), coins=Number(n[7]);
    if(cost<=coins) moves.set('G',{key:'click',ms:90,index:change.index,label:label+cost,cost});
  };
  const justViewed=hist.handChecked || hist.recent.at(-1)?.startsWith('返回') && hist.recent.at(-2)?.startsWith('查看手牌');
  refreshScore(all,hist);
  const double=/双[杯怀]双饮|选定2杯酒/.test(all) && entries.some(l=>l.option && l.t==='出这张牌');
  const plan=double?doubleRisk(hist.note,(frame.cups??[]).map(c=>c.hidden?undefined:c.value)):'';
  const viewLimit=(hist.viewSteps??0)>=Math.max(4,(hist.deckSize??6)+1);
  const one=hist.deckSize===1 || viewLimit;
  const unavailable=/无法使用|不可使用|醉酒度未满足/.test(all);
  const options=entries.filter(l=>l.option && !l.t.includes('更改') &&
    !(one && /^翻到[上下]一张$/.test(l.t)) &&
    !(viewLimit && /^看牌\d/.test(l.t) && entries.some(e=>e.option && e.t==='对决')) &&
    !((unavailable || plan.startsWith('最轻')) && l.t==='出这张牌') &&
    !(justViewed && change && l.t==='查看手牌' && entries.some(e=>e.option && e.t==='接受')));
  if(options.length) {
    hist.mode='table';
    const cups=options.some(o=>/^[左中右]杯$/.test(o.t));
    const inspect=entries.find(l=>l.t==='查看状态' && l.x>770 && l.x<980 && l.y>420 && l.y<635);
    if(inspect && (cups||options.some(o=>o.t==='对决')) && !hist.statusRequested && !hist.statusInfo)
      add('I','查看状态','click',85,inspect.index);
    if(!hist.readAgain && cups && frame.cups?.some(c=>!c.hidden && (c.conflict||c.value&&!c.detail)) &&
       entries.some(l=>l.option&&l.y===681))add('P','复查本屏');
    // 同一张查验的选目标动画可能使数字短暂消失。仅保留刚才已查的杯位，不转抄数值或酒名。
    const inspecting=cups && hist.card==='查验' && all.includes('选卡牌目标');
    const knownSeat=(i:number)=>hist.checked?.[i] || (frame.cups?.[i]?.value && !frame.cups[i].hidden);
    const hasUnknown=inspecting && ['左杯','中杯','右杯'].some((t,i)=>options.some(o=>o.t===t)&&!knownSeat(i));
    const labels=options.slice(0,9).map((o,i)=>{
      const id=String(i+1);
      add(id,o.t,'click',95,o.index);
      const seat=['左杯','中杯','右杯'].indexOf(o.t);
      if(hasUnknown && seat>=0 && knownSeat(seat)){
        moves.delete(id);
        const info=cupLabel(frame,seat,hist.pairs);
        return o.t+(info==='?'?'已查':info);
      }
      return id+'='+o.t+(seat<0?'':cupLabel(frame,seat,hist.pairs));
    });
    const rule=options.some(o=>o.t==='接受') && (!!change || all.includes('梵诡G仅随机换规则'));
    if(rule) {
      hist.note='';hist.rule=ruleSummary(all);permitChange('改梵诡');
      const self=all.match(/我(\d+)\/(\d+)/);
      if(!hist.readAgain && (/余额\?|更改费\?|我[?\d]+\/\?|梵[?\d]+\/\?/.test(all)||self&&+self[1]>=+self[2]))add('P','复查本屏');
    }
    const ordered=entries.find(o=>o.t.startsWith('按牌序'));
    if(ordered && options.some(o=>o.t.startsWith('看牌'))) {
      hist.deckSize=options.filter(o=>o.t.startsWith('看牌')).length;
      const deck=frame.lines[ordered.index].t.slice(3).match(/[\u4e00-\u9fff?]+≥[?\d]+/g);
      if(deck && deck.length===options.filter(o=>o.t.startsWith('看牌')).length) {
        if(frame.hand?.length===deck.length && options.some(o=>o.t==='对决')){
          hist.lastHand=deck.map(t=>t.replace(/锁?≥[?\d]+$/,''));
          const doubleUnsafe=doubleRisk(hist.note,(frame.cups??[]).map(c=>c.hidden?undefined:c.value)).startsWith('最轻');
          const seen=new Map<string,{arr:string[],at:number,base:string,n:number}>(), hand:string[]=[], locked:string[]=[];
          for(const [i,o] of options.slice(0,9).entries()){
            const id=String(i+1);
            if(!o.t.startsWith('看牌')){hand.push(id+'='+o.t);continue;}
            const at=Number(o.t.slice(2))-1;
            const card=handPlan(frame.hand[at]??'',deck[at]??'',hist.note,hist.rule??'',doubleUnsafe);
            const identity=card&&(card.intent??card.summary);
            const repeated=identity&&seen.get(identity);
            if(repeated){moves.delete(id);repeated.arr[repeated.at]=repeated.base+'('+(++repeated.n)+'张)';continue;}
            const write=(arr:string[],value:string)=>{
              if(identity)seen.set(identity,{arr,at:arr.length,base:value,n:1});
              arr.push(value);
            };
            if(card?.locked||deck[at]?.includes('锁')){
              write(locked,card?.summary??deck[at]);moves.delete(id);continue;
            }
            const move=moves.get(id)!;
            if(card?.intent){
              move.intent=card.intent;move.label='预选'+card.name;move.effect=card.effect;
              moves.set('V'+id,{key:move.key,index:move.index,ms:move.ms,label:'看牌'+id});
            }
            write(hand,id+'='+(card?.intent?'出':'看')+(card?.summary??deck[at]));
          }
          const shown=frame.cups?.some(c=>!c.hidden&&c.value);
          const cups=shown?' 杯 '+['左','中','右'].map((v,i)=>v+cupLabel(frame,i)).join(' '):' 三杯未知';
          return finish('手牌',hand.join(' ')+cups+(locked.length?' 不可用 '+locked.join(' '):''));
        }
        const cards=options.slice(0,9).map((o,i)=>String(i+1)+'='+(o.t.startsWith('看牌')?'看'+deck[Number(o.t.slice(2))-1]:o.t));
        const known=frame.cups?.map((_,i)=>cupLabel(frame,i)).some(c=>c!=='?');
        return finish('手牌',cards.join(' ')+(known?' 杯 '+['左','中','右'].map((v,i)=>v+cupLabel(frame,i)).join(' '):' 三杯未知'));
      }
    }
    const info=visible.filter(o=>!o.option && o.index!==change?.index && !/选吧|查看状态|刚看过|^酒诡$|^按牌序/.test(o.t) &&
      !(cups && !/选卡牌目标|醉度我|选杯|指定|返回|选择/.test(o.t)) && !(rule && /手牌$/.test(o.t))).map(o=>o.t).join('|');
    const extra=frame.cups && !cups?' 杯上 '+['左','中','右'].map((v,i)=>v+cupLabel(frame,i)).join(' '):'';
    const target=cups && info.includes('选卡牌目标');
    const goal=target && hist.card?' '+hist.card+(/碎[怀杯]破局/.test(hist.card)?(hist.rule?.includes('梵饮酒会减醉')?'梵喝正度会回血':'砸低留高'):hist.card==='查验'?'查未知杯':hist.card==='恶魔的祝福'?'加倍后避免自饮，可转移':''):
      cups && hist.card==='呕吐之吻'?' 呕吐之吻本轮上升量转给梵':cups && hist.card==='双杯双饮'?' 双杯双饮按两杯合计':'';
    return finish(rule?'梵诡':cups?(target?'指定目标':'选杯'):'选项',labels.join(' ')+extra+(info?' '+info:'')+goal+(plan?' '+plan:''));
  }
  const accept=entries.find(l=>l.t.includes('就是它了') && l.x>650);
  if(accept || change || /挑战加成/.test(all)) {
    hist.mode='table';
    hist.deckSize=undefined;hist.viewSteps=0;hist.card=undefined;hist.checked=undefined;
    const n=frame.numbers?.slice()??Array<string>(9).fill('?');
    // An isolated change in Femme's cap would change every finish calculation.
    // Expose it as uncertain until the same offer is read a second time.
    const priorLimit=hist.previousDeal?.limit;
    if(priorLimit && n[4]!=='?' && Number(n[4])!==priorLimit && !hist.readAgain)n[4]='?';
    const score=entries.find(l=>/^\+\d+$/.test(l.t)&&l.y>660)?.t??'?';
    const hand=entries.find(l=>l.t==='查看手牌');
    if(accept) add('K','接受搭配','click',90,accept.index);
    if(hand && !hist.handChecked && !(hist.recent.at(-1)?.startsWith('返回') && hist.recent.at(-2)?.startsWith('看手牌'))) add('H','看手牌','click',90,hand.index);
    if(accept) permitChange('换酒');
    if(accept&&!hist.readAgain && (n.includes('?')||frame.drinks?.some(v=>!v)||hist.handChecked&&!hist.peek))add('P','复查本屏');
    const combo=n.slice(0,3).map((v,i)=>(frame.drinks?.[i]?.slice(0,16)??'')+v+'度').join('/');
    const turn=entries.find(l=>/^TURN/i.test(l.t))?.t??'';
    const stats='我'+n[5]+'/'+n[6]+' 梵'+n[3]+'/'+n[4];
    hist.note=(turn+' '+stats+' 洗牌前 '+combo).trim().slice(0,80);
    hist.coinBalance=n[7];observeDeal(hist);
    const bonus=entries.filter(l=>/^(基础点数|同类|特殊酒)/.test(l.t) || (l.t.startsWith('刚看过')&&hist.recent.at(-1)?.startsWith('返回'))).map(l=>l.t).join(' ');
    const gains=[...new Set(frame.drinks??[])].flatMap(name=>{
      const gain=name && hist.pairs?.lookup(name);
      return gain?[name+(gain.startsWith('查验+')?'曾':'')+gain]:[];
    });
    return finish('搭配',stats+' 挑战'+score+' 余额'+n[7]+' 换酒费'+n[8]+' '+bonus+(gains.length?' '+gains.join(' '):''));
  }
  const navigation=hist.mode==='explore' && !visible.some(l=>l.hot||click.test(l.t)||l.t.length>6 && !/调查|交谈|交互|开门|出去|酒吧|返回酒/.test(l.t));
  const parts:string[]=[];
  let count=0;
  for(const l of visible) {
    let label=l.t;
    if(click.test(label) && label!=='继续游戏' && label!=='新游戏' && count<8 && l.y>120 && l.x>45 && l.x<960) {
      const id=String(++count);
      add(id,label,'click',80,l.index);
      label=id+'='+label;
    }
    parts.push((l.hot?'*':'')+label);
  }
  if(frame.cups)parts.unshift('杯上 '+['左','中','右'].map((v,i)=>v+cupLabel(frame,i)).join(' '));
  const skipOnly=visible.some(l=>l.t==='跳过') && visible.every(l=>/^(跳过|返回|自动保存完成|[0-9]{1,4}%?)$/.test(l.t));
  if(all==='自动保存完成' || hist.mode==='table' && (skipOnly || !visible.length || visible.every(l=>/^(自动保存完成|[0-9]{1,3})$/.test(l.t)))) {
    if(visible.length){moves.clear();return finish('演出','等待转场');}
    return finish('对局','未识别出文字，可能正在演出');
  }
  if(hist.mode==='table' && /选吧/.test(all) && !options.length) return finish('选杯','未定位杯身，等画面稳定');
  const handF=all.includes('手牌区A/D翻牌F确认使用');
  if(visible.length && !navigation && !talk && !handF) add('F','确认','ok');
  if(handF && !unavailable && !plan.startsWith('最轻') && /冷静Lv/i.test(all) &&
     !hist.rule?.includes('出牌扣币') && !/出牌费用/.test(all)){
    const need=all.match(/醉酒度要求:(\d+)/),me=hist.note.match(/我(\d+)\//);
    if(need && me && +me[1]>=+need[1])add('F','出这张牌','ok');
  }
  if(handF && !moves.has('F'))parts.push('F不可用，翻牌或等重读');
  for(const [code,key,label] of [['W','up','上'],['A','left','左'],['S','down','下'],['D','right','右']])
    add(code,navigation?({W:'前进',S:'后退',A:'左移',D:'右移'} as Record<string,string>)[code]:label,key,navigation?440:90);
  if(navigation || talk) {
    if(talk)add('E',prompt?'交互'+prompt:'交互','next');
    add('L','左转','lookleft'); add('R','右转','lookright'); add('U','抬头','lookup'); add('J','低头','lookdown');
    add('Z','大左转','turnleft');add('C','大右转','turnright');
  }
  else { add('E','下页','next'); add('Q','上页','prev'); add('B','返回','back'); }
  if(navigation && hist.mode==='explore' && !talk){
    if(hist.recent.length===3 && hist.recent.every(t=>t.startsWith('大左转')||t.startsWith('大右转'))) {
      moves.delete('Z'); moves.delete('C'); parts.push('已转约半圈，找门把手，向门靠近');
    }
    const last=hist.recent.at(-1)?.split('(')[0];
    if(last && frame.moved===false) {
      const blocked=[...moves].find(([,move])=>last===move.label && /前进|后退|左移|右移|抬头|低头/.test(last));
      if(blocked){moves.delete(blocked[0]);parts.push(last+'受阻，换方向');}
    }
    if(frame.glare)parts.push('前方强光，窗边转身找楼梯');
    parts.push('未见交互提示');
  }
  return finish(kind,parts.join('|') || '未识别出文字');
}

export function compact(scene:Scene) {
  return scene.kind==='搭配'?scene.text.replace(/^搭配 我[?0-9/]+ 梵[?0-9/]+/,'搭配'):scene.text;
}
export function brief(scene:Scene,hist:History,explore=false) {
  const recent=hist.recent.slice(-3).map(v=>v.slice(0,36)).join('/');
  const walk=scene.moves.has('Z');
  const rules=walk || scene.moves.has('L') ? (explore?'探索房间，留意蓝色高亮，靠近有交互提示再调查。勿对决。':'找梵交谈对决。厕所先抬头，大转三次背对马桶，沿台阶靠近带竖把手的门，见返回吧台按E。三烛是存档生命。窗外是景色，洗手台和画的查看可略过。到酒吧W靠近梵交谈。')+
    'WASD走，LR小转，Z大左转C大右转，UJ抬头低头。E按提示交互。T等X停。只答一个可用码。'
    :explore?'只探索，禁止对决、购买或改设置。数字选项，F确认，B返回，T等，X停。只答一个可用码。':RULES;
  const hasLow=!hist.rule?.includes('酒池仅≥5度');
  const riskScreen=hist.lowerRead?scene.text.replace('我'+hist.lowerRead,'我?/?'):scene.text;
  let warning=scene.kind==='梵诡' || scene.kind==='搭配' || scene.kind==='手牌' || scene.kind==='选杯' ||
    /出这张牌|转盘目标|选卡牌目标|查牌区/.test(scene.text)?riskText(hist.note,riskScreen.split(' 可用')[0],hasLow&&scene.moves.get('G')?.cost===0,hist.changedCups,hasLow&&scene.moves.has('G')):'';
  if(scene.kind==='搭配' && hist.peek && /^查验[0-9MAX锁≥×?]+$/.test(hist.peek))
    warning=warning.replace('原度全倒，先减免或转移','原度全倒');
  if(scene.kind==='选杯'||scene.kind==='指定目标'||scene.kind==='手牌'&&!scene.text.includes('查验'))
    warning=warning.replace('，优先查验','').replace('，先减免或转移','');
  let body=hist.lowerRead?compact(scene).replace('我'+hist.lowerRead,'我?/?'):compact(scene);
  if(scene.moves.get('G')?.cost){
    const reason=scene.kind==='梵诡'?'规则名和理由':'换酒理由';
    body=body.replace(/ 可用 [^\n]+$/,list=>list.replace(/\bG\b/,'G附'+reason));
  }
  if(scene.kind==='梵诡' && /梵\?|梵\d+\/\?/.test(body))
    body=body.replace(/我\d+\//,'我?/');
  if(scene.kind==='选杯' || scene.kind==='指定目标'){
    body=body.replace(/(醉度|选卡牌目标非喝酒)(我[?\d]+\/[?\d]+梵[?\d]+\/[?\d]+)/,(_,prefix:string,stats:string)=>{
      const base=hist.note.replace(/\s/g,'').match(/我[?\d]+\/[?\d]+梵[?\d]+\/[?\d]+/)?.[0];
      if(!base)return prefix+stats;
      const a=base.match(/[?\d]+/g)!, b=stats.match(/[?\d]+/g)!;
      for(const i of [1,3])if(a[i]!=='?' && a[i]!==b[i])b[i]='?';
      return (prefix==='醉度'?'':prefix)+((b[0]==='?'||a[0]===b[0]) && (b[2]==='?'||a[2]===b[2])?'':'现我'+b[0]+'/'+b[1]+'梵'+b[2]+'/'+b[3]);
    });
  }
  const drinkRule=scene.kind==='选杯'?'特效酒有专属，实际抽牌看下轮。':
    scene.text.includes('出牌费用')?'出牌扣币，收益值得才用。':'';
  const active=hist.rule && scene.kind!=='梵诡' && scene.kind!=='演出'?hist.rule:'';
  const peek=hist.peek&&['搭配','梵诡'].includes(scene.kind)?'查牌 '+hist.peek:'';
  const order=/出天堂地狱/.test(body)&&/出冷静/.test(body)?'想控硬币先出天堂地狱，冷静可能降级加速':'';
  const guide=boardInfo(scene,hist);
  const tactic=plan(scene,hist);
  if(tactic && scene.kind==='手牌')warning=warning.replace('，优先查验','').replace('，先减免或转移','');
  if(tactic.startsWith('K后转移'))warning=warning.replace(/，原度全倒.*$/,'，原度全倒');
  if(/出吻.*够结束|转移已够|已够，勿先/.test(tactic))
    warning='先核对本轮能否结束，转移不计自饮';
  const rejected=hist.recent.at(-1)?.includes('未发')?'上次未发，重新选。':'';
  const context=[hist.note.slice(0,80),active,peek,warning,guide,drinkRule,order].filter(Boolean).join('\n');
  const payment=scene.moves.get('G')?.cost?'\n付费时整串算一个码，单个G无效。':'';
  return rules+'\n---\n'+[context.slice(0,450),body,recent?'近 '+recent:'',rejected+(tactic?'试算 '+tactic:'')].filter(Boolean).join('\n')+payment;
}
export function select(scene:Scene,reply:string):Action|undefined {
  const key=reply.normalize('NFKC').trim().toUpperCase().replace(/^V[+ ]+([1-9])$/,'V$1');
  if(scene.kind==='手牌' && /^V[1-9]$/.test(key))return scene.moves.get(key);
  const pay=key.match(/^G[ :,]*([\u4e00-\u9fff0-9/+.,%°、。！？! ()-]{2,36})$/);
  const change=scene.moves.get('G');
  if(change && pay && /[\u4e00-\u9fff]{2}/.test(pay[1])){
    const why=pay[1].trim();
    if(change.cost && scene.kind==='梵诡') {
      if(/换酒|低度|换水|找水|刷酒|换瓶|酒瓶|洗酒/.test(why))return;
      // Titles can occur above the wallet as well as after it. Exclude the
      // navigation, fee and balance strings from what passes as a reason.
      const risks=scene.text.split(' 可用')[0].replace(/G仅随机换规则不换酒|梵诡|更改费[?\d]+|余额[?\d]+|我[?\d]+\/[?\d]+梵[?\d]+\/[?\d]+|[1-9]=(?:接受|查看手牌)/g,'|');
      const pairs=Array.from(why.matchAll(/(?=([\u4e00-\u9fff\d]{2}))/g),m=>m[1]);
      if(!pairs.some(pair=>risks.includes(pair) || (pair==='限牌' && /限制|只可/.test(risks))))return;
    }
    if(change.cost && scene.kind==='搭配' && (!/度|水|加成|分|醉|倍|杯|酒|牌|余量/.test(why) ||
        /(?:改|换|刷|去|除|消|解)(?:掉|去|除|当前|本轮)?(?:规则|梵诡|恶魔谕令|终杯宣告|诡计税)/.test(why)))return;
    return {...change,why};
  }
  if(key==='G' && change?.cost===0)return change;
  if(!/^[1-9FWASDEQBLRTXKHUJZCIP]$/.test(key)) return;
  return scene.moves.get(key);
}
