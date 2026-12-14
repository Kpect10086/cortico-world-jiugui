import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,existsSync,readFileSync,rmdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {WebSocket} from 'ws';
import {board,aligned,pick,cupText,type Table,type Offer} from '../src/native-board.ts';
import {Connection,settings} from '../src/native-link.ts';
import {route} from '../src/navigation.ts';
import {verify} from '../setup/bridge-manager.ts';
import {fileURLToPath} from 'node:url';
const table:Table={type:'state',seq:3,ts:'t',inMatch:true,phase:'trick_and_drink',round:2,turn:6,cupOrderEpoch:1,
 player:{drunk:26,cap:34,coins:63},femme:{drunk:47,cap:50},
 cups:[{slot:0,consumed:false,knownEffectiveProof:null,expectedProof:3,playerBustProb:.5,femmeBustProb:.5,proofDistribution:{'-3':.5,'9':.5}},
 {slot:1,consumed:false,knowledgeSource:'revealed',knownEffectiveProof:1,expectedProof:1,playerBustProb:0,femmeBustProb:0}]};
const d:Offer={type:'decision_request',deadlineMs:0,turnToken:'z',actor:'player',phase:'trick_and_drink',waitForever:true,round:2,turn:6,
 cupOrderEpoch:1,boardSummaryZh:'',legalActions:[{actionId:'drink:cup_0',labelZh:'喝左杯'},{actionId:'drink:cup_1',labelZh:'喝中杯'}],
 solverTopK:[],fallbackActionId:'drink:cup_0'};
