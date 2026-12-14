import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import type { World, WorldHost, WorldWebUiDecl, ToolDef, ToolOutcome } from 'cortico/core/types.ts';
import { nowIso } from 'cortico/core/util.ts';
import { GameBridge, type Bridge, type Frame } from './bridge.ts';
import { brief, compact, project, newHistory, select, checkValues, type Scene } from './decision.ts';
import { JIUGUI_CONFIG_GROUP, type JiuguiConfigSection } from './config.ts';
import { DrawTracker, PairBook, type Pair } from './wines.ts';
import { confirmed,readCard } from './cards.ts';
import { acceptDeal } from './board-info.ts';
import {transition,waitingForChange,type Transition} from './progress.ts';
import {ShowNotes} from './show-notes.ts';
import {Connection} from './native-link.ts';
import {board,pick,tidy,atTable,roomDoor,tableFocus,freeAtBar,type Brief,type Option} from './native-board.ts';
import {route,rackText} from './navigation.ts';
import {inspect} from '../setup/bridge-manager.ts';
import {addLookKeys,afterGameExit,disableCursorSnap} from './camera.ts';
import {stairs} from './stairs.ts';

const prompt=fileURLToPath(new URL('./ENV_PROMPT.md',import.meta.url));
const none={type:'object',properties:{},additionalProperties:false};
export const JIUGUI_TOOL_DECLS: ReadonlyArray<Omit<ToolDef,'handler'>> = [
  {name:'jiugui_state',description:'酒鬼女神的酒诡，查看接手状态与最近一帧文字。',tags:['read','snapshot'],parameters:none},
  {name:'jiugui_stop',description:'停止本次接手，保留游戏窗口。',tags:['act'],parameters:none,barrierAfter:true},
  {name:'jiugui_act',description:'仅手动工具模式。按最近简报的序号和可用码提交一步。',tags:['act'],barrierAfter:true,interruptible:true,
    parameters:{type:'object',properties:{turn:{type:'string'},code:{type:'string'}},required:['turn','code'],additionalProperties:false}},
];

type Lease = {
  mode:'play'|'manual'|'step'|'explore'; abort:AbortController; start:number; game?:string;
  last?:{frame:Frame;scene:Scene;turn:string;allowNew:boolean}; history:ReturnType<typeof newHistory>;
  count:number; previous:string; same:number; blanks:number; lastImage:number; revealed?:(string|undefined)[];
  ticket?:string; deadline?:number; failures:number; armed?:boolean; draws?:DrawTracker; intent?:string;
  cutsceneSince?:number; named?:boolean; played?:boolean; finishing?:boolean; overview?:boolean;
  pendingSeat?:ReturnType<typeof newHistory>['changedOne'];
  pending?:Transition; recenters?:number; refreshed?:boolean;
  hostNotes?:ShowNotes; matches:1|2|'continuous'; match:number; firstStep:number;
};
type Options={cfg:JiuguiConfigSection; timezone:string; bridge?:Bridge; replaySocket?:string; sleep?:(ms:number,signal:AbortSignal)=>Promise<void>};
const sameAction=(recent:string[])=>recent.length>=3 && new Set(recent.map(t=>t.split('(')[0])).size===1;
const updateView=(s:Lease)=>s.count-s.lastImage>=4 || (s.history.mode==='explore' && s.count>s.lastImage &&
  /大左转|大右转|抬头|低头|交互/.test(s.history.recent.at(-1)??''));
const emptyStatus='未接手';
const label='酒鬼女神的酒诡';
const error=(e:unknown)=> (e instanceof Error?e.message:String(e)).replace(/[\r\n]+/g,' ').slice(0,160);

