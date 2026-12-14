import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,existsSync,readFileSync,rmdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {WebSocket} from 'ws';
import {JiuguiWorld} from '../src/world.ts';
import {JIUGUI_DEFAULTS} from '../src/config.ts';
import type {Bridge,Line} from '../src/bridge.ts';
import type {WorldHost} from 'cortico/core/types.ts';

const line=(t:string,option=false):Line=>({t,option,x:500,y:685,h:46,w:150,hot:true});
const table={type:'state',inMatch:true,phase:'trick_and_drink',round:19,turn:6,cupOrderEpoch:1,
 player:{drunk:26,cap:34,coins:63},femme:{drunk:47,cap:50},
 cups:[{slot:0,consumed:false,knowledgeSource:'revealed',knownEffectiveProof:1,expectedProof:1,playerBustProb:0,femmeBustProb:0}]};
const d={type:'decision_request',deadlineMs:0,actor:'player',phase:table.phase,waitForever:true,round:19,turn:6,
 cupOrderEpoch:1,boardSummaryZh:'',legalActions:[{actionId:'drink:cup_0',labelZh:'喝左杯'}],
 solverTopK:[],fallbackActionId:'drink:cup_0'};

for (const mode of ['bar','two','one','blocking','revoke','live','minimized','intro','continuous','unknown'] as const) test('同一窗口结算与续玩 '+mode,async()=>{
 const tmp=mkdtempSync(join(tmpdir(),'jiugui-series-')),file=join(tmp,'discovery.json');
 const calls:string[]=[],events:any[]=[];
 let bar=0;
 let sock:WebSocket|undefined,seq=0,match=1,grade=false, recovered=false;
 const send=(v:any)=>sock!.send(JSON.stringify(v));
 const offer=()=>{
   send({...table,seq:++seq,ts:'t'});send({...d,turnToken:'round-'+match});
 };
 const bridge:Bridge={async request(cmd){
   const game='same-pid';
   calls.push(cmd.key??cmd.op);
   if(cmd.op==='intro'){
     if(mode==='unknown')return {status:'rejected',game};
     send({...table,seq:++seq,ts:'t',turn:0});
     return {status:'sent',game};
   }
   if(cmd.op==='scan'){
     if(bar)return {status:'ready',game,frame:'snapshot',lines:bar===1?[]:[{...line('E交谈'),y:812}]};
     const lines=grade?[line('本局结束 等级结算'),line(['blocking','intro','unknown'].includes(mode)?'结局页新游戏':'确认上局等级',true)]:[];
     return {status:'ready',game,frame:'snapshot',lines};
   }
   if(cmd.op==='navigate'){
     if(bar){
       assert.equal(cmd.key,bar===1?'up':'next');
       if(bar===1){
         bar++;
         send({...table,seq:++seq,ts:'t',turn:1,phase:'bottle_rack_setup',cups:undefined,uiFocus:{actorSelectionEnabled:false,dialogueVisible:false}});
       }else{bar=0;setTimeout(offer,100);}
       return {status:'sent',game};
     }
     assert.equal(cmd.key,'prior');assert.ok(match===1||mode==='continuous');grade=false;match++;
     if(mode==='intro'||mode==='unknown')send({...table,seq:++seq,ts:'t',inMatch:false,uiFocus:{isSettingConfirmModalOpen:true}});
     else if(mode==='bar'){
       bar=1;send({...table,seq:++seq,ts:'t',turn:1,phase:'bottle_rack_setup',cups:undefined,uiFocus:{actorSelectionEnabled:false,dialogueVisible:false}});
     }else setTimeout(offer,100);
     return {status:'sent',game};
   }
   if(cmd.op==='finish')return {status:'closed',game};
   if(mode==='minimized'&& !recovered){
     if(grade){recovered=true;setTimeout(()=>send({...table,seq:++seq,ts:'t',femmeBusted:true,femme:{drunk:51,cap:50}}),190);}
     else return {status:'background',game};
   }
   return {status:'ready',game};
 },close(endShow){if(endShow)calls.push('endShow');}};
 const world=new JiuguiWorld({cfg:{...JIUGUI_DEFAULTS,allowControl:true,enabled:true,allowNewGame:mode==='intro'||mode==='unknown'},timezone:'Asia/Singapore',bridge,replaySocket:file});
 const push=(e:any)=>{const row={cursor:events.length+1,...e};events.push(row);return row;};
 const host={modelFacts:{accepts:()=>false},cognition:{async request(){return {text:'1'};}},
   pushEvent:async(e:any)=>push(e),store:{latestCursor:()=>events.length,range:(o:any)=>events.filter(e=>e.source===o.source && e.cursor>=(o.fromCursor??0))}};
 const invoke=(method:string)=>world.webUi().invoke!('play',method,[]) as Promise<any>;
 const until=async(fn:()=>any)=>{for(let k=0;k<(mode==='bar'?460:260);k++){if(await fn())return;await sleep(50);}throw Error(JSON.stringify([calls,await invoke('status')]));};
 const ticket=crypto.randomUUID(),endsAt=Date.now()+60000;
 const broadcast=(phase:string)=>push({source:'livecontrol',senderKey:'livecontrol',origin:'internal',type:'livecontrol.game',ts:new Date().toISOString(),
   meta:{game:'jiugui',phase,ticket,endsAt,matches:mode==='continuous'?'continuous':2,named:true}});
 try{
   await world.start(host as unknown as WorldHost);
   if(mode==='live'||mode==='continuous')broadcast('prepare');else await invoke(mode==='one'?'play':'playTwo');
   await until(()=>existsSync(file));
   const {port,token}=JSON.parse(readFileSync(file,'utf8'));
   sock=new WebSocket('ws://127.0.0.1:'+port+'/bridge');
   sock.on('message',r=>{
     const msg=JSON.parse(r.toString());
     if(msg.type==='config_update'&&msg.allowAutopilotInput)offer();
     if(msg.type==='decision_response'){
       calls.push(msg.turnToken);
       send({type:'decision_ack',actor:'player',turnToken:msg.turnToken,executedActionId:msg.actionId,fallbackUsed:false,status:'submitted',ok:true});
       setTimeout(()=>{
         if(sock?.readyState!==WebSocket.OPEN)return;
         send({...table,seq:++seq,ts:'t',femmeBusted:true,femme:{drunk:51,cap:50}});
         send({type:'event',kind:'round_ended',winner:'player',summaryZh:'胜'});
         grade=true;
       },100);
     }
   });
   await once(sock,'open');
   send({type:'hello',v:1,token,gameVersion:'1.0.1.3088-UE5.8',modVersion:'0.8.0-ue5-inprocess-stage3-jiugui5',
     capabilities:{inProcessNative:true,backgroundExecution:true,coinFlipSnipe:true}});
   send({...table,seq:++seq,ts:'t'});
   if(mode==='live'||mode==='continuous'){
     await until(()=>events.some(e=>e.meta?.phase==='prepared'));assert.ok(!calls.includes('round-1'));broadcast('start');
   }
   if(mode==='continuous'){await until(()=>calls.includes('round-3'));broadcast('stop');}
   if(mode==='revoke'){await until(()=>grade);await invoke('stop');}
   await until(async()=>!(await invoke('status')).mode);
   const state=await invoke('status');
   const flow=calls.filter(v=>v!=='scan'&&v!=='status');
   if(mode==='continuous'){
     assert.deepEqual(flow,['prepare','round-1','prior','round-2','prior','round-3','endShow']);
     assert.deepEqual(events.filter(e=>e.type==='jiugui.session').map(e=>e.meta.phase),['prepared','started','ended']);
   }else if(mode==='intro'||mode==='unknown'){
     const start=['prepare','round-1','prior','intro'];
     assert.deepEqual(flow,mode==='unknown'?start:[...start,'round-2','finish'],state.status);
   }else if(mode==='bar'){
     assert.deepEqual(flow,['prepare','round-1','prior','up','next','round-2','finish'],state.status);
   }else if(mode==='blocking'||mode==='revoke'){
     assert.deepEqual(flow,['prepare','round-1']);
     assert.match(state.status,mode==='blocking'?/未获新游戏权限/:/已收回/);
   }else{
     assert.deepEqual(flow,mode==='one'?['prepare','round-1','finish']:['prepare','round-1','prior','round-2','finish'],state.status);
     assert.match(state.status,/正常退出/);
   }
   if(mode==='minimized')assert.ok(recovered);
   if(mode==='live')assert.deepEqual(events.filter(e=>e.type==='jiugui.session').map(e=>e.meta.phase),['prepared','started','ended']);
 }finally{sock?.terminate();await world.stop();await sleep(100);if(!existsSync(file))rmdirSync(tmp);}
});