test('已查杯、推算和暗杯区分，洗牌后不沿用酒名',()=>{
 const c={...table.cups![1],openedWine:'路西法苦艾酒'};
 assert.match(cupText(c),/中1度路西法苦艾酒→天堂地狱/);
 assert.match(cupText({...c,slot:0,cupMultiplier:9,knownEffectiveProof:81,openedWine:'地狱生命之水'}),/^左\(×9\)81度地狱生命之水/);
 assert.doesNotMatch(cupText({...c,knowledgeSource:'deduced'}),/苦艾|天堂/);
 assert.doesNotMatch(cupText({...c,knowledgeSource:'unknown'}),/苦艾|天堂|中1度/);
 assert.equal(aligned({...table,cupOrderEpoch:2},d),false);
 const m=board(table,d);assert.match(m.text,/我26\/34 梵47\/50/);assert.match(m.text,/左暗.*我倒50%/);
 assert.ok(m.input.length<300);assert.equal(m.input.split('\n---\n').length,2);
 assert.equal(pick(m,'２')?.actionId,'drink:cup_1');assert.ok(!pick(m,'1 2'));
});
test('只有清楚的报价和理由才能付费，危险按钮与续局不进菜单',()=>{
 const o={...d,legalActions:[{actionId:'rule:reroll',labelZh:'换'},{actionId:'rule:accept',labelZh:'接受'},
 {actionId:'choice:0',labelZh:'删除存档'},{actionId:'choice:1',labelZh:'退出游戏'}]};
 assert.equal(board(table,o).choices.length,1);
 const m=board({...table,ruleSuggestion:{ruleId:'x',proofMultiplier:1,name:'恶魔谕令',changeCoinCost:20,coinMultiplier:1,canChange:true}},o);
 assert.equal(m.choices.length,2);assert.ok(!pick(m,'1'));assert.equal(pick(m,'1避免梵回血')?.cost,20);
 assert.throws(()=>board(table,o,undefined,true));
 assert.throws(()=>board(table,{...d,actor:'femme'}));
 assert.throws(()=>board(table,{...d,waitForever:false}));
});
test('转盘的正反效果与先手分开，原速，不代选',()=>{
 const m=board(table,{...d,legalActions:[{actionId:'coinflip:front',labelZh:'天堂-3'},{actionId:'coinflip:back',labelZh:'地狱+9'}]});
 assert.match(m.text,/天堂-3.*地狱\+9/);
 assert.equal(pick(m,'2')?.actionId,'coinflip:back');
 assert.equal(settings(true).bridgeMode,'pet_play');assert.equal(settings(true).petTimeoutPolicy,'wait_forever');
 assert.equal(settings(true).timeDilation,1);assert.equal(settings(true).enableSearchRadar,false);
 assert.equal(settings(false).allowAutopilotInput,false);
});
test('标题续玩、收尾不跨局、确认窗口不误操作',()=>{
 const f=(...lines:string[])=>({status:'ready' as const,lines:lines.map(t=>({x:500,y:600,h:30,w:90,t,hot:true,option:true}))});
 const opt={entered:false,played:false,ended:false,allowNew:true,explore:false,tries:0,quiet:6000};
 assert.equal(route(f('新游戏','继续游戏','退出游戏'),table,opt).menu?.choices[0].actionId,'continue');
 assert.ok(route(f('是否覆盖存档'),table,opt).stop);
 assert.ok(route(f('本局结束 等级结算','结局页新游戏'),table,{...opt,played:true}).close);
 assert.equal(route(f('本局结束 等级结算','结局页新游戏'),table,opt).menu?.choices[0].actionId,'prior');
 assert.ok(route(f('本局结束 等级结算','结局页新游戏'),table,{...opt,allowNew:false}).stop);
});
test('真实回环握手只读，授权后本人提交一次，旧回合、断联都不重发',async()=>{
 const temp=mkdtempSync(join(tmpdir(),'jiugui-'));const file=join(temp,'dgr.json');
 const errors:string[]=[],reports:string[]=[];
 const link=new Connection(e=>errors.push(e),e=>reports.push(e),file);
 const sig=new AbortController().signal;
 let ws:WebSocket|undefined;
 try{
 await link.start();
 const got:any[]=[];
 ws=new WebSocket('ws://127.0.0.1:'+link.server.currentPort+'/bridge');
 ws.on('message',r=>{
   const msg=JSON.parse(r.toString());got.push(msg);
   if(msg.type==='decision_response')ws!.send(JSON.stringify({type:'decision_ack',actor:'player',turnToken:msg.turnToken,
    executedActionId:msg.actionId,fallbackUsed:false,status:'submitted',ok:true}));
 });
 const send=(m:unknown)=>ws!.send(JSON.stringify(m));
 async function until(test:()=>unknown){for(let i=0;i<100;i++){if(test())return;await sleep(20);}throw Error('事件超时');}
 await once(ws,'open');
 send({type:'hello',v:1,token:link.server.secretToken,gameVersion:'1.0.1.3088-UE5.8',modVersion:'0.8.0-ue5-inprocess-stage3-jiugui5',
  capabilities:{inProcessNative:true,backgroundExecution:true,coinFlipSnipe:true}});
 send(table);send(d);await until(()=>link.ready&&link.state&&got.length>0);
 assert.equal(got[0].allowAutopilotInput,false);assert.ok(!link.decision);
 link.arm();send(d);send({...table,seq:4});await until(()=>link.decision&&link.state?.seq===4);
 const old:Offer=link.decision!;const next={...d,turnToken:'new'};
 send(next);await until(()=>(link.decision as Offer|undefined)?.turnToken==='new');
 assert.equal(await link.choose(old,d.fallbackActionId,sig),false);
 const current=link.decision!;
 assert.equal(await link.choose(current,'drink:cup_1',sig),true);
 assert.equal(await link.choose(current,'drink:cup_1',sig),false);
 assert.deepEqual(got.filter(m=>m.type==='decision_response').map(m=>m.actionId),['drink:cup_1']);
 // A stale room snapshot after a table decision must not reopen navigation.
 send({...rack,seq:5,uiFocus:{dialogueVisible:true}});
 send({...d,turnToken:'oldDoor',round:19,turn:0,phase:'bar_exploration',legalActions:[{actionId:'search:spot_15',labelZh:'门'}]});
 send({...rack,seq:6,uiFocus:{actorSelectionEnabled:true,selectedActorClass:'BP_Glass_C'}});
 await until(()=>link.state?.seq===6);assert.equal(link.played,true);assert.equal(link.decision,undefined);
 const won={...table,turn:9,round:19,femmeBusted:true,player:{drunk:22,cap:36},femme:{drunk:118,cap:78}};
 send({...won,seq:7});send({type:'event',kind:'round_ended',winner:'player',summaryZh:'胜'});
 await until(()=>link.end.includes('胜出'));assert.equal(link.end,'香草胜出 我22/36 梵118/78');
 send({...won,seq:8,player:{drunk:27,cap:36}});
 await until(()=>link.state?.seq===8);assert.equal(link.end,'香草胜出 我27/36 梵118/78');
 send({...won,seq:9,round:20});await until(()=>link.state?.seq===9);assert.equal(link.end,'香草胜出 我27/36 梵118/78');
 ws.close();await until(()=>errors.length===1);
 assert.match(errors[0],/断开/);
 }finally{ws?.terminate();await link.close();if(!existsSync(file))rmdirSync(temp);}
 assert.ok(!existsSync(file));
});
test('六个游戏端文件散列一致，无桌面输入和前台切换',()=>{
 verify(fileURLToPath(new URL('../vendor/dgr/bridge/Dgr.NativeBridge/package/',import.meta.url)));
 for(const file of ['input','game','service','capture','coin']){
   const text=readFileSync(new URL('../bridge/'+file+'.cs',import.meta.url),'utf8');
   assert.doesNotMatch(text,/SetCursorPos|mouse_event|SendInput|SetForegroundWindow|GetForegroundWindow|CopyFromScreen|SetWindowPos/);
 }
});
import {JiuguiWorld} from '../src/world.ts';
import {JIUGUI_DEFAULTS} from '../src/config.ts';
import type {Bridge} from '../src/bridge.ts';
import type {WorldHost} from 'cortico/core/types.ts';
test('面板仅启动一次，后台接管，香草选择，胜后等级页关闭原窗口',async()=>{
 const temp=mkdtempSync(join(tmpdir(),'jiugui-flow-'));const file=join(temp,'wire.json');
 const actions:string[]=[],decisions:string[]=[],requests:string[]=[];
 let approved=0;
 const bridge:Bridge={async request(c){
   actions.push(c.op);
   switch(c.op){
     case 'prepare':return {status:'closed'};
     case 'status':return {game:'id1',status:approved?'ready':'background'};
     case 'scan':return {game:'id1',status:'ready',frame:'end',lines:[{x:500,y:300,t:'本局结束 等级结算',w:10,h:10,hot:false}]};
     case 'finish':assert.equal(c.frame,'end');return {game:'id1',status:'closed'};
     default:throw Error('不可给桌面发动作');
   }
 },close(){}};
 const w=new JiuguiWorld({cfg:{...JIUGUI_DEFAULTS,allowControl:true,enabled:true},timezone:'Asia/Singapore',bridge,replaySocket:file});
 const host={modelFacts:{accepts:()=>false},cognition:{async request({brief}:{brief:string}){requests.push(brief);return {text:'2'};}},
    async pushEvent(e:unknown){return e;}};
 await w.start(host as unknown as WorldHost);
 const invoke=async(m:string)=>w.webUi().invoke!('play',m,[]) as Promise<any>;
 let ws:WebSocket|undefined;
 try{
 await invoke('play');
 for(let i=0;i<120&&!existsSync(file);i++)await sleep(40);
 const {port,token}=JSON.parse(readFileSync(file,'utf8'));
 ws=new WebSocket('ws://127.0.0.1:'+port+'/bridge');
 const send=(m:unknown)=>ws!.send(JSON.stringify(m));
 ws.on('message',r=>{
   const m=JSON.parse(r.toString());
   if(m.type==='welcome')send(table);
   if(m.type==='config_update'&&m.allowAutopilotInput){send(d);send({...table,seq:4});}
   if(m.type==='decision_response'){
     decisions.push(m.actionId);approved++;
     send({type:'decision_ack',actor:'player',turnToken:m.turnToken,executedActionId:m.actionId,fallbackUsed:false,status:'submitted',ok:true});
     send({...table,seq:5,femmeBusted:true});send({type:'event',kind:'round_ended',winner:'player',summaryZh:'胜'});
   }
 });
 await once(ws,'open');
 send({type:'hello',v:1,token,gameVersion:'1.0.1.3088-UE5.8',modVersion:'0.8.0-ue5-inprocess-stage3-jiugui5',
  capabilities:{inProcessNative:true,backgroundExecution:true,coinFlipSnipe:true}});
 for(let i=0;i<220&&(await invoke('status')).mode;i++)await sleep(40);
 const v=await invoke('status');
 assert.match(v.status,/香草胜出.*正常退出/);assert.equal(v.steps,1);assert.equal(v.images,0);
 assert.deepEqual(decisions,['drink:cup_1']);assert.equal(requests.length,1);
 assert.deepEqual(actions.filter(x=>x!=='status'),['prepare','scan','finish']);
 }finally{ws?.terminate();await w.stop();if(!existsSync(file))rmdirSync(temp);}
});