export class JiuguiWorld implements World {
  readonly id='jiugui';
  private host?:WorldHost;
  private readonly bridge:Bridge;
  private lease?:Lease;
  private timer?:NodeJS.Timeout;
  private busy=false;
  private status=emptyStatus;
  private text='';
  private lastAction='';
  private steps=0; private images=0;
  private lastBriefChars=0;
  private notes:string[]=[];
  private sleep:(ms:number,signal:AbortSignal)=>Promise<void>;
  constructor(private options:Options) {
    this.bridge=options.bridge??new GameBridge(()=>this.release('F8 已交还'));
    this.sleep=options.sleep??((ms,signal)=>delay(ms,undefined,{signal}));
  }
  private get cfg(){return this.options.cfg;}
  private paused(){return (this.host as (WorldHost & {isPaused?:()=>boolean})|undefined)?.isPaused?.()===true;}
  private live(s:Lease) {
    return this.host && this.lease===s && this.cfg.allowControl===true && !this.paused() && !s.abort.signal.aborted && Date.now()-s.start<75*60000 && (s.deadline===undefined || Date.now()<s.deadline);
  }
  private require(s:Lease) { if(!this.live(s)) throw Error('接手已暂停、过期或权限已撤回'); }
  private newGameAllowed(s:Lease){
    if(!s.ticket)return this.cfg.allowNewGame===true;
    return s.named===true && s.armed===false && this.cfg.allowNamedNewGame===true;
  }
  envPromptVars(){return {};}
  private shows?:ReturnType<typeof setInterval>;
  private cursor=0;
  private tickets=new Set<string>();
  private pairs=new PairBook();
  async start(host:WorldHost){
    this.host=host;
    if(!this.options.bridge)afterGameExit(msg=>{this.notes.push(msg);});
    if(!host.store)return;
    this.pairs=new PairBook();
    for(const row of host.store.range({source:this.id,origin:'internal',limit:200})) {
      if(row.type==='jiugui.draw' && row.senderKey===this.id)this.pairs.add(row.meta as Partial<Pair>);
    }
    this.cursor=host.store.latestCursor();
    this.shows=setInterval(()=>{try{this.pollShow();}catch{if(this.lease?.ticket)this.release('单场状态无法核对');}},450);
    this.shows.unref();
  }
  async stop(){
    clearInterval(this.shows);
    if(this.lease?.ticket && this.host?.store){
      const ticket=this.lease.ticket;
      const stopped=this.host.store.range({source:'livecontrol',origin:'internal',fromCursor:this.cursor+1,limit:12})
        .some(e=>e.type==='livecontrol.game'&&e.senderKey==='livecontrol'&&e.meta?.game==='jiugui'&&e.meta.ticket===ticket&&e.meta.phase==='stop');
      if(stopped)this.release('本场收回操作',true);
    }
    this.release('World 已停用');this.host=undefined;
  }
  private receipt(ticket:string,phase:'prepared'|'started'|'ended',reason:string){
    void this.host?.pushEvent({source:this.id,type:'jiugui.session',origin:'internal',senderKey:this.id,
      ts:nowIso(this.options.timezone),text:reason,meta:{ticket,phase}}, {deliver:false,trigger:'piggyback'}).catch(()=>{});
  }
  private pollShow(){
    const store=this.host?.store;
    if(!store)return;
    const toCursor=store.latestCursor();
    if(toCursor<=this.cursor)return;
    const rows=store.range({source:'livecontrol',origin:'internal',fromCursor:this.cursor+1,toCursor,limit:12});
    this.cursor=toCursor;
    for(const row of rows){
      const meta=row.meta, ticket=meta?.ticket;
      if(row.type!=='livecontrol.game'||row.source!=='livecontrol'||row.origin!=='internal'||row.senderKey!=='livecontrol'||
          meta?.game!=='jiugui'||typeof ticket!=='string'||!/^[0-9a-f-]{36}$/.test(ticket))continue;
      if(meta.phase==='stop'){
        this.tickets.add(ticket);
        if(this.lease?.ticket===ticket)this.release('本场收回操作',true);
        continue;
      }
      const age=Date.now()-Date.parse(row.ts);
      if(!(age>=0&&age<15000)||typeof meta.endsAt!=='number'||
          !(meta.endsAt>Date.now()&&meta.endsAt<=Date.now()+180*60000))continue;
      if(rows.some(e=>e.meta?.ticket===ticket&&e.meta?.phase==='stop'))continue;
      if(meta.phase==='start'){
        const s=this.lease;
        if(s?.armed && s.game && s.ticket===ticket && s.deadline===meta.endsAt && s.matches===(meta.matches??1) && this.live(s)) {
          s.named=s.named===true && meta.named===true;
          s.armed=false;this.receipt(ticket,'started','已核实输出，开始本局');
        }
        continue;
      }
      if(meta.phase!=='prepare'||this.tickets.has(ticket))continue;
      this.tickets.add(ticket);
      try{if(meta.matches!==undefined&&meta.matches!==1&&meta.matches!==2&&meta.matches!=='continuous')throw Error('接手局数无效');
        this.begin('play',ticket,meta.endsAt,meta.named===true,meta.matches==='continuous'?'continuous':meta.matches===2?2:1);}
      catch(e){this.receipt(ticket,'ended',error(e));}
    }
  }
  private view(){
    return {active:!!this.host,allow:this.cfg.allowControl,newGame:this.cfg.allowNewGame,namedNewGame:this.cfg.allowNamedNewGame===true,closeAfterMatch:this.cfg.closeAfterMatch!==false,mode:this.lease?.mode||'',status:this.status,
      match:this.lease?.match,matches:this.lease?.matches,steps:this.steps,images:this.images,text:this.text,last:this.lastAction,chars:this.lastBriefChars,notes:[...this.notes],paused:this.paused()};
  }
  private summary() {
    const s=this.lease;
    return [this.status,'操作'+(this.cfg.allowControl?'开':'关'),'新局'+(this.cfg.allowNewGame?'开':'关'),
      this.manual?'turn='+this.manual.turn:s?.mode==='manual' && s.last?'turn='+s.last.turn:'',this.lastAction,this.text].filter(Boolean).join(' | ');
  }
  tools():ToolDef[]{
    return [
      {...JIUGUI_TOOL_DECLS[0],handler:async()=>this.summary()},
      {...JIUGUI_TOOL_DECLS[1],handler:async()=>{this.release('已交还');return this.status;}},
      {...JIUGUI_TOOL_DECLS[2],handler:async(args,ctx):Promise<ToolOutcome>=>{
        const s=this.lease;
        const manual=this.manual;
        if(manual&&s?.mode==='manual'&&manual.turn===args.turn&&typeof args.code==='string'&&!ctx.signal?.aborted&&manual.valid()){
          if(!pick(manual.menu,args.code))return {failed:true,text:'不在可用列表或缺少付费理由'};
          this.manual=undefined;manual.send(args.code);return {text:'已提交待核实，未确认执行'};
        }
        if(!s || s.mode!=='manual' || !s.last || this.busy || s.last.turn!==args.turn || typeof args.code!=='string' || ctx.signal?.aborted)
          return {failed:true,text:'无手动接手权、旧序号或已有操作'};
        this.busy=true;
        const cancel=()=>this.release('手动操作中断，结果待核实');
        ctx.signal?.addEventListener('abort',cancel,{once:true});
        try {
          await this.submit(s,args.code);
          if(this.live(s)) await this.observe(s);
          return {text:this.summary()};
        } catch(e) {
          if(this.lease===s) this.release(error(e));
          return {failed:true,text:this.status};
        } finally {ctx.signal?.removeEventListener('abort',cancel);this.busy=false;}
      }},
    ];
  }
  webUi():WorldWebUiDecl {
    return {
      label,config:[JIUGUI_CONFIG_GROUP],lamps:[{label:'接手',state:this.lease?'online':'offline',hint:this.status}],
      badges:[{label:'操作',value:this.cfg.allowControl?'允许':'关闭'},{label:'本局决策',value:this.steps}],
      panels:[{id:'play',title:'游戏接手',description:'桌面可自由切换。局面用文字，场景图可关。F8 停止。'}],
      promptDocs:[{key:'worlds.jiugui.envPrompt',title:label+' · 环境提示词',description:'单局状态与控制范围',role:'envPrompt',path:prompt,vars:[]}],
      invoke:async(panel,method)=>{
        if(panel!=='play') throw Error('未知面板');
        if(method==='status') return this.view();
        if(method==='stop') {this.release('操作者已收回');return this.view();}
        if(method==='continuous'){this.begin('play',undefined,undefined,false,'continuous');return this.view();}
        if(method==='playTwo'){this.begin('play',undefined,undefined,false,2);return this.view();}
        if(method==='play'||method==='manual'||method==='step'||method==='explore') {
          this.begin(method);return this.view();
        }
        throw Error('未知操作');
      },
    };
  }

