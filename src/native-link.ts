import {existsSync,readFileSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {DgrBridgeServer} from '../vendor/dgr/src/bridge.ts';
import type {DecisionAckMessage,GameEventMessage,WelcomeMessage} from '../vendor/dgr/src/protocol.ts';
import {aligned,atTable,tableEvidence,score,tidy,roomDoor,type Table,type Offer} from './native-board.ts';

export function settings(active:boolean): Omit<WelcomeMessage,'type'|'v'> {
  return {lang:'zh',personaMode:'companion',bridgeMode:active?'pet_play':'advisor_watch',decisionSoftDeadlineMs:4000,decisionHardDeadlineMs:30000,
    allowModelSpeak:false,allowModelAct:active,femmeEnabled:false,enableSearchRadar:false,allowAutopilotInput:active,
    petTimeoutPolicy:'wait_forever',enableVisualRescue:false,autopilotPaused:!active,enableFastSkip:false,timeDilation:1,
    emergencyStopHotkey:'F8',targetEnding:'none',pauseBeforeEndingChoice:false};
}
export class Connection {
  readonly server:DgrBridgeServer;
  private armed=false;
  private closed=false;
  private opened=false;
  private seen=new Set<string>();
  private receipt?:DecisionAckMessage;
  private current?:string;
  private timer=0;
  private previous='';
  private activated=0;
  private lastScore='';
  private result?:{reason:string;round?:number;turn?:number};
  private news='';
  ready=false;
  state?:Table;
  decision?:Offer;
  private between=false;
  played=false;
  end='';
  detail='';
  pulse=Date.now();
  messageAt=Date.now();
  pendingAt=0;
  constructor(private stop:(reason:string)=>void, private report:(text:string,comment:boolean)=>void,discoveryFile?:string){
    this.server=new DgrBridgeServer({
      discoveryFile,
      getWelcomePayload:()=>settings(false),log:()=>{},onPlayerVoice:()=>{},
      onHello:h=>{
        if(this.closed)return;
        if(h.v!==1||h.modVersion!=='0.8.0-ue5-inprocess-stage3-jiugui5'||!/^1\.0\.1\.3088(?:-UE5\.8)?$/.test(h.gameVersion??'')||
          !h.capabilities?.inProcessNative || !h.capabilities.backgroundExecution || !h.capabilities.coinFlipSnipe){
          return this.fail('游戏或桥接版本与已验证版本不符，未授权输入');}
        this.ready=true;this.pulse=this.messageAt=Date.now();
      },
      onState:s=>this.observe(s),onGameEvent:e=>this.event(e),
      onDecisionRequest:d=>{
        if(!this.armed||this.closed)return;
        if(d.actor!=='player'||!d.waitForever||d.deadlineMs!==0)return this.fail('非玩家自主决策请求');
        if(this.seen.has(d.turnToken))return;
        if(this.played&&d.legalActions.some(a=>a.actionId.startsWith('search:')))return;
        this.seen.add(d.turnToken);this.decision=d;
        this.pulse=this.pendingAt=Date.now();
      },
      onDecisionAck:r=>{
        if(r.fallbackUsed||r.actor==='femme')return this.fail('收到非本人操作回执');
        if(r.turnToken===this.current)this.receipt=r;
      },
      onRescueRequest:()=>this.fail('游戏内操作请求救场，未调用桌面输入'),
      onDisconnect:()=>{if(this.ready&&!this.closed)this.fail('游戏桥接已断开，未重放上步');}
    });
  }
  private fail(reason:string){if(!this.closed)this.stop(reason);}
  private observe(s:Table){
    if(this.closed||!this.ready)return;
    if(s.view==='femme')return this.fail('仅接收玩家视角');
    if(this.state&&s.seq<=this.state.seq)return;
    this.state=s;this.messageAt=Date.now();
    if(this.decision?.legalActions.some(a=>a.actionId.startsWith('search:'))&&(this.played||atTable(s)||!roomDoor(s)))this.decision=undefined;
    const key=[s.phase,s.round,s.turn,s.player?.drunk,s.femme?.drunk,s.uiFocus?.activeWidgetClass,s.cupOrderEpoch,s.uiFocus?.dialogueWaitingForNext,s.uiFocus?.dialogueRequestId,s.uiFocus?.choiceTexts?.join(),s.autopilotStatus,s.roomBusy,s.doorReady,s.roundUi].join('/');
    if(key!==this.previous){this.pulse=this.messageAt;this.previous=key;}
    this.detail=tidy(s.autopilotDetailZh||s.sceneLabel,52)+(atTable(s)?'':' '+(s.exploration?'探索':'场景')+(s.doorReady?' 有回程门':'')+(s.roomBusy?' 演出':'')+
      (s.interacting?' 交互中':'')+(s.uiFocus?.dialogueVisible?s.uiFocus.dialogueWaitingForNext?' 对白待确认':' 对白标记':''));
    if(!this.armed)return;
    // Ignore the outgoing score until fresh table evidence or an accepted turn.
    const pending=this.between && !this.played;
    if(pending && (!atTable(s)||!tableEvidence(s)||s.playerBusted||s.femmeBusted))return;
    if(pending && s.phase==='bottle_rack_setup' && !s.rackPreview?.bottles?.length && !s.ruleSuggestion)return;
    this.between=false;
    if(atTable(s) && s.player && s.femme && s.player.cap>0 && s.femme.cap>0 && !s.playerBusted&&!s.femmeBusted)this.played=true;
    if(this.played&&s.inMatch&&(s.playerBusted||s.femmeBusted)&&!this.end){
      this.finish(s.playerBusted&&s.femmeBusted?'双方满度':s.playerBusted?'香草满度':'梵已满度',s);
    }
    if(s.inMatch && score(s) && this.lastScore!==score(s)){
      this.lastScore=score(s);
      // The opponent can resolve first. The winner is already known, but
      // the player's drink may settle later on this same tray.
      if(this.result&&this.result.round===s.round&&this.result.turn===s.turn&&
        (s.playerBusted||s.femmeBusted)&&s.player&&s.femme&&
        (s.player.drunk>=s.player.cap||s.femme.drunk>=s.femme.cap)){
        this.end=this.result.reason+' '+this.lastScore;
      }
      this.report('第'+s.round+'轮 '+(s.turn==null?'':'第'+(s.turn+1)+'手 ')+this.lastScore,true);
    }
    if(Date.now()-this.activated>1500 && ['stopped','paused_human','degraded','visual_rescue'].includes(s.autopilotStatus??''))this.fail(this.detail||'游戏端暂停');
  }
  private finish(reason:string,s?:Table){
    this.result={reason,round:s?.round,turn:s?.turn};
    this.end=reason+' '+(s&&score(s)||this.lastScore);
    this.decision=undefined;this.report(this.end,true);
  }
  private event(e:GameEventMessage){
    if(!this.armed||this.closed||e.view==='femme')return;
    if(e.kind==='round_ended'||e.kind==='match_ended'){
      if(this.played)this.finish(e.winner==='player'?'香草胜出':e.winner==='femme'?'本轮落败':'本轮结束',this.state);
    }else if(['cup_drunk','rule_changed','trick_used'].includes(e.kind)){
      this.news=tidy(e.summaryZh,68);
      this.report(this.news,e.kind==='rule_changed');
    }
  }
  private introWatch=false;
  watchIntro(){
    if(!this.armed||this.closed||this.current||this.decision)throw Error('不能切换到过场观察');
    this.armed=false;this.introWatch=true;
    if(!this.server.send({type:'config_update',...settings(false)}))throw Error('切换过场观察失败');
  }
  nextMatch(){
    // Keep the same authenticated socket and used turn tokens across the boundary.
    if((!this.armed&&!this.introWatch)||this.closed||!this.played||!this.end||this.current||this.decision)
      throw Error('上一局尚未完成，未续局');
    this.between=true;this.played=false;this.end='';this.result=undefined;this.lastScore='';this.news='';
    this.receipt=undefined;this.previous='';this.pulse=Date.now();
  }
  get recent(){return this.news;}
  async start(){
    if(existsSync(this.server.discoveryFile)){
      const old=JSON.parse(readFileSync(this.server.discoveryFile,'utf8'));
      if(!Number.isInteger(old.pid)||old.pid<=0)throw Error('已有未知桥接，本次不覆盖');
      try{process.kill(old.pid,0);throw Error('另一个桥接正在运行');}
      catch(e){if((e as NodeJS.ErrnoException).code!=='ESRCH')throw e;}
    }
    this.opened=true;
    await this.server.start();
    if(this.closed)await this.server.stop();
  }
  arm(){
    if(!this.ready||!this.state||this.closed||this.armed)throw Error('游戏尚未就绪');
    this.introWatch=false;this.activated=this.pulse=Date.now();
    this.armed=this.server.send({type:'config_update',...settings(true)});
    if(!this.armed)throw Error('未授权输入');
  }
  valid(d:Offer){
    return this.armed&&!this.closed&&this.decision===d&&this.state&&aligned(this.state,d)&&Date.now()-this.messageAt<13500;
  }
  async choose(d:Offer,id:string,signal:AbortSignal){
    if(signal.aborted||!this.valid(d)||!d.legalActions.some(x=>x.actionId===id)||this.current)return false;
    this.current=d.turnToken;this.receipt=undefined; this.decision=undefined;
    if(!this.server.send({type:'decision_response',turnToken:d.turnToken,actionId:id,line:''}))throw Error('游戏端未收到决策，不重发');
    this.timer=Date.now();
    while(!this.receipt&&!this.closed&&Date.now()-this.timer<5500)await wait(35,undefined,{signal});
    const ack=this.receipt as DecisionAckMessage|undefined;
    this.current=undefined;
    if(!ack||ack.fallbackUsed||ack.executedActionId!==id)throw Error('未收到匹配的操作回执，不重发');
    if(ack.ok!==true||ack.status!=='submitted'){
      if(this.decision||/过期|变化/.test(ack.fallbackReason??''))return false;
      throw Error('操作被拒 '+tidy(ack.fallbackReason,42));
    }
    this.pulse=Date.now();
    if(!this.end&&!/^(?:choice:|search:|soul:)/.test(id))this.played=true;
    return true;
  }
  close(){
    if(this.closed)return;
    this.closed=true;this.armed=false;this.decision=undefined;
    if(this.opened){
      this.server.send({type:'config_update',...settings(false)});
      return this.server.stop().catch(()=>{});
    }
  }
}