import {atTable,score} from '../src/native-board.ts';
test('读档时第19轮第0手残留数据和过期对白不能代替真实对局',()=>{
 const scene:Table={type:'state',seq:15,ts:'x',inMatch:true,turn:0,round:19,phase:'bottle_rack_setup',
   player:{drunk:0,cap:36},femme:{drunk:7,cap:78},uiFocus:{dialogueVisible:true,dialogueWaitingForNext:false}};
 assert.equal(atTable(scene),false);assert.equal(score(scene),'');
 const p={entered:true,played:false,ended:false,allowNew:true,explore:false,tries:0,quiet:1700};
 assert.equal(route({status:'ready',lines:[]},scene,p).key,undefined);
 assert.equal(route({status:'ready',lines:[]},{...scene,uiFocus:{dialogueVisible:true,dialogueWaitingForNext:true,dialogueText:'欢迎回来'}},p).key,'ok');
 assert.equal(atTable({...scene,turn:1}),true);
});
test('局间看已确认的等级、空闲控件和交谈提示，台词变化或消失都不影响',()=>{
 const p={entered:true,afterLevel:true,played:false,ended:false,allowNew:true,explore:false,tries:0,quiet:6000};
 const row=(t:string,y=74)=>({t,x:500,y,w:305,h:28,hot:false});
 for(const text of ['要是——还想继续的话，记得叫我哦。','如果清醒时活不下去的话， 直接喝到死不就好了嘛！！','今天没有这句台词','']){
   const scene:Table={type:'state',seq:4,ts:'x',inMatch:true,phase:'bottle_rack_setup',turn:3,round:2,roomBusy:false,interacting:false,
     uiFocus:{actorSelectionEnabled:false,dialogueVisible:!!text,dialogueText:text}};
   const lines=text?text.split(' ').map((t,i)=>row(t,61+i*39)):[];
   const frame={status:'ready' as const,lines};
   assert.equal(route(frame,scene,p).menu?.choices[0].actionId,'up');
   assert.equal(route({...frame,lines:[...lines,row('E交谈',812)]},scene,p).menu?.choices[0].actionId,'next');
   assert.ok(!route({...frame,lines:[row('调查',812)]},scene,p).menu);
   for(const change of [{afterLevel:false},{played:true},{quiet:500},{ended:true}])assert.ok(!route(frame,scene,{...p,...change}).menu);
   for(const v of [{...scene,cups:table.cups},{...scene,roomBusy:true},{...scene,interacting:true},{...scene,uiFocus:{...scene.uiFocus,choiceCount:2}},
    {...scene,uiFocus:{...scene.uiFocus,isGameMenuOpen:true}},{...scene,uiFocus:{...scene.uiFocus,activeWidgetClass:'WB_Choise_C'}}])
      assert.ok(!route(frame,v,p).menu);
   assert.ok(route(frame,scene,{...p,tries:3}).stop);
 }
});