  private event(kind:'state'|'end'|'input',text:string,manual=false) {
    const host=this.host;
    if(!host)return;
    void host.pushEvent({type:'jiugui.'+kind,source:this.id,ts:nowIso(this.options.timezone),senderKey:this.id,origin:'external',text},
      manual?{trigger:'debounce'}:{trigger:'piggyback',deliver:false}).catch(()=>{});
  }
  private release(reason:string,endShow=false) {
    const s=this.lease;
    if(this.timer)clearInterval(this.timer);
    this.timer=undefined;
    this.lease=undefined;
    this.manual=undefined;
    void this.wire?.close();this.wire=undefined;
    s?.abort.abort();
    const ended=endShow && s?.mode==='play' && !s.armed && !s.finishing &&
      !!s.game && this.cfg.closeAfterMatch!==false && this.cfg.allowControl && !this.paused();
    this.bridge.close(ended);
    const restore=this.temporaryKeys;
    this.temporaryKeys=false;
    if(restore)afterGameExit(msg=>{this.notes.push(msg);});
    if(s) {
      this.status=reason;
      if(s.ticket)this.receipt(s.ticket,'ended',reason);
      this.event('end',reason+' · '+this.steps+'步',s.mode==='manual');
    }
  }
  private begin(mode:Lease['mode'],ticket?:string,deadline?:number,named=false,matches:1|2|'continuous'=1) {
    if(!this.host||this.paused()||this.cfg.allowControl!==true) throw Error('请启用 World、恢复运行并允许操作');
    if(this.lease||this.busy) throw Error('正在接手');
    if(mode!=='manual'&&!this.host.cognition) throw Error('当前 Persona 不支持单步认知，可用手动工具模式');
    const s:Lease={mode,ticket,deadline,matches,match:1,firstStep:0,failures:0,abort:new AbortController(),start:Date.now(),history:newHistory(),count:0,previous:'',same:0,blanks:0,lastImage:-4};
    s.named=named;
    if(ticket)s.hostNotes=new ShowNotes();
    s.history.pairs=this.pairs;
    s.history.canDismiss=mode==='play';
    if(mode==='play')s.draws=new DrawTracker();
    this.steps=this.images=this.lastBriefChars=0;
    this.notes=[];this.text=this.lastAction='';this.lease=s;this.status='等待游戏连接';
    this.timer=setInterval(()=>{
      if(this.lease!==s)return;
      if(!this.live(s))this.release('已暂停、超时或撤销',Date.now()-s.start>=75*60000||
        (s.deadline!==undefined&&Date.now()>=s.deadline));
      else if(s.finishing && this.cfg.closeAfterMatch===false)this.release('已取消结算后退出');
    },100);
    this.timer.unref();
    this.busy=true;
    void this.run(s).catch(e=>{if(this.lease===s)this.release(error(e));}).finally(()=>{this.busy=false;});
  }
  private wire?:Connection;
  private temporaryKeys=false;
  private manual?:{turn:string; valid:()=>boolean; menu:Brief; send:(response:string)=>void};
  private async answer(s:Lease,m:Brief,valid:()=>boolean,frame?:Frame){
    this.require(s);
    if(s.count-s.firstStep>=Math.min(480,this.cfg.maxSteps))throw Error('达到本局决策上限');
    this.text=m.text;
    const signal=s.abort.signal;
    let input=m.input;
    if(s.mode==='manual'){
      const turn=crypto.randomUUID().slice(0,10);
      this.status='等待手动工具';
      const result=await new Promise<string>((send,reject)=>{
        this.manual={turn,menu:m,valid,send};
        this.event('state','turn='+turn+' '+m.text,true);
        const stop=()=>{clearInterval(t);reject(Error('已交还'));};
        const t=setInterval(()=>{if(!valid())stop();},500);t.unref();
        this.manual.send=code=>{clearInterval(t);signal.removeEventListener('abort',stop);send(code);};
        signal.addEventListener('abort',stop,{once:true});
      });
      this.manual=undefined;
      return valid()?pick(m,result):undefined;
    }
    if(frame?.thumb && this.cfg.allowSceneImage && s.count-s.lastImage>=4 && this.host?.modelFacts.accepts('image/jpeg')){
      const bytes=Buffer.from(frame.thumb,'base64');
      if(bytes.length>0&&bytes.length<180000){
        const event=await this.host.pushEvent({type:'jiugui.view',source:this.id,senderKey:this.id,origin:'external',ts:nowIso(this.options.timezone),
          text:'当前场景',blobs:[{bytes,mime:'image/jpeg',name:'jiugui.jpg',fallbackText:'场景'}]}, {deliver:false});
        this.require(s);
        const h=event.blobs?.[0]?.handle;
        if(this.cfg.allowSceneImage&&h?.startsWith('log:')){input+='\n@frame '+h;s.lastImage=s.count;this.images++;}
      }
    }
    for(let n=0;n<3;n++){
      if(!valid())return;
      const retry=n?input.replace('\n---\n',' 只回列表编号，付费须附中文理由。\n---\n'):input;
      if(retry.length>1250)throw Error('本步超过文本预算');
      this.lastBriefChars=retry.length;this.status=n?'重请香草选择，尚未执行':'等待香草决策';
      const timeout=AbortSignal.timeout(35000);
      try{
        const req={brief:retry,tools:[],hint:{rounds:1},signal:AbortSignal.any([signal,timeout])};
        const reply=await this.host!.cognition!.request(req);
        this.require(s);
        if(!valid())return;
        if(timeout.aborted)throw Error('本次选择超时');
        if('error' in reply)throw Error('决策失败 '+reply.error);
        const action=pick(m,reply.text);
        if(!action)throw Error('无效编号或缺少付费理由');
        return {...action,why:action.cost?reply.text.trim().slice(action.code.length,50):''};
      }catch(e){
        this.require(s);
        if(!valid())return;
        if(n===2)throw e;
        await delay(550*(n+1),undefined,{signal});
      }
    }
  }
  private async runConnected(s:Lease){
    const signal=s.abort.signal;
    const pause=(ms:number)=>delay(ms,undefined,{signal});
    const ctl=(command:Parameters<Bridge['request']>[0])=>this.bridge.request(command,signal);
    const report=(message:string,comment=false)=>{
      if(!this.live(s))return;
      this.notes.push(message);this.notes=this.notes.slice(-18);
      this.event('state',message,Boolean(s.ticket&&!s.armed&&comment));
    };
    const submitted=(a:Option,ok:boolean,detail='')=>{
      this.steps=++s.count;
      this.lastAction=a.code+' '+a.labelZh+(ok?' 已受理':' 已过期，未重发')+(detail?' '+detail:'');
      this.notes.push(this.steps+' '+this.lastAction);this.notes=this.notes.slice(-18);
      this.event('input',this.lastAction);
    };
    this.status='核对游戏桥接';
    const replay=this.options.bridge?this.options.replaySocket:undefined;
    if(!replay){
      const install=await inspect();
      this.require(s);
      if(install.status!=='installed')throw Error('游戏端桥接未就绪。'+install.note);
      if(!install.gameRunning&&s.mode==='play'){
        this.temporaryKeys=Boolean(addLookKeys());
        this.temporaryKeys=disableCursorSnap()||this.temporaryKeys;
      }
    }
    const link=this.wire=new Connection(reason=>{if(this.lease===s&&!s.finishing)this.release(reason);},report,replay);
    await link.start();
    this.require(s);
    if(s.mode==='play'){
      const result=await ctl({op:'prepare'});
      if(!['closed','background','ready'].includes(result.status))throw Error(result.error||'游戏未启动');
    }
    this.status='等待游戏内连接';
    let checkAt=0,hiddenSince=0,resumedAt=0;
    const check=async(force=false)=>{
      this.require(s);
      if(!force&&Date.now()<checkAt)return;
      const v=await ctl({op:'status'});this.require(s);
      if(v.status==='closed'&&!s.game)return;
      if(!['ready','background'].includes(v.status)||!v.game||s.game&&v.game!==s.game)throw Error(v.error||'游戏窗口已关闭或更换');
      const stamp=Date.now();
      if(v.status==='background'){
        if(!hiddenSince)hiddenSince=stamp;
      }else if(hiddenSince){
        // The same window became drawable again. Require a fresh state before using input.
        resumedAt=stamp;hiddenSince=0;
      }
      s.game=v.game;checkAt=stamp+1500;
    };
    while(!s.game||!link.ready||!link.state){
      if(Date.now()-s.start>105000)throw Error('游戏未完成连接，没有切换到桌面操作');
      await check(true);await pause(350);
    }
    if(s.ticket){
      s.armed=true;
      const expiry=Date.now()+60000;
      this.status='连接就绪，等待本场画面和输出核实';
      this.receipt(s.ticket,'prepared','游戏窗口和桥接就绪，尚未授权输入');
      while(s.armed){
        if(Date.now()>expiry)throw Error('未核实本场输出');
        await check();await pause(150);
      }
    }
    this.require(s);
    if(s.mode==='explore'&&atTable(link.state))throw Error('已在对局中，只探索不接手');
    if(!replay){
      const protection=await ctl({op:'protect'});this.require(s);
      if(protection.status!=='ready'||protection.game!==s.game)throw Error('未核实本游戏的光标保护，未接手');
      report('本场光标保护已核实');
    }
    link.arm();
    report('游戏内连接已核实，香草自主选择。');
    let entered=false,afterLevel:boolean=false,nextScene=Date.now()+1200,prevScene='',tries=0,transitionAt=Date.now();
    let stoppedAt=0,bad='',repeats=0,seenTurn='',keptRack='';
    const seen=new Set<string>();
    const timeout=()=>Date.now()-Math.max(transitionAt,link.pulse);
    while(this.live(s)){
      await check();
      if(s.mode==='step' && s.count>0){await pause(720);this.release('单步完成');return;}
      const now=Date.now(),state=link.state!;
      // Native decisions can continue without a visible frame. A minimized
      // game with no fresh decision is not a stalled or completed match.
      if(hiddenSince && (!link.decision || now-link.messageAt>13000)){
        this.status='画面暂不可用，保留本局并等待原窗口恢复';
        await pause(400);continue;
      }
      if(resumedAt){
        if(link.messageAt<resumedAt && (!link.end||link.decision)){
          if(now-resumedAt>24000)throw Error('窗口恢复后未收到新状态，未重发');
          await pause(150);continue;
        }
        transitionAt=now;if(stoppedAt)stoppedAt=now;
        if(link.decision)link.pendingAt=now;
        resumedAt=0;
      }
      s.played=link.played;
      const more=s.matches==='continuous'||s.match<s.matches;
      if(link.end&&!stoppedAt){stoppedAt=now;report(more?'第'+s.match+'局结算中，保留当前窗口。':'只推进收尾，不接下一场。');}
      if(stoppedAt&&now-stoppedAt>140000)throw Error('本轮结束，等级页未确认，未续局');
      if(now-link.messageAt>24000)throw Error('游戏端状态中断，未重发');
      if(state.uiFocus?.isDangerSaveResetModal||state.uiFocus?.isSettingConfirmModalOpen)throw Error('已阻止存档或设置确认');
      if(s.mode==='explore'&&(atTable(state)||tableFocus(state)))throw Error('已进入对局，探索停止');
      const d=link.decision;
      if(d){
        if(d.legalActions.some(a=>a.actionId.startsWith('search:'))&&(link.played||!roomDoor(state))){
          if(now-link.pendingAt>350)link.decision=undefined;
          await pause(80);continue;
        }
        if(!link.valid(d)||now-link.pendingAt<175){
          if(now-link.pendingAt>13500)throw Error('不同步的决策回合，未重放');
          await pause(80);continue;
        }
        if(s.mode==='explore'&&d.legalActions.some(a=>!a.actionId.startsWith('search:')))throw Error('只探索，不提交剧情或购买选择');
        if(seen.has(d.turnToken))throw Error('回合令牌重复');
        const m=board(state,d,this.pairs,Boolean(link.end),link.recent);
        const valid=()=>Boolean(this.live(s)&&link.valid(d));
        if(m.choices.some(c=>c.actionId==='rack:confirm')&&!state.rackPreview?.bottles?.length){
          const scan=await ctl({op:'scan'});
          if(!valid())continue;
          const visible=scan.game===s.game?rackText(scan):'';
          if(visible){
            m.text=visible+'\n'+m.choices.map(c=>c.code+'='+c.labelZh).join(' ');
            m.input='根据当前画面选酒，只回编号。未核实报价，不换酒。\n---\n'+m.text;
          }
        }
        if(d.legalActions.length===1 && d.legalActions[0]?.actionId==='search:spot_15'){
          m.text='厕所·抬头转身走楼梯，见返回吧台才能交互。\n1=走到门前并返回吧台';
          m.input='选择本次寻路目标，只回编号。\n---\n'+m.text;
        }
        const a=await this.answer(s,m,valid);
        if(!a||!valid())continue;
        this.require(s);
        const key=[state.round,state.turn,state.cupOrderEpoch,state.player?.coins,state.player?.drunk,state.discardSelectedCount,state.player?.tricks?.length,a.actionId].join('/');
        if(key===seenTurn&&++repeats>3)throw Error('动作后状态没有推进，未继续重复');
        if(key!==seenTurn)repeats=0;
        seenTurn=key;
        seen.add(d.turnToken);
        if(a.actionId==='search:spot_15'){
          const moved=await stairs({game:s.game!,ctl,pause,
            alive:()=>Boolean(this.live(s) && !link.played && link.decision===d && link.state && roomDoor(link.state)),
            report:(text)=>{this.status=text;report(text);},
            ask:async(menu,frame)=>{
              const pick=await this.answer(s,menu,valid,frame);
              if(pick)submitted(pick,true);
              return pick?.actionId;
            }});
          if(link.decision===d)link.decision=undefined;
          submitted(a,moved);transitionAt=Date.now();nextScene=transitionAt+2200;
          await pause(650);continue;
        }
        const ok=await link.choose(d,a.actionId,signal);
        this.require(s);
        submitted(a,ok,'why' in a?String(a.why):'');
        if(ok){entered=true;transitionAt=Date.now();}
        this.status='等待游戏反馈';nextScene=Date.now()+1350;
        await pause(220);
        continue;
      }
      const quiet=timeout();
      this.status=link.end?'等待本局等级结算':link.detail||'等待可选动作';
      if(quiet>100000)throw Error('局面长时间未推进，已交还 '+link.detail);
      if(link.played)afterLevel=false;
      const inPlay=atTable(state)&&!afterLevel&&!link.end&&!state.uiFocus?.dialogueWaitingForNext;
      if(now<nextScene || inPlay&&quiet<7800){await pause(180);continue;}
      nextScene=now+(inPlay?3200:950);
      const f=await ctl({op:'scan',preview:!link.played&&!tableFocus(state)&&s.count-s.lastImage>=4 && this.cfg.allowSceneImage===true});
      this.require(s);
      if(link.decision)continue;
      if(f.status==='background'||f.status==='blank'){
        this.status=f.status==='background'?'游戏仍连接，等待场景画面':'场景加载中';
        await pause(630);continue;
      }
      if(f.status!=='ready'||f.game!==s.game||!f.frame)throw Error(f.error||'未能核对游戏窗口');
      let scene=route(f,link.state!,{afterLevel,played:link.played,ended:!!link.end,allowNew:this.newGameAllowed(s),entered,explore:s.mode==='explore',tries,quiet});
      const advancing=scene.close && s.mode==='play' && more;
      if(advancing){
        // Wait for a real level result and a checkable OK/new-game button.
        // The bridge rechecks the exact frame and window before accepting prior.
        if(!link.end || !link.played || now-stoppedAt<1000)continue;
        scene=route(f,link.state!,{played:false,ended:false,allowNew:this.newGameAllowed(s),
          entered:false,explore:false,tries:0,quiet});
        if(scene.stop)throw Error(scene.stop);
        if(scene.menu?.choices[0]?.actionId!=='prior')continue;
      }
      if(scene.close){
        const result=link.end||'已到本局等级结算';
        if(s.mode!=='play'||this.cfg.closeAfterMatch===false){this.release(result);return;}
        this.status='等待等级页稳定后关闭';s.finishing=true;
        await link.close();this.require(s);
        const r=await ctl({op:'finish',frame:f.frame});this.require(s);
        if(r.status==='rejected'&&/结算页变化|未稳定/.test(r.error??'')){
          const again=await ctl({op:'scan'});this.require(s);
          if(again.game===s.game && again.lines?.[0]?.t==='本局结束 等级结算'&&again.frame){
            Object.assign(r,await ctl({op:'finish',frame:again.frame}));
          }
        }
        this.text=this.status=result+'，'+(r.status==='closed'&&r.game===s.game?'游戏已正常退出':r.status==='sent'?'已请求退出，待确认':'未确认退出 '+(r.error??r.status));
        this.release(this.text);return;
      }
      if(scene.stop)throw Error(scene.stop);
      if(s.match>1&&!link.played && scene.menu?.choices[0]?.actionId==='prior'){
        // A delayed redraw must not confirm the same level twice.
        if(quiet>15000)throw Error('结算确认后未推进，未重复点击');
        continue;
      }
      const rackId=[state.round,state.turn,state.cupOrderEpoch].join('/');
      if(scene.menu?.choices[0]?.actionId==='rackKeep'&&rackId===keptRack)throw Error('保留选酒后没有推进，未重复提交');
      if(!scene.menu&&!scene.key){
        if(quiet>5200&&f.lines?.length)this.text=tidy(f.lines.map(x=>x.t).join(' '),145);
        await pause(400);continue;
      }
      const approaching:boolean=afterLevel && scene.menu?.choices[0]?.actionId==='up';
      const before=link.state!, valid=():boolean=>Boolean(this.live(s)&&!link.decision && (!approaching || (link.state && freeAtBar(link.state))) && link.state?.inMatch===before.inMatch &&
        link.state?.phase===before.phase && link.state?.uiFocus?.dialogueRequestId===before.uiFocus?.dialogueRequestId &&
        link.state?.uiFocus?.activeWidgetClass===before.uiFocus?.activeWidgetClass);
      const a=scene.menu ? await this.answer(s,scene.menu,valid,scene.image?f:undefined):
        {code:'·',actionId:scene.key!,labelZh:scene.text!,cost:0};
      if(!a||!valid())continue;
      const key=a.actionId;
      if(key==='wait'){submitted(a,true);await pause(1350);continue;}
      if(prevScene===a.labelZh)tries++;else{prevScene=a.labelZh;tries=1;}
      if(tries>9&&key!=='ok')throw Error('场景交互未推进，已停止重复');
      if(key==='prior' && f.lines?.[1]?.t==='结局页新游戏'&&!this.newGameAllowed(s))throw Error('新游戏权限已撤销');
      this.require(s);
      const intro=key==='new'||(key==='prior' && f.lines?.[1]?.t==='结局页新游戏');
      if(intro){
        if(!this.newGameAllowed(s))throw Error('新游戏权限已撤销');
        link.watchIntro();
      }
      const sent=await ctl({op:'navigate',key,frame:f.frame,ms:/^(up|left|right|down)$/.test(key)?630:100});
      this.require(s);
      if(sent.status==='rejected'){
        if(intro)link.arm();
        if(sent.error===bad&&tries>=4)throw Error(sent.error||'重复拒绝');
        bad=sent.error??'';
        report('未执行 '+bad);await pause(580);continue;
      }
      if(sent.status!=='sent'||sent.game!==s.game)throw Error(sent.error||'窗口操作结果未知，未重发');
      if(key==='prior')afterLevel=!intro;
      if(key==='next')afterLevel=false;
      if(advancing){
        const result=link.end;
        link.nextMatch();
        s.match++;s.firstStep=s.count;s.played=false;s.lastImage=s.count-4;
        s.draws=new DrawTracker();if(s.ticket)s.hostNotes=new ShowNotes();
        stoppedAt=0;bad='';repeats=0;seenTurn='';keptRack='';prevScene='';tries=0;
        report('第'+(s.match-1)+'局 '+result+'。原窗口继续第'+s.match+'局。',true);
      }
      if(intro){
        // Native play stays disarmed until the known opening prompt has disappeared.
        const expires=Date.now()+24000;
        let skipped=false;
        while(true){
          await pause(320);await check();
          this.require(s);
          if(!this.newGameAllowed(s))throw Error('新游戏权限已撤销，停止处理过场');
          if(Date.now()>expires)throw Error('未核实新游戏过场，不继续输入');
          const state=link.state!;
          if(state.uiFocus?.isDangerSaveResetModal && !state.uiFocus?.isSettingConfirmModalOpen)
            throw Error('存档确认，未操作');
          if(!state.uiFocus?.isSettingConfirmModalOpen && !state.uiFocus?.isDangerSaveResetModal &&
             link.messageAt>now && (skipped||(!state.playerBusted&&!state.femmeBusted && (state.turn??0)===0 && atTable(state))))break;
          if(skipped)continue;
          const r=await ctl({op:'intro'});this.require(s);
          if(r.game!==s.game||!['sent','blank','background'].includes(r.status))
            throw Error('未能确认过场按钮，已停止');
          if(r.status==='sent'){
            skipped=true;report('已确认跳过首场过场');
            await pause(950);
          }
        }
        link.arm();
      }
      if(key==='rackKeep'){keptRack=rackId;link.played=true;}
      if(scene.menu)submitted(a,true);else report(a.labelZh);
      if(['continue','prior','new'].includes(key)||key==='up'&&s.mode==='play')entered=true;
      transitionAt=Date.now();
      nextScene=Date.now()+(['continue','prior','new','next'].includes(key)?3800:Math.max(800,this.cfg.settleMs));
    }
  }
  private async run(s:Lease) {
    // Only injected replay fixtures exercise the archived OCR desk driver.
    if(!this.options.bridge||this.options.replaySocket)return this.runConnected(s);
    const signal=s.abort.signal;
    if(s.ticket){
      this.require(s);
      const prep=await this.bridge.request({op:'prepare'},signal);
      if(!['closed','background','ready'].includes(prep.status))throw Error(prep.error||'启动前已取消');
    }
    while(this.live(s) && Date.now()-s.start<120000) {
      const status=await this.bridge.request({op:'status'},signal);
      this.require(s);
      if(status.status==='ready') {s.game=status.game;break;}
      if(status.status!=='closed'&&status.status!=='background') throw Error(status.error||'已停止');
      await this.sleep(900,signal);
    }
    if(!s.game) throw Error('等待游戏前台超时');
    if(s.ticket) {
      s.armed=true;
      const expiry=Date.now()+60000;
      this.status='窗口就绪，等待本场画面和输出核实';
      this.receipt(s.ticket,'prepared','游戏窗口已就绪，尚未提交输入');
      let nextStatus=Date.now()+660;
      while(s.armed && this.live(s) && Date.now()<expiry) {
        await delay(120,undefined,{signal});
        if(!s.armed || Date.now()<nextStatus)continue;
        const check=await this.bridge.request({op:'status'},signal);
        this.require(s);
        if(check.status!=='ready'||check.game!==s.game)throw Error(check.error||'等候时游戏窗口已变化');
        nextStatus=Date.now()+660;
      }
      this.require(s);
      if(s.armed)throw Error('未核实本场画面或输出，停止等待');
    }
    while(this.live(s)) {
      if(!await this.observe(s) || !s.last || s.mode==='manual') return;
      if(s.mode==='step' && s.count>0) {this.release('单步完成');return;}
      const available=s.last.scene.moves;
      // Read the visible hand before committing to a rule or deal. Never accept, reroll or play a card here.
      if(s.mode==='play' && !s.history.handChecked && !s.history.peek &&
          (s.last.scene.kind==='梵诡'||s.last.scene.kind==='搭配')){
        const hand=[...available].find(([,a])=>a.label==='查看手牌'||a.label==='看手牌');
        const line=hand && s.last.frame.lines?.[hand[1].index??-1];
        if(hand && line?.t==='查看手牌' && Math.abs(line.x-906)<45 && Math.abs(line.y-482)<35){
          await this.submit(s,hand[0]);continue;
        }
      }
      const intent=s.intent;
      s.intent=undefined;
      if(intent && s.mode==='play'){
        const play=[...available].find(([,a])=>a.label==='出这张牌');
        if(play && confirmed(s.last.frame,intent)){
          await this.submit(s,play[0]);continue;
        }
      }
      if(s.last.scene.kind==='查牌' && s.mode==='play' && available.get('1')?.label==='返回'){
        await this.submit(s,'1');continue;
      }
      // A confirmed, read-only scoreboard has one way back. Retain its numbers for
      // the next actual choice. Unrecognised overlays are left to the model.
      if(s.mode==='play' && s.history.statusRequested && s.last.scene.kind==='查看状态' &&
         available.get('B')?.key==='click' && available.size===3 &&
         s.last.frame.lines?.some(l=>l.t.startsWith('状态一览')) &&
         !s.last.frame.lines.some(l=>l.option)){
        await this.submit(s,'B');continue;
      }
      // The native bridge checks the full-score marker again on a fresh capture.
      // Never advance a reward, a choice, an ordinary dialogue or a new game here.
      if(s.mode==='play' && s.played && s.last.scene.kind==='剧情' &&
         available.size===3 && available.get('F')?.label==='推进满度对白'){
        await this.submit(s,'F');continue;
      }
      if(s.last.scene.kind==='演出'){
        // 动画的等待不产生输入，也不占决策步数，仍然每帧检查前台、时限和撤销。
        s.last=undefined;
        this.status='等待演出结束';
        await this.sleep(1450,signal);continue;
      }
      if(available.size===3 && available.get('1')?.label==='弃牌' && s.last.scene.text.includes('已勾足')){
        await this.sleep(420,signal);
        await this.submit(s,'1');continue;
      }
      let input=brief(s.last.scene,s.history,s.mode==='explore');
      const {frame,scene}=s.last;
      if(s.failures)input+='\n上次未执行。'+(scene.moves.get('G')?.cost?
        '若仍付费，回G紧跟本屏'+(scene.kind==='梵诡'?'规则名和不利之处':'换酒理由')+'。不能只回G。':'重选一个可用码。');
      const review=s.history.readAgain && (scene.kind==='搭配' && /[?]度|余额\?|换酒费\?/.test(s.history.note+scene.text) ||
          scene.kind==='选杯' && /度数待核|种类\?/.test(scene.text) || scene.kind==='梵诡' && /余额\?|更改费\?/.test(scene.text));
      const unclear=review || frame.wheel || (scene.kind==='对局' && (!/[\u4e00-\u9fff]{3,}/.test(scene.text.split(' 可用')[0]) || scene.text.includes('未识别'))) || scene.kind==='探索/转场' || (scene.kind==='交互' && scene.moves.has('L')) || s.same>=2 ||
        (s.mode==='explore' && scene.kind!=='标题' && !/交谈|调查/.test(scene.text));
      if(frame.thumb && this.cfg.allowSceneImage && unclear && (updateView(s) || frame.wheel || scene.text.includes('受阻'))) {
        const bytes=Buffer.from(frame.thumb,'base64');
        if(bytes.length>0 && bytes.length<180000) {
          const event=await this.host!.pushEvent({type:'jiugui.view',source:this.id,senderKey:this.id,origin:'external',
            ts:nowIso(this.options.timezone),text:'游戏场景',blobs:[{bytes,mime:'image/jpeg',name:'jiugui.jpg',fallbackText:'本步场景'}]}, {deliver:false});
          this.require(s);
          const handle=event.blobs?.[0]?.handle;
          if(this.cfg.allowSceneImage && handle?.startsWith('log:')) {
            input+='\n@frame '+handle;
            s.lastImage=s.count;
            this.images++;
          }
        }
      }
      delete frame.thumb;
      if(input.length>1250)throw Error('本步超过文本预算');
      this.lastBriefChars=input.length;
      this.status='等待决策';
      const cognition=this.host?.cognition;
      if(!cognition)throw Error('未提供单步认知');
      const timeout=AbortSignal.timeout(35000);
      const request={brief:input,tools:[],hint:{rounds:1},signal:AbortSignal.any([signal,timeout])};
      let answer:string;
      try{
        const reply=await cognition.request(request);
        this.require(s);
        if(timeout.aborted)throw Error('决策超时');
        if('error' in reply) throw Error('决策失败 '+reply.error);
        if(!select(scene,reply.text))throw Error('无效动作码');
        answer=reply.text;
      }catch(e){
        this.require(s);
        if(++s.failures>2 || !/max_output_tokens|超时|无效动作码|429|网络|503|502|empty_generation/i.test(error(e)))throw e;
        this.status='未产生操作，重读画面';
        await this.sleep(1000*s.failures,signal);continue;
      }
      s.failures=0;
      await this.submit(s,answer);
    }
  }
  private async observe(s:Lease):Promise<boolean> {
    this.require(s);
    this.status='本机识字';
    let frame:Frame;
    do {
      frame=await this.bridge.request({op:'read',peek:s.mode==='play' && s.history.handChecked===true && !s.history.peek,
        enhance:s.mode==='play' && (s.pending?.hold===3 || s.blanks===4 || !!s.refreshed),
        overview:s.mode==='play' && !!s.overview && !s.intent,
        preview:s.mode!=='manual' && this.cfg.allowSceneImage===true &&
        (updateView(s) || (s.history.mode==='explore' && s.count>s.lastImage) || s.history.recent.some(t=>t.includes('天堂地狱'))) &&
        this.host!.modelFacts.accepts('image/jpeg')},s.abort.signal);
      this.require(s);
      if((frame.status==='ready'||frame.status==='blank') && frame.game!==s.game)
        throw Error('游戏窗口已变化，已停止');
      if(this.recentered(s,frame)){
        await this.sleep(950,s.abort.signal);continue;
      }
      if(frame.status==='blank' && frame.report==='overview' && s.overview){
        s.overview=false;continue;
      }
      if(frame.status!=='blank') {
        if(s.mode==='play' && s.pending && frame.status==='ready'){
          const why=waitingForChange(s.pending,frame);
          if(why){
            if(++s.pending.hold>42 || Date.now()-s.pending.since>60000)
              throw Error(why+'超时，未重复操作');
            this.status=why;
            await this.sleep(s.pending.hold<=3?480:980,s.abort.signal);continue;
          }
        }
        if(frame.status==='ready' && s.history.mode==='table' && s.blanks<7 &&
            !frame.lines?.some(l=>l.option || (!/^[、。,0一]?([看着查獅]?状态|查看状态)$/.test(l.t) &&
              /[\u4e00-\u9fff]{2}|TURN|WIN|LOSE|VICTORY|DEFEAT/i.test(l.t)))) {
          s.blanks++;await this.sleep(950,s.abort.signal);continue;
        }
        break;
      }
      if(++s.blanks>8)throw Error('长时间转场，已交还');
      await this.sleep(1100,s.abort.signal);
    } while(true);
    if(frame.status!=='ready'||frame.game!==s.game||!frame.frame)
      throw Error(frame.error||'游戏退出、失焦或已停止');
    s.blanks=0;s.refreshed=false;
    const allowNew=this.newGameAllowed(s);
    if(s.mode!=='play')delete frame.hand;
    const selectCup=frame.lines?.some(l=>l.option && l.y===681 && /^[左中右]杯$/.test(l.t));
    if(selectCup)checkValues(frame,s.revealed);
    else if(frame.cups || frame.lines?.some(l=>l.t.includes('就是它了') || l.t==='接受'))s.revealed=undefined;
    const scene=project(frame,s.history,allowNew);
    if(scene.kind!=='演出')s.pending=undefined;
    const evidence=s.draws?.observe(frame,scene.kind,s.history.note);
    if(evidence){
      this.pairs.add(evidence);
      void this.host?.pushEvent({source:this.id,type:'jiugui.draw',origin:'internal',senderKey:this.id,
        ts:nowIso(this.options.timezone),text:'单杯抽牌线索，待核实',meta:evidence},
        {deliver:false,trigger:'piggyback'}).catch(()=>{});
    }
    this.text=(s.history.note?s.history.note+' · ':'')+compact(scene);
    if(scene.halt) {
      let reason=scene.halt;
      if(s.mode==='play' && s.played && this.cfg.closeAfterMatch!==false && scene.kind==='结算' &&
          frame.lines?.[0]?.t==='本局结束 等级结算'){
        this.require(s);
        this.status='等待结算完成后退出游戏';
        s.finishing=true;
        const r=await this.bridge.request({op:'finish',frame:frame.frame},s.abort.signal);
        this.require(s);
        reason=r.game===s.game && r.status==='closed'?'本局结算，游戏已正常退出':
          r.game===s.game && r.status==='sent'?'本局结算，已请求退出，未确认关闭':
          '本局结算，未确认退出 '+(r.error??r.status);
        this.text=reason;
      }
      this.release(reason);return false;
    }
    if(s.mode==='explore' && (s.history.mode==='table' || /对决|拼酒|挑战/.test(scene.text))) {this.release('已进入对局，探索停止');return false;}
    if(scene.kind==='演出' && s.mode!=='manual'){
      s.cutsceneSince??=Date.now();
      if(Date.now()-s.cutsceneSince>=60000)throw Error('演出超过一分钟未结束，已交还');
      s.same=0;
    }else{
      s.cutsceneSince=undefined;
      if(scene.text===s.previous && !(frame.moved && s.history.mode==='explore')) s.same++; else s.same=0;
    }
    if(sameAction(s.history.recent) && s.same>=2 && !scene.text.includes('未识别'))throw Error('多次输入未见变化，已交还');
    if(s.same>=5) throw Error('连续多次未读到变化，交还操作');
    if(s.previous!==scene.text) this.event('state',this.text,s.mode==='manual');
    const hostNote=s.ticket && !s.armed && s.hostNotes?.update(scene,s.history);
    if(hostNote){
      void this.host?.pushEvent({source:this.id,type:'jiugui.state',senderKey:this.id,origin:'external',ts:nowIso(this.options.timezone),
        text:'游戏实况，供解说。'+hostNote.slice(0,112)}, {trigger:'debounce'}).catch(()=>{});
    }
    s.previous=scene.text;
    s.last={scene,frame,turn:frame.frame.slice(0,10),allowNew};
    this.status=s.mode==='manual'?'等待手动工具':'已观察';
    if(s.count>=Math.min(480,this.cfg.maxSteps)) {this.release('达到本局步数上限');return false;}
    return true;
  }

