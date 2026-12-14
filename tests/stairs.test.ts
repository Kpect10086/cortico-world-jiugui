import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,unlinkSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {addLookKeys,extraLookKeys} from '../src/camera.ts';
import {stairs} from '../src/stairs.ts';
import type {Frame} from '../src/bridge.ts';
const prefix='/Game/Bacchus/Gameplay/Input/';
const c=prefix+'IMC_Search.IMC_Search';
const axes=['InputModifierNegate_1','InputModifierSwizzleAxis_1','InputModifierNegate_4','InputModifierSwizzleAxis_0','BCS_InputModifier_LookSettings_1'];
const orig='[/Script/UINavigation.UINavDefaultInputSettings]\nDefaultInputVersion=0\nDefaultEnhancedInputMappings=(("'+c+'", (InputMappings=((Action="'+prefix+'IA_Look.IA_Look",Key=Mouse2D,Modifiers=('+axes.map(x=>'"'+c+':'+x+'"').join(',')+')),(Action="IA_Interact",Key=E)))))\n';
test('新增探索镜头键可原样恢复，不替换自定义设置',()=>{
 const temp=mkdtempSync(join(tmpdir(),'jiugui-keys-')),file=join(temp,'n.ini');
 writeFileSync(file,orig);const back=addLookKeys(file)!;
 const bound=readFileSync(file,'utf8');
 assert.ok(bound.startsWith(orig));assert.equal(bound.match(/Key=[IJKL]\b/g)?.length,4);
 assert.equal(bound.split('(').length,bound.split(')').length);
 assert.ok(!extraLookKeys(bound));
 assert.equal(back(),true);assert.equal(readFileSync(file,'utf8'),orig);
 const restore=addLookKeys(file)!;writeFileSync(file,'新的设置');
 assert.equal(restore(),false);assert.equal(readFileSync(file,'utf8'),'新的设置');
 unlinkSync(file);unlinkSync(file+'.jiugui-original');rmdirSync(temp);
});
test('厕所只在真实返回提示时交互，不会在镜子或窗边按键',async()=>{
 const keys:string[]=[];let i=0;
 const value=await stairs({game:'1',pause:async()=>{},alive:()=>true,report:()=>{},ask:async()=>{throw Error('unexpected')},
 ctl:async c=>{
   if(c.op==='scan'){
     i++;return {status:'ready',frame:String(i),game:'1',lines:[{t:i>=9?'返回吧台':'查看',x:500,y:810,w:60,h:30,hot:false}]};
   }
   keys.push(c.key!);
   if(c.key==='next')assert.equal(i,9);
   return {status:'sent',game:'1',shift:15} as Frame;
 }});
 assert.equal(value,true);assert.equal(keys[0],'down');assert.ok(keys.includes('lookLeft'));assert.equal(keys.at(-1),'next');
 assert.equal(keys.filter(x=>x==='next').length,1);
});
test('走楼梯时一旦场景变化就不再输入',async()=>{
 let live=true;
 const used:string[]=[];
 const ok=await stairs({game:'1',pause:async()=>{},alive:()=>live,report:()=>{},ask:async()=>undefined,ctl:async c=>{
  if(c.op==='scan')return {status:'ready',game:'1',frame:'a',lines:[]};
  used.push(c.key!);live=false;return {status:'sent',game:'1'};
 }});
 assert.equal(ok,false);assert.deepEqual(used,['down']);
});


import {afterGameExit,restoreLookKeys} from '../src/camera.ts';
import {existsSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
test('交还时进程仍在，等进程退出且写回空行变化后才恢复，重启也可恢复',async()=>{
 const temp=mkdtempSync(join(tmpdir(),'jiugui-exit-')),file=join(temp,'nav.ini');
 const starting=orig.replace(/\n/g,'\r\n');
 writeFileSync(file,starting);addLookKeys(file);
 const mapped=readFileSync(file,'utf8'),warn:string[]=[];
 let checks=0,active=true;
 afterGameExit(v=>warn.push(v),file,async()=>{checks++;if(checks===2)throw Error('busy');return active;},8);
 await wait(65);assert.equal(readFileSync(file,'utf8'),mapped);
 writeFileSync(file,mapped.replace('\r\n\r\n[','\r\n['));active=false;
 for(let n=0;n<100&&existsSync(file+'.jiugui-original');n++)await wait(10);
 assert.equal(readFileSync(file,'utf8'),starting);assert.deepEqual(warn,[]);
 assert.equal(existsSync(file+'.jiugui-original'),false);
 addLookKeys(file);assert.equal(restoreLookKeys(file),true);assert.equal(readFileSync(file,'utf8'),starting);
 addLookKeys(file);writeFileSync(file,mapped+';用户自己的修改');
 assert.equal(restoreLookKeys(file),false);
 assert.equal(readFileSync(file,'utf8'),mapped+';用户自己的修改');
 assert.equal(readFileSync(file+'.jiugui-original','utf8'),starting);
 unlinkSync(file);unlinkSync(file+'.jiugui-original');rmdirSync(temp);
});


test('第一手残留房间标记，选杯画面绝不移动或发图',async()=>{
 for(const t of ['查看状态','的第一杯毗。','选吧','左杯','就是它了','查看手牌']){
   const ok=await stairs({game:'1',pause:async()=>{},alive:()=>true,report:()=>{},ask:async()=>{throw Error('出现错误寻路提示')},
     ctl:async c=>{assert.equal(c.op,'scan');return {status:'ready',frame:'a',game:'1',lines:[{t,x:500,y:815,w:50,h:20,hot:false}]};}});
   assert.equal(ok,false);
 }
});
test('没有镜头响应时三次即停止',async()=>{
 let count=0;
 await assert.rejects(stairs({game:'1',pause:async()=>{},alive:()=>true,report:()=>{},ask:async()=>{count++;return 'lookRight';},
  ctl:async c=>c.op==='scan'?{status:'ready',game:'1',frame:'a',lines:[]}:{status:'sent',game:'1',shift:0}}),/无位移/);
 assert.equal(count,3);
});

import {disableCursorSnap,restoreCursorSnap} from '../src/camera.ts';
test('游戏导航覆盖只写空位，退出恢复且保留玩家自定义',async()=>{
 const tmp=mkdtempSync(join(tmpdir(),'jiugui-nav-')),base=join(tmp,'UINavigation.ini'),nav=join(tmp,'UINavSettings.ini');
 writeFileSync(base,orig);writeFileSync(nav,'mine');
 assert.equal(disableCursorSnap(base),false);assert.equal(readFileSync(nav,'utf8'),'mine');unlinkSync(nav);
 assert.ok(disableCursorSnap(base));assert.match(readFileSync(nav,'utf8'),/MoveMouseToButtonPosition=None/);
 const first=readFileSync(nav,'utf8');writeFileSync(nav,'edited');
 assert.equal(restoreCursorSnap(base),false);assert.equal(readFileSync(nav,'utf8'),'edited');
 writeFileSync(nav,first);afterGameExit(assert.fail,base,async()=>false,5);await wait(100);
 assert.ok(!existsSync(nav));assert.equal(readFileSync(base,'utf8'),orig);
 unlinkSync(base);rmdirSync(tmp);
});