test('厕所由已注册的门返回，禁止继续向前，隐藏奖励不进模型',()=>{
 const s:Table={type:'state',seq:180,ts:'x',inMatch:false,turn:0,round:19,phase:'bar_exploration',doorReady:true,
   uiFocus:{dialogueVisible:true,dialogueWaitingForNext:false},
   exploration:{isWinSearch:false,remainingSearchCount:1,maxSearchCount:1,gameLevel:3,radarEnabled:false,advisories:['隐藏奖励']}};
 const flag={entered:true,played:false,ended:false,allowNew:true,explore:false,tries:0,quiet:7600};
 assert.ok(!route({status:'ready',lines:[]},s,flag).menu);
 const m=board(s,{...d,turn:0,round:19,cupOrderEpoch:undefined,phase:'bar_exploration',
   legalActions:[{actionId:'search:spot_15',labelZh:'楼梯上方的门·返回吧台'}]});
 assert.equal(pick(m,'1')?.actionId,'search:spot_15');
 assert.match(m.text,/返回吧台/);assert.doesNotMatch(m.input,/向前|隐藏奖励/);
});


import {roomDoor,tableFocus} from '../src/native-board.ts';
import {rackText} from '../src/navigation.ts';
import type {Frame as WindowFrame} from '../src/bridge.ts';
const rack:Table={type:'state',seq:183,ts:'x',inMatch:false,turn:0,round:19,phase:'bar_exploration',doorReady:true,
  uiFocus:{activeWidgetClass:'WB_Choise_C',activeSubWidgetClass:'WB_Choise_C',dialogueVisible:true},
  exploration:{isWinSearch:false,remainingSearchCount:1,maxSearchCount:1,gameLevel:3,radarEnabled:false}};
const visible:WindowFrame={status:'ready',game:'1',numbers:['5','1','1','0','78','0','36','?','0'],
  lines:[{t:'就是它了',x:909,y:803},{t:'查看手牌',x:906,y:482},{t:'更改',x:116,y:728},{t:'999',x:98,y:447}]
  .map(l=>({...l,hot:l.x===116,w:54,h:35}))};
