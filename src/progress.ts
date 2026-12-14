import type {Frame} from './bridge.ts';
import type {Scene} from './decision.ts';

export type Transition={kind:string;label:string;double:boolean;hold:number;since:number;coins?:string;fee?:number};
const cup=/^[左中右]杯$/;
export function transition(scene:Scene,label:string,now:number,double=false,coins?:string,fee?:number):Transition|undefined{
  if(!cup.test(label) && !/^(?:出这张牌|接受搭配|接受|对决|弃牌|勾选这张|查看手牌|看手牌|查看状态|返回状态前画面|停红面.*|停白面.*|改梵诡\d+|换酒\d+)$/.test(label) &&
     !(scene.kind==='查牌' && label==='返回'))return;
  return {kind:scene.kind,label,double,hold:0,since:now,coins,fee};
}

// Positive acknowledgement of input is not proof of an updated menu.
// Do not reissue a cup selection, payment or discard just because an animation lingers.
export function waitingForChange(p:Transition,frame:Frame):string|undefined{
  const lines=frame.lines??[],ui=lines.map(l=>l.t.replace(/\s/g,'')).join('|');
  if(/梵已满度对白|女神碎片|本局结束|结算|败北|胜利|挑战成功|等级.*\/20|游戏结束|再来一局|重新挑战|新游戏|退出|返回标题|删除|覆盖|覆写|丢失|清除|存档|购买|是否|确认领取|返回吧台|交谈|开门|调查|拾取|无法撤销|GAMEOVER|VICTORY|DEFEAT/i.test(ui))return;
  if(frame.wheel)return /^停[红白]面/.test(p.label)?'等转盘结果':undefined;
  const slots=lines.filter(l=>l.option&&cup.test(l.t));
  const target=/选卡牌目标/.test(ui)||slots.some(l=>l.y===800);
  const offer=/就是它了/.test(ui),rule=lines.some(l=>l.option&&l.t==='接受');
  const preview=/查牌区/.test(ui)&&/返回/.test(ui);
  const result=/跳过/.test(ui) && !slots.length && !lines.some(l=>l.option);
  if(p.fee && p.fee>0 && p.coins && /^\d+$/.test(p.coins) &&
      ((p.kind==='搭配' && offer)||(p.kind==='梵诡' && rule))){
    const wallet=frame.numbers?.[7];
    if(!wallet||!/^\d+$/.test(wallet)||Number(wallet)>Number(p.coins)-p.fee)return '核对付费后的余额';
  }
  if(p.kind==='选杯' && cup.test(p.label) && slots.length && !target){
    if(p.double && slots.length===2 && !slots.some(l=>l.t===p.label))return;
    return '等饮用结果';
  }
  if(p.kind==='指定目标' && cup.test(p.label) && target && !result)return '等卡牌生效';
  if(p.label==='接受搭配' && offer)return '等洗牌';
  if(p.label==='查看状态' && !/状态一览|状态详情|当前状态|边框待核/.test(ui) &&
      (slots.length || lines.some(l=>l.option && l.t==='对决')))return '等状态页出现';
  if((p.label==='查看手牌' || p.label==='看手牌') && (offer || rule) && !preview)return '等查牌页出现';
  if(p.label==='接受' && rule)return '等规则生效';
  if(p.label==='弃牌' && lines.some(l=>l.option && l.t==='弃牌'))return '等弃牌完成';
  if(p.label==='返回' && p.kind==='查牌' && preview)return '等查牌页收起';
  if(p.label==='返回状态前画面' && /状态一览|状态详情|当前状态/.test(ui))return '等状态页收起';
  if(p.label==='对决' && lines.some(l=>l.option && l.t==='对决'))return '等选杯';
  if(offer||rule||slots.length||preview||lines.some(l=>l.option)||
    /状态一览|状态详情|当前状态|规则说明|操作说明|手牌区|可用卡牌|醉酒度要求|弃牌必选|确认上局|领取|道具|居然输掉|确认继续|点击继续|下一页/.test(ui))return;
  // The lone skip button on a static death scene has its own multi-frame check.
  if(result && lines.some(l=>l.t==='跳过'&&Math.abs(l.x-843)<30&&Math.abs(l.y-816)<25) &&
     lines.every(l=>l.t==='跳过'||/FPS/i.test(l.t)))return;
  if(p.hold<4 || (!/[\u4e00-\u9fff]{4}/.test(ui) && p.hold<8))return '等菜单稳定';
  // Unclear subtitles never turn an old selected cup into a new confirm button.
  if(result || /选吧|查看状态|TURN|基础点数/.test(ui))return '等菜单稳定';
}