  private recentered(s:Lease,r:Frame){
    if(s.mode!=='play' || r.game!==s.game || r.status!=='rejected' || r.report!=='recenter')return false;
    s.recenters=(s.recenters??0)+1;
    if(s.recenters>2)throw Error('连续光标归中，未继续输入');
    s.intent=undefined;s.last=undefined;s.refreshed=true;
    this.status='光标归中，丢弃旧帧重读';
    return true;
  }

  private async submit(s:Lease,reply:string) {
    this.require(s);
    const obs=s.last;
    if(!obs) throw Error('缺少有效观察');
    const move=select(obs.scene,reply);
    if(!move) throw Error('决策不在可用动作内，未提交');
    if(obs.allowNew!==this.newGameAllowed(s)) throw Error('新局权限已更改');
    if(s.count>=this.cfg.maxSteps) throw Error('达到本局步数上限');
    s.last=undefined;
    this.steps=++s.count;
    const code=reply.trim().normalize('NFKC').toUpperCase().slice(0,1);
    if(code==='X') {this.release('已主动交还');return;}
    this.status='执行 '+move.label;
    const signal=s.abort.signal;
    let result='等待',report='';
    if(move.key) {
      this.require(s);
      const r=await this.bridge.request({op:'act',frame:obs.frame.frame,key:move.key,ms:move.ms,index:move.index},signal);
      this.require(s);
      if(r.status==='unknown') throw Error('输入结果未知，已停止且不重发');
      if(r.status!=='sent' || r.game!==s.game) {
        if(this.recentered(s,r))result='光标归中，未发';
        else {
          if(r.status!=='rejected' || (r.game && r.game!==s.game) || !/画面已切换|文字选项已变化/.test(r.error??''))throw Error(r.error||'游戏中断');
          result='已变，未发';
        }
      } else {result='已发';report=r.report?.slice(0,100)??'';s.recenters=0;}
    }
    if(code==='P'){
      s.history.readAgain=true;result='重新观察';
      if(s.history.handChecked && !s.history.peek)s.history.handChecked=false;
    }
    if(code==='G' && result==='已发')s.history.rerolls=(s.history.rerolls??0)+1;
    if(obs.scene.kind==='梵诡' && code==='G' && result==='已发' && move.cost)
      s.history.ruleSpend=(s.history.ruleSpend??0)+move.cost;
    if(result==='已发'){
      s.history.readAgain=false;
      if(s.mode==='play')s.pending=transition(obs.scene,move.label,Date.now(),
        s.history.card==='双杯双饮' && !s.history.doubleFirst,obs.frame.numbers?.[7],move.cost);
      s.overview=move.label==='出这张牌'||obs.scene.kind==='指定目标'||!!obs.frame.wheel;
      if(obs.frame.wheel && s.hostNotes){
        const seat=obs.scene.text.match(/转盘目标([左中右])杯/)?.[1];
        if(seat && /^停[红白]面/.test(move.label))s.hostNotes.watchWheel('左中右'.indexOf(seat),move.label.startsWith('停红')?9:-3);
      }
      if(obs.scene.kind==='指定目标' && /^[左中右]杯$/.test(move.label)){
        const prev=s.history.beforeTarget,seat=['左杯','中杯','右杯'].indexOf(move.label);
        const c=obs.frame.cups?.[seat],before=prev?.values[seat],value=c&&!c.hidden?c.value:undefined;
        const pool=s.history.note.split('洗牌前 ')[1];
        if(prev && prev.card===s.history.card && /^(恶魔的祝福|天堂地狱)$/.test(prev.card) &&
           !c?.conflict && !(before&&value&&before!==value) && pool && prev.deal===s.history.note){
          if(prev.original)s.history.changedOne={seat,old:value||before,pool};
          else if(s.pendingSeat?.pool===pool && s.pendingSeat.seat===seat)s.history.changedOne=s.pendingSeat;
        }
        s.pendingSeat=undefined;
      }
      if(obs.scene.kind==='选杯' && s.history.card==='双杯双饮' && /^[左中右]杯$/.test(move.label)){
        const index=['左杯','中杯','右杯'].indexOf(move.label), c=obs.frame.cups?.[index];
        const stats=s.history.note.match(/我(\d+)\/(\d+)/);
        const amount=c && !c.hidden && !c.conflict && c.value && /^-?\d{1,2}$/.test(c.value)?Number(c.value):undefined;
        if(!s.history.doubleFirst && stats)s.history.doubleFirst={me:+stats[1],cap:+stats[2],amount};
      }
      s.history.statusRequested=move.label==='查看状态';
      if(move.label==='接受搭配')acceptDeal(s.history);
      if(move.label==='接受')s.history.ruleSpend=undefined;
      if(move.label==='接受'||move.label.startsWith('改梵诡')){
        // A rule may change level thresholds, prices or even the hand.
        s.history.handChecked=false;s.history.peek=undefined;
      }
    }
    if(result==='已发'){s.history.canDismiss=false;s.intent=move.intent;}
    if(result==='已发' && (move.label==='接受搭配'||move.label==='出这张牌'||move.label==='推进满度对白'||
        obs.scene.kind==='选杯'&&/^[左中右]杯$/.test(move.label)))s.played=true;
    if(result==='已发' && (move.label==='查看手牌' || move.label==='看手牌'))s.history.handChecked=true;
    if(result==='已发' && (move.label==='接受搭配' || move.label==='接受' || move.label==='对决')){
      if(move.label!=='接受'){s.history.handChecked=false;s.history.peek=undefined;}
      s.history.rerolls=0;
    }
    if(result==='已发')s.draws?.sent(obs.frame,obs.scene.kind,move.label);
    this.lastAction=code+' '+move.label+' '+result+(move.why?' · '+move.why:'')+(report?' · '+report:'');
    this.notes=[...this.notes,this.steps+' '+this.lastAction+' · '+obs.scene.text.split(' 可用')[0].slice(0,85)].slice(-8);
    const selected=move.label==='出这张牌'?(obs.scene.text.match(/([\u4e00-\u9fff]{2,7})Lv/i)?.[1]||''):'';
    if(result==='已发' && move.label==='出这张牌'){
      s.history.card=selected;s.history.deckSize=undefined;s.history.viewSteps=0;
      if(selected==='冷静')s.history.cooled=true;
      const played=readCard(obs.frame.lines?.map(l=>l.t).join('|')??'');
      if(played?.fee)s.history.paid=(s.history.paid??0)+played.fee;
      if(played){s.history.card=played.name;s.history.doubleFirst=undefined;}
      if(played?.name==='重置一饮')s.history.resets=(s.history.resets??0)+1;
      if(!played || /重置一饮|兴奋剂|呕吐之吻/.test(played.name))s.history.lastHand=undefined;
      else if(s.history.lastHand){
        const used=s.history.lastHand.indexOf(played.name);
        if(used>=0)s.history.lastHand.splice(used,1);
        else s.history.lastHand=undefined;
      }
      s.history.beforeTarget=played && /^(碎杯破局|恶魔的祝福|天堂地狱)$/.test(played.name) && obs.frame.cups?.length===3
        ? {card:played.name,deal:s.history.note,original:!s.history.changedCups,
            values:obs.frame.cups.map(c=>!c.hidden&&!c.conflict&&c.value&&/^-?\d{1,2}$/.test(c.value)?c.value:undefined)}
        : undefined;
      if(played && played.name!=='查验')s.history.lastEffect='刚出'+played.name+played.level+' '+played.effect+'，结果看实况';
      if(/恶魔的祝福|天堂地狱|碎杯破局/.test(selected)){
        s.pendingSeat=s.history.changedOne;
        s.history.changedCups=true;s.history.changedOne=undefined;
      }
      s.history.statusInfo=undefined;
      s.history.checked=selected==='查验'?obs.frame.cups?.map(c=>!c.hidden && !!c.value):undefined;
    }
    if(result==='已发' && (obs.scene.kind==='选杯' || move.label==='对决' || move.label==='接受搭配'))s.history.checked=undefined;
    if(result==='已发' && (obs.scene.kind==='指定目标' || obs.scene.kind==='选杯' || move.label==='对决' || move.label==='接受搭配'))
      s.history.beforeTarget=undefined;
    // 只在不改变杯子度数的直接选杯过渡中交叉核对。洗牌时清空，不继承酒名。
    if(result==='已发' && (move.label==='对决'||move.label==='出这张牌'&&/^(双杯双饮|错乱之钟|呕吐之吻)$/.test(selected))){
      s.revealed=obs.frame.cups?.map(c=>c.hidden?undefined:c.value);
    }
    if(result==='已发' && /^翻到[上下]一张$|^看牌\d/.test(move.label))
      s.history.viewSteps=(s.history.viewSteps??0)+1;
    s.history.recent=[...s.history.recent,move.label+selected+(result==='已发'?'':result)+(s.same?'(屏同)':'')].slice(-3);
    this.event('input',this.lastAction);
    this.status='等新局面';
    const settle=move.label==='交互返回吧台'||move.label.endsWith('新游戏')?5200:
      move.label==='出这张牌'?(selected==='重置一饮'?4600:3250):
      code==='T'?2400:code==='K'?4600:code==='G'?2300:obs.scene.kind==='选杯'?7600:
      move.label==='弃牌'?3900:move.label==='推进满度对白'?2350:obs.frame.wheel?3100:0;
    await this.sleep(result.includes('未发')?950:move.intent?340:Math.max(settle,Math.max(500,Math.min(5000,this.cfg.settleMs))),signal);
  }
}