const session={entered:true,played:false,ended:false,allowNew:true,explore:false,tries:0,quiet:9000};
test('第0手出现真实酒桌控件就撤销楼梯决定，不沿用旧房间的数值',()=>{
 assert.equal(tableFocus(rack),true);assert.equal(roomDoor(rack),false);assert.equal(score(rack),'');
 assert.ok(!route({status:'ready'},rack,session).menu);
 assert.throws(()=>board(rack,{...d,turn:0,round:19,cupOrderEpoch:undefined,phase:'bar_exploration',
   legalActions:[{actionId:'search:spot_15',labelZh:'楼梯'}]}),/无安全/);
 const first={...rack,inMatch:true,phase:'bottle_rack_setup',exploration:undefined,player:{drunk:0,cap:36},femme:{drunk:0,cap:78}} as Table;
 assert.ok(atTable(first));assert.equal(score(first),'我0/36 梵0/78');
 const m=board(first,{...d,turn:0,round:19,cupOrderEpoch:undefined,phase:'bottle_rack_setup',
   legalActions:[{actionId:'rack:confirm',labelZh:'确认本组'},{actionId:'rack:reroll',labelZh:'换酒'}]});
 assert.deepEqual(m.choices.map(a=>a.actionId),['rack:confirm']);
 assert.doesNotMatch(m.text,/0手|楼梯/);
});
test('选酒面板三处文字、焦点与等待时间都符合才提供保留本组，不猜报价',()=>{
 assert.equal(rackText(visible),'画面候选5/1/1度 我0/36 梵0/78 999币');
 assert.equal(route(visible,rack,session).menu?.choices[0].actionId,'rackKeep');
 assert.equal(route(visible,rack,session).image,undefined);
 for(const flag of [{explore:true},{ended:true},{entered:false},{quiet:5000}]){
  const step=route(visible,rack,{...session,...flag});assert.ok(!step.menu&&!step.key);
 }
 for(const f of [{...visible,lines:visible.lines!.slice(1)},{...visible,numbers:Array(9).fill('?')}]){
  assert.equal(rackText(f),'');assert.equal(route(f,rack,session).menu,undefined);
 }
 assert.equal(tableFocus({...rack,uiFocus:{...rack.uiFocus,isSettingConfirmModalOpen:true}}),false);
 assert.equal(tableFocus({...rack,uiFocus:{...rack.uiFocus,activeSubWidgetClass:'WB_Dialogue_C'}}),false);
 assert.equal(tableFocus({...rack,uiFocus:{actorSelectionEnabled:true,selectedCupSlot:0}}),true);
});



test('实机第一杯没有二维控件和杯位号，也不能回到寻路',()=>{
 const glass:Table={...rack,uiFocus:{actorSelectionEnabled:true,selectedActorClass:'BP_Glass_C'}};
 assert.ok(tableFocus(glass));assert.equal(roomDoor(glass),false);
 assert.equal(tableFocus({...rack,uiFocus:{actorSelectionEnabled:true,selectedActorClass:'BP_Door_C'}}),false);
 const f:WindowFrame={status:'ready',lines:['选吧','查看状态','左杯','中杯','右杯'].map(t=>({t,x:500,y:819,w:24,h:20,hot:false}))};
 for(const s of [glass,{...glass,uiFocus:undefined,doorReady:false}]){
   const step=route(f,s,session);assert.ok(!step.image&&!step.key&&!step.menu);
 }
 const t:Table={...table,turn:0,round:19,uiFocus:glass.uiFocus};
 const m=board(t,{...d,round:19,turn:0});assert.match(m.text,/19轮1手/);
 assert.equal(pick(m,'2')?.actionId,'drink:cup_1');assert.doesNotMatch(m.text,/楼梯|门|厕所/);
});
import {PairBook} from '../src/wines.ts';
test('见过一次的1度酒不会变成11度，合并同牌和等级，牌税不翻倍',()=>{
 const pairs=new PairBook();pairs.add({wine:'贝尔芬格蜂蜜酒',card:'错乱之钟'});
 const card={instanceId:'sk_0_21',ruleId:'inspect',name:'查验 Lv.1',level:1,minDrunkReq:1,coinCost:4,usable:true};
 const t:Table={...table,player:{...table.player!,tricks:[card,{...card,instanceId:'sk_1_21'}]},trickTaxCoinCost:4,
   remainingPool:[{bottleId:'mead',baseProof:1,effectiveProof:1,label:'贝尔芬格蜂蜜酒'}]};
 const m=board(t,{...d,legalActions:[{actionId:'trick:inspect#sk_0_21@cup_0',labelZh:'查验'}]},pairs);
 assert.equal(m.choices[0].cost,4);assert.equal(pick(m,'1')?.actionId,undefined);assert.equal(pick(m,'1 防止爆杯')?.cost,4);
 assert.match(m.text,/1度贝尔芬格蜂蜜酒/);assert.doesNotMatch(m.text,/11度|Lv\.1L1/);assert.match(m.text,/查验L1×2/);
});

