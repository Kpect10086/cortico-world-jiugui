import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import type { WorldHost } from 'cortico/core/types.ts';
import { JIUGUI } from '../src/definition.ts';
import { JiuguiWorld } from '../src/world.ts';
import type { Bridge, Frame, Command, Line } from '../src/bridge.ts';
import { brief, newHistory, project, select } from '../src/decision.ts';
import { doubleRisk, riskText } from '../src/strategy.ts';
import { addedCard, DrawTracker, PairBook } from '../src/wines.ts';

function row(t:string,hot=false,x=500,y=658):Line {return {t,x,y,h:20,w:80,hot};}
function frame(...lines:Line[]):Frame {return {status:'ready',game:'g1',frame:crypto.randomUUID(),lines};}
test('从标题过滤外链和删档，只保留续玩',()=>{
  const s=project(frame(row('继续游戏',true),row('新游戏'),row('删除存档',false,840,181),row('Discord')),newHistory(),false);
  assert.match(s.text,/继续游戏/);assert.doesNotMatch(s.text,/Discord|删除|新游戏/);
  assert.equal(select(s,'F')?.key,'ok');
  assert.equal(select(s,'F F'),undefined);
  assert.equal(select(s,'A'),undefined);
});
test('新开权限、覆盖保护与结算停止',()=>{
  const title=frame(row('新游戏',true),row('退出游戏'));
  assert.ok(project(title,newHistory(),false).halt);
  assert.equal(select(project(title,newHistory(),true),'F')?.label,'新游戏');
  for(const t of ['覆盖存档','是否删除','重新挑战','游戏结束'])assert.equal(project(frame(row(t)),newHistory(),true).moves.size,0);
});
test('固定前缀、最近三步、压缩字符与方向',()=>{
  const hist=newHistory();
  hist.recent=['过期','甲','乙','丙'];
  const scene=project({...frame(row('S9FPS'),row('g交谈')),blue:'右'},hist,false);
  const text=brief(scene,hist);
  assert.doesNotMatch(text,/过期|g1|FPS|[0-9a-f]{10}/);
  assert.match(text,/甲\/乙\/丙/);
  assert.ok(select(scene,'E'));
  const messy=brief(project(frame(...Array.from({length:100},()=>row('卡牌'.repeat(60)))),hist,false),hist);
  assert.equal(text.split('\n---\n')[0],brief(project(frame(),hist,false),hist).split('\n---\n')[0]);
  assert.ok(messy.length<1000);
});
test('亮窗不算交互，走不动换方向，见到开门才交互',()=>{
  const h=newHistory();h.recent=['前进'];
  const s=project({...frame(),glare:true,blue:'中',moved:false},h,false);
  for(const key of ['W','E','F'])assert.equal(select(s,key),undefined);
  assert.doesNotMatch(s.text,/蓝光/);
  assert.equal(select(s,'Z')?.key,'turnleft');
  assert.equal(select(project(frame(row('开门')),h,false),'E')?.key,'next');
  for(const prefix of ['g','0','旦','']) {
    const door=project(frame(row(prefix+'返回吧台',false,496,817)),h,false);
    assert.equal(select(door,'E')?.label,'交互返回吧台');
    assert.doesNotMatch(door.text,/未见/);
    const mirror=project(frame(row(prefix+'查看',false,500,817)),h,false);
    assert.equal(select(mirror,'E')?.label,'交互查看');
  }
});
async function game(frames:Frame[],choices:string[],actStatus:Frame['status']='sent'){
  const commands:Command[]=[],inputs:string[]=[],events:any[]=[];
  const bridge:Bridge={async request(c) {
    commands.push(c);
    if(c.op==='status')return {status:'ready',game:'g1'};
    if(c.op==='read')return frames.shift()??{status:'closed'};
    return {status:actStatus,game:'g1'};
  },close(){}};
  const cfg={...JIUGUI.defaults(),enabled:true,allowControl:true};
  const w=new JiuguiWorld({cfg,timezone:'Asia/Singapore',bridge,sleep:async()=>{}});
  const host={modelFacts:{accepts:()=>true},cognition:{async request({brief}:{brief:string}){inputs.push(brief);return {text:choices.shift()??'X'};}},
    async pushEvent(e:any,opts:any){events.push({e,opts});return {...e,blobs:[{handle:'log:demo'}]};}};
  await w.start(host as unknown as WorldHost);
  const invoke=async(m:string)=>w.webUi().invoke!('play',m,[]) as Promise<any>;
  const act=w.tools().find(t=>t.name==='jiugui_act')!;
  return {cfg,commands,inputs,events,w,host,invoke,act:async(turn:string,code:string)=>act.handler({turn,code},{} as any) as Promise<any>};
}
test('动作后重读，新场景独立决策，自动模式不唤醒聊天',async()=>{
  const g=await game([frame(row('交谈')),frame(row('就是它了')),frame(row('游戏结束'))],['E','F']);
  await g.invoke('play');await sleep(10);
  const v=await g.invoke('status');
  assert.match(v.status,/结算/);
  assert.equal(g.inputs.length,2);assert.ok(!g.inputs[1].includes('g1'));
  assert.equal(g.commands.filter(c=>c.op==='act').length,2);
  assert.ok(g.events.every(x=>x.opts.deliver===false));
  await g.w.stop();
});
test('未知回执不重发，跨进程帧失效',async()=>{
  const g=await game([frame(row('交谈'))],['E'],'unknown');
  await g.invoke('play');await sleep(10);assert.match((await g.invoke('status')).status,/未知/);
  assert.equal(g.commands.filter(c=>c.op==='act').length,1);
  const b=await game([{...frame(row('交谈')),game:'g2'}],['E']);
  await b.invoke('play');await sleep(10);assert.equal(b.inputs.length,0);
});
test('手动模式拒绝过期、并发、撤销后的输入',async()=>{
  const g=await game([frame(row('交谈')),frame(row('对决'))],[]);
  await g.invoke('manual');await sleep(10);
  const t=String(await g.w.tools()[0].handler({},{} as any)).match(/turn=([\w-]+)/)![1];
  assert.ok((await g.act('stale','F')).failed);
  const first=g.act(t,'E');
  assert.ok((await g.act(t,'E')).failed);
  await first;
  assert.ok((await g.act(t,'E')).failed);
  g.cfg.allowControl=false;
  await sleep(120);
  assert.equal((await g.invoke('status')).mode,'');
  await assert.rejects(g.invoke('play'));
  assert.equal(g.commands.filter(c=>c.op==='act').length,1);
});
test('房间小图按需发送，下一步不带历史图片',async()=>{
  const f=()=>({...frame(),thumb:'YQ=='});
  const g=await game([f(),f(),f(),f(),f()],['W','L','W','R','X']);
  await g.invoke('play');await sleep(10);
  assert.deepEqual(g.inputs.map(s=>s.includes('@frame')), [true,false,false,false,true]);
  const b=await game([f()],['X']);b.cfg.allowSceneImage=false;
  await b.invoke('play');await sleep(10);
  assert.ok(!b.inputs[0].includes('@frame'));
});
test('模型返回前关闭权限会丢弃决策',async()=>{
  const g=await game([frame(row('交谈'))],['E']);
  g.host.cognition.request=async()=>{g.cfg.allowControl=false;return {text:'E'};};
  await g.invoke('play');await sleep(10);
  assert.equal(g.commands.filter(c=>c.op==='act').length,0);
});
test('实机右侧接受和左侧换酒独立，普通确认不花币',()=>{
  const f={...frame(row('更改',true,116,728),row('查看手牌',false,906,482),row('就是它了',false,909,803),row('挑战加成'),row('+78',false,680,784)),
     numbers:['5','5','1','1','78','1','38','669','90']};
  const s=project(f,newHistory(),false);
  assert.equal(select(s,'F'),undefined);
  assert.equal(select(s,'K')?.index,2);
  assert.equal(select(s,'H')?.index,1);
  assert.equal(select(s,'G'),undefined);
  assert.equal(select(s,'G换低度')?.cost,90);
  assert.equal(select(s,'G换低度')?.index,0);
  assert.equal(select(s,'G换掉恶魔谕令或高烈度5度'),undefined);
  assert.match(s.text,/1.*38.*1.*78.*\+78.*669.*90/);
  for(const left of ['?', '45']){
    f.numbers[7]=left;
    assert.equal(select(project(f,newHistory(),false),'G换低度'),undefined);
  }
});
test('杯身经过验证后按左中右映射，只能选实际出现的杯子',()=>{
  const cups=['左杯','中杯','右杯'].map((t,i)=>({...row(t,false,348+i*152,681),option:true,h:95}));
  const s=project(frame(row('选吧'),...cups),newHistory(),false);
  assert.equal(select(s,'2')?.label,'中杯');
  assert.equal(select(s,'3')?.index,3);
  assert.equal(select(s,'F'),undefined);
  assert.equal(select(project(frame(row('选吧')),newHistory(),false),'1'),undefined);
});

test('洗牌前酒名与度数配对，查验后只在实际杯位展示已知信息',()=>{
  const h=newHistory();
  const deal={...frame(row('就是它了',false,909,748),row('挑战加成'),row('TURN5')),
    drinks:['撒旦伏特加','地狱味美思','贝尔芬格蜂蜜酒'],numbers:['5','1','1','17','78','9','38','999','0']};
  project(deal,h,false);
  assert.match(h.note,/TURN5 我9\/38 梵17\/78 洗牌前 撒旦伏特加5度\/地狱味美思1度\/贝尔芬格蜂蜜酒1度/);
  const cups=['左杯','中杯','右杯'].map((t,i)=>({...row(t,false,348+i*152,681),option:true}));
  const cards=[{hidden:true,name:'不可显示',value:'5'},{value:'1',name:'地狱味美思',effect:'效果记录',detail:true},{value:'5'}];
  const s=project({...frame(...cups),cups:cards},h,false);
  assert.match(s.text,/左杯\? 2=中杯1度地狱味美思\(效果记录\) 3=右杯5度/);
  assert.doesNotMatch(s.text,/不可显示|撒旦/);
  const second=project({...frame(...cups.slice(1)),cups:cards},h,false);
  assert.equal(select(second,'1')?.label,'中杯');
  assert.match(second.text,/1=中杯1度地狱味美思/);
  assert.doesNotMatch(project(frame(...cups),h,false).text,/地狱味美思/);
  assert.ok(brief(second,h).length<600);
});
test('梵诡换规则要求理由与余额，阻止用数字、F 或无理由指令触发付费',()=>{
  const h=newHistory();
  const f={...frame({...row('查看手牌'),option:true},{...row('接受'),option:true},row('更改',false,116,728),row('梵诡 更改费210 酒的度数全部变为3倍')),
    numbers:['?','?','?','?','?','15','38','999','210']};
  let s=project(f,h,false);
  for(const code of ['F','3','G','G123','G;F'])assert.equal(select(s,code),undefined);
  assert.equal(select(s,'G：防3倍酒度与限牌风险')?.cost,210);
  f.numbers[7]='?';s=project(f,h,false);
  assert.equal(select(s,'G换低度'),undefined);
  f.numbers[7]='999';f.numbers[8]='0';s=project(f,h,false);
  assert.equal(select(s,'G')?.cost,0);
  h.rerolls=3;
  assert.equal(select(project(f,h,false),'G换低度'),undefined);
});
test('查看手牌后挂起的动作不能替代勾足后的弃牌，纯文字选杯不附缩略图',async()=>{
  const selected={...row('弃牌'),option:true};
  const full=project(frame(row('超出手牌上限'),selected),newHistory(),false);
  assert.equal(select(full,'F'),undefined);
  assert.equal(select(full,'1')?.label,'弃牌');
  const g=await game([{...frame({...row('左杯'),option:true}),thumb:'YQ==',cups:[{hidden:true}]}],['X']);
  await g.invoke('play');await sleep(10);
  assert.equal(g.inputs.length,1);assert.doesNotMatch(g.inputs[0],/@frame/);
});

test('实机规则重抽与换酒不混用，漏识别右侧按钮时绝不收费',()=>{
  const left=row('更改',false,116,728);
  const f={...frame({...row('接受'),option:true},left,row('梵诡 更改费300 终杯宣告 只能被超醉打倒')),
    numbers:['?','?','?','41','78','37','38','999','300']};
  const s=project(f,newHistory(),false);
  assert.equal(select(s,'G换低度酒保命'),undefined);
  assert.equal(select(s,'G高危避险'),undefined);
  assert.equal(select(s,'G免去超醉要求')?.cost,300);
  assert.equal(select(project({...f,lines:[left]},newHistory(),false),'G换水'),undefined);
});
test('实机七张牌压缩为动作和卡名，临界值与交还含义明确',()=>{
  const h=newHistory();h.note='TURN9 我32/39 梵20/78 洗牌前 5度/1度/1度';
  const items=['对决',...Array.from({length:7},(_,i)=>'看牌'+(i+1))].map(t=>({...row(t),option:true}));
  const s=project(frame(...items,row('按牌序双杯双饮≥26呕吐之吻锁≥35查验≥25重置一饮≥26查验≥25查验≥25查验≥25')),h,false);
  const text=brief(s,h);
  assert.match(text,/3=看呕吐之吻锁≥35/);assert.match(text,/4=看查验≥25/);
  assert.equal(select(s,'4')?.index,3);assert.match(text,/总增量最多6/);assert.match(text,/X终止整局接手/);
  assert.ok(text.length<380);
  const cup=project(frame({...row('中杯'),option:true},row('醉度我32/39梵20/18')),h,false);
  assert.doesNotMatch(brief(cup,h),/20\/18/);
});
test('低度主动抬升，中段留余量，超30先降，按双饮未减半判断',()=>{
  const deal=' 洗牌前 地狱生命之水9度/玛门君度5度/别西卜波本5度';
  assert.match(riskText('我3/39'+deal,'搭配'),/可稳升至20–30/);
  assert.match(riskText('我25/39'+deal,'搭配'),/控度留余量/);
  assert.match(riskText('我33/39'+deal,'选杯'),/优先降回20–30.*总增量最多5.*最高\+9会倒/);
  assert.match(riskText('我33/39'+deal,'双杯双饮 25%概率减半'),/不减半最多\+14会倒/);
  assert.match(riskText('我38/39'+deal,'选杯'),/最多0.*原度全倒/);
  assert.doesNotMatch(riskText('我1/17'+deal,'搭配'),/可稳升/);
  assert.equal(riskText('我?/39'+deal,'搭配'),'');
});
test('先读杯上度数，只有单杯详情可提供种类，水保留负号',()=>{
  const cups=['左杯','中杯','右杯'].map(t=>({...row(t),option:true}));
  const s=project({...frame(...cups),cups:[{value:'27',name:'错误名'},{value:'-3',detail:true,name:'水'},{hidden:true}]},newHistory(),false);
  assert.match(s.text,/左杯27度种类\? 2=中杯-3度水 3=右杯\?/);
  assert.doesNotMatch(s.text,/错误名/);
  assert.match(riskText('我26/38 洗牌前 9度/-3度/-3度',s.text),/左自饮会倒/);
  assert.match(doubleRisk('我26/38',['27','-3','-3']),/留左27度给梵.*-6/);
  assert.match(doubleRisk('我33/39',['5','5','9']),/也会倒/);
  assert.equal(doubleRisk('我26/38',['5',undefined,'5']),'');
});
test('单张不循环，梵诡查牌后不重复，转盘不提供普通确认',()=>{
  const opt=(t:string)=>({...row(t),option:true});
  const h=newHistory();h.deckSize=1;
  const s=project(frame(opt('对决'),opt('出这张牌'),opt('翻到下一张'),opt('翻到上一张'),row('双杯双饮Lv.3')),h,false);
  assert.doesNotMatch(s.text,/翻到/);assert.match(brief(s,h),/双饮仅拿特效牌/);
  h.recent=['查看手牌','返回'];
  const rule=project(frame(row('更改',false,116),opt('查看手牌'),opt('接受')),h,false);
  assert.doesNotMatch(rule.text,/查看手牌/);
  const wheel=project({...frame(opt('停白面求水-3'),opt('停红面求生命之水+9'),row('转盘目标中杯')),wheel:true},h,false);
  assert.equal(select(wheel,'F'),undefined);assert.equal(select(wheel,'2')?.index,1);
});
test('单杯查验后只累计干净手牌差分，混合来源与未查详情跳过',()=>{
  const makeHand=(cards:string[])=>frame(row('按牌序 '+cards.map(k=>k+'≥1').join(' ')),...cards.map((_,i)=>({...row('看牌'+(i+1)),option:true})));
  assert.equal(addedCard(['冷静'],['查验','冷静','天堂地狱']),'天堂地狱');
  assert.equal(addedCard([],['冷静','天堂地狱']),undefined);
  assert.equal(addedCard(['冷静'],['查验']),undefined);
  const book=new PairBook();
  for(const [detail,other] of [[true,false],[true,true],[false,false]] as const) {
    const d=new DrawTracker();
    d.observe(frame(),'搭配','TURN2');
    d.observe(makeHand(['查验','错乱之钟']),'手牌','TURN2');
    d.sent(frame(row(other?'重置一饮Lv.2':'查验Lv.2')),'选项','出这张牌');
    d.sent({...frame(),cups:[{value:'1',name:'测试酒',detail}]},'选杯','左杯');
    d.observe(frame(),'搭配','TURN3');
    const result=d.observe(makeHand(['错乱之钟','查验','冷静']),'手牌','TURN3');
    assert.equal(!!result,detail&&!other);book.add(result);
  }
  assert.equal(book.lookup('测试酒'),'查验+冷静?×1');
  book.add({wine:'测试酒',card:'天堂地狱'});assert.equal(book.lookup('测试酒'),'专属待核');
});
test('升级结算与弃牌分离，单独出现的卡牌说明不会导致结算',()=>{
  const h=newHistory();h.mode='table';
  assert.ok(project(frame(row('等级/20'),row('66/98')),h,false).halt);
  assert.ok(project(frame(row('初始手牌数'),row('手牌上限'),row('剩余生命（蜡烛数）')),h,false).halt);
  assert.equal(project(frame(row('超出手牌上限')),h,false).halt,undefined);
});
test('已足量勾牌的单一提交步骤不调用模型，失败决策重读且不重放操作',async()=>{
  const g=await game([frame(row('已勾足 点弃牌完成'),{...row('弃牌'),option:true}),frame(row('规则说明')),frame(row('规则说明')),frame(row('本局结束'))],['这个无效','E']);
  await g.invoke('play');await sleep(20);
  assert.equal(g.inputs.length,2);
  assert.deepEqual(g.commands.filter(c=>c.op==='act').map(c=>c.key),['click','next']);
  assert.match(g.inputs[1],/上次未执行/);
});
test('限制梵诡的灰色无法使用需要禁用，重复悬停翻牌不能无限循环',()=>{
  const h=newHistory();h.mode='table';h.deckSize=2;
  const option=(t:string)=>({...row(t),option:true});
  const f=frame(option('对决'),option('出这张牌'),option('翻到下一张'),row('查验Lv.3'),row('无法使用'));
  const a=project(f,h,false);
  assert.doesNotMatch(a.text,/出这张牌/);assert.match(a.text,/翻到下一张/);
  h.viewSteps=4;
  assert.deepEqual([...project(f,h,false).moves.keys()],['1','T','X']);
  assert.deepEqual([...project(frame(option('对决'),option('看牌1'),option('看牌2'),row('按牌序 双杯双饮≥26 查验锁≥?')),h,false).moves.keys()],['1','T','X']);
});
test('新接手可确认遗留的 OK 等级页一次，局中结算不继续',async()=>{
  const result=()=>frame(row('本局结束 等级结算'),{...row('确认上局等级',false,500,685),option:true});
  const g=await game([result(),frame(row('返回吧台',false,500,817)),frame(row('自动保存完成')),result()],['1','E','1']);
  await g.invoke('play');await sleep(20);
  assert.deepEqual(g.commands.filter(c=>c.op==='act').map(c=>c.key),['click','next']);
  assert.match(g.inputs[0],/确认上局等级/);assert.equal(g.inputs.length,2);
  assert.match((await g.invoke('status')).status,/结算/);
  const h=newHistory();h.canDismiss=true;
  assert.ok(project(frame(row('本局结束 等级结算')),h,false).halt);
  await g.w.stop();
});
test('第 21 轮规则保留到选杯，已出转移牌后不把高杯标为自饮会倒',()=>{
  const h=newHistory();
  const opt=(t:string)=>({...row(t),option:true});
  project(frame(row('更改',false,116),opt('接受'),row('终杯宣告只能被超醉(超过醉酒度上限+10)打倒'),row('使用酒诡卡将需要消耗硬币')),h,false);
  const f={...frame(row('就是它了',false,909),row('查看手牌'),row('更改',false,116)),numbers:['5','5','5','77','78','36','37','750','0']};
  h.handChecked=true;
  const s=project(f,h,false);
  assert.match(brief(s,h),/超上限\+10.*出牌扣币/);
  assert.match(brief(s,h),/免费换酒/);assert.ok(!s.moves.has('H'));
  h.card='呕吐之吻';
  const drink=project({...frame(opt('左杯'),opt('中杯'),opt('右杯')),cups:[{value:'5'},{value:'5'},{value:'5'}]},h,false);
  assert.match(brief(drink,h),/转移已出/);assert.doesNotMatch(brief(drink,h),/自饮会倒/);
});
test('实际牌面等级和转速跟当下醉度走，预选后降级或涨价不自动出牌', async()=>{
  const option=(s:string)=>({...row(s),option:true});
  const coin='天堂地狱Lv.3|抛一枚硬币|※硬币旋转速度降至25%。|醉酒度要求：26|出牌费用100';
  const cool='冷静Lv.3|自身醉酒度-8，醉酒度上限-1|醉酒度要求：26|出牌费用100';
  const hand=()=>({...frame(option('对决'),option('看牌1'),option('看牌2'),option('看牌3'),row('按牌序 天堂地狱≥26 冷静≥26 查验锁≥?')),hand:[coin,cool,'查验Lv.3|无法使用']});
  const h=newHistory();h.note='我32/38 梵39/78';
  const a=project(hand(),h,false);const msg=brief(a,h);
  assert.match(msg,/出天堂地狱3转速25%费100/);assert.match(msg,/冷静可能降级/);assert.equal(select(a,'4'),undefined);
  for(const selected of [coin,coin.replace('100','200'),coin.replace('Lv.3','Lv.2').replace('25%','50%')]){
    const detail=frame(option('对决'),option('出这张牌'),...selected.split('|').map(s=>row(s)));
    const g=await game([hand(),detail,frame(row('本局结束'))],['2','X']);
    await g.invoke('play');await sleep(20);
    assert.equal(g.inputs.length,selected===coin?1:2);
    assert.equal(g.commands.filter(c=>c.op==='act').length,selected===coin?2:1);
    await g.w.stop();
  }
});
test('预览成组查牌后自动返回，只把短摘要送入搭配决策',async()=>{
  const combo=()=>({...frame(row('更改',false,116),row('查看手牌',false,906,482),row('就是它了',false,909,803)),
    numbers:['5','5','1','26','78','31','38','700','0']});
  const card='天堂地狱≥26|天堂地狱Lv.3|※硬币旋转速度降至25%。|醉酒度要求：26';
  const peek={...frame(row('查牌区 A/D翻牌 返回结束查看'),row('返回',false,845,816)),peek:[card,card,'冷静≥26|冷静Lv.3|醉酒度要求：26']};
  const g=await game([combo(),peek,combo(),frame(row('本局结束'))],['K']);
  await g.invoke('play');await sleep(20);
  assert.equal(g.inputs.length,1);
  assert.match(g.inputs[0],/查牌 天堂地狱3速25%×2 冷静3/);
  assert.doesNotMatch(g.inputs[0],/可用 .*H/);
  assert.equal(g.commands.filter(c=>c.op==='act').length,3);await g.w.stop();
});
test('选杯复核只使用已揭示的本杯数值，冲突保留待核，不猜酒名',async()=>{
  const {checkValues}=await import('../src/decision.ts');
  const a:Frame={...frame(...['左杯','中杯','右杯'].map(t=>({...row(t),y:681,option:true}))),cups:[
    {value:'1',again:'2',detail:true,name:'贝尔芬格蜂蜜酒'},{value:'5'},{hidden:true,value:'1',name:'地狱龙舌兰'}]};
  checkValues(a,['2','5','5']);
  const verified=project(a,newHistory(),false);
  assert.match(verified.text,/左杯2度贝尔芬格蜂蜜酒/);
  assert.doesNotMatch(verified.text,/龙舌兰/);
  const b={...a,cups:[{value:'1'},{value:'5'},{hidden:true}]};
  checkValues(b,['2','5',undefined]);
  const doubtful=project(b,newHistory(),false);
  assert.match(doubtful.text,/左杯度数待核/);
  assert.doesNotMatch(doubtful.text,/左杯1度/);
});
test('八张牌和对决都能选，税条消失才清规则，牌面仍显示的费用保留',async()=>{
  const option=(s:string)=>({...row(s),option:true});
  const titles=[...Array(7).fill('恶魔的祝福≥26'),'天堂地狱≥26'];
  const cards=[...Array(7).fill('恶魔的祝福Lv.3|酒精度变为2倍|醉酒度要求：26'),
    '天堂地狱Lv.3|※硬币旋转速度降至25%。|醉酒度要求：26'];
  const f={...frame(option('对决'),...titles.map((_,i)=>option('看牌'+(i+1))),row('按牌序 '+titles.join(' '))),hand:cards};
  const h=newHistory();h.rule='出牌扣币';h.note='我28/38 梵40/78';
  for(const ruleActive of [true,null,undefined]){
    const paid=project({...f,ruleActive},h,false);
    assert.match(brief(paid,h),/出牌扣币/);
    assert.equal(select(paid,'9')?.intent,undefined);
  }
  const plain=project({...f,ruleActive:false},h,false);
  assert.equal(h.rule,undefined);
  assert.match(plain.text,/酒度×2\(7张\)/);assert.ok(select(plain,'9')?.intent);
  assert.ok(select(plain,'1'));assert.equal(select(plain,'3'),undefined);
  const {summarizePeek}=await import('../src/cards.ts');
  assert.match(summarizePeek(cards),/天堂地狱3速25%/);
  const fee=project({...f,hand:cards.map(s=>s+'|出牌费用100'),ruleActive:false},h,false);
  assert.match(fee.text,/天堂地狱3转速25%费100/);
});
test('呕吐之吻长演出连续相同十二帧，不输入，不耗模型步，恢复到梵诡与结算',async()=>{
  const f=()=>frame({...row('左杯'),option:true});
  const cut=Array.from({length:12},(_,i)=>frame(row('跳过'),...(i>6?[row('返回')]:[])));
  const rule=frame(row('更改',false,116),{...row('接受'),option:true},row('恶魔谕令 梵的醉酒度会按所饮之酒的度数减少。'));
  const g=await game([f(),...cut,rule,frame(row('本局结束'))],['1','1']);
  await g.invoke('play');await sleep(25);
  assert.equal(g.inputs.length,2);assert.match(g.inputs[1],/恶魔谕令/);
  const v=await g.invoke('status');assert.match(v.status,/结算/);assert.equal(v.steps,2);
  assert.equal(g.commands.filter(c=>c.op==='act').length,2);await g.w.stop();
  const lost=await game([f(),...cut,{status:'background'}],['1']);
  await lost.invoke('play');await sleep(20);
  assert.match((await lost.invoke('status')).status,/失焦/);assert.equal(lost.inputs.length,1);await lost.w.stop();
});
test('第12轮第二次查验，动画中杯上数字消失也不重复查验，后续饮用仍可选全部杯',async()=>{
  const opt=(t:string)=>({...row(t),option:true});
  const choose={...frame(opt('对决'),opt('出这张牌'),row('查验Lv.3')),cups:[{value:'5'},{hidden:true},{value:'1'}]};
  const slots=['左杯','中杯','右杯'].map(opt);
  const target={...frame(...slots,row('选卡牌目标 非喝酒 我34/36 梵49/78')),cups:slots.map(()=>({hidden:true}))};
  const drink={...frame(...slots,row('醉度 我34/36 梵49/78')),cups:[{value:'5'},{value:'1'},{value:'1'}]};
  const g=await game([choose,target,drink,frame(row('本局结束'))],['2','2','3']);
  await g.invoke('play');await sleep(25);
  assert.match(g.inputs[1],/左杯已查 2=中杯\? 右杯已查/);
  assert.match(g.inputs[1],/可用 2 T X/);
  assert.match(g.inputs[2],/可用 1 2 3 T X/);
  assert.deepEqual(g.commands.filter(c=>c.op==='act').map(c=>c.index),[1,1,2]);
  await g.w.stop();
});
test('死亡剧情静止超过七次观察，香草可点明确跳过，回标题不继续',async()=>{
  const story=(moved:boolean)=>({...frame(row('跳过',false,843,816)),moved});
  const title=frame(row('继续游戏',true),row('新游戏'),row('退出游戏'));
  const g=await game([...Array.from({length:7},()=>story(false)),title],['1','F']);
  await g.invoke('play');await sleep(25);
  assert.equal(g.inputs.length,1);assert.match(g.inputs[0],/持续静止.*跳过演出/);
  assert.deepEqual(g.commands.filter(c=>c.op==='act').map(c=>[c.key,c.index]),[['click',0]]);
  assert.match((await g.invoke('status')).status,/已返回标题/);await g.w.stop();
  const h=newHistory();
  for(let i=0;i<16;i++)assert.equal(project(story(i%5===0),h,false).kind,'演出');
  assert.equal(project(frame(row('灵魂强化')),h,false).moves.size,0);
});
test('新开必须是授权的首帧。普通接手、动画、重复结算和撤销都不点新游戏',async()=>{
  const ending=()=>frame(row('本局结束 等级结算',false,500,300),{...row('结局页新游戏',false,910,798),option:true});
  for(const manual of [true,false]){
    const g=await game([ending(),frame(row('交谈')),ending()],['1','E','1']);
    g.cfg.allowNamedNewGame=true;
    g.cfg.allowNewGame=manual;
    await g.invoke('play');await sleep(20);
    assert.equal(g.inputs.length,manual?2:0);
    assert.equal(g.commands.filter(c=>c.op==='act' && c.key==='click').length,manual?1:0);
    assert.match((await g.invoke('status')).status,manual?/本局结束/:/未允许/);
    await g.w.stop();
  }
  const h=newHistory();h.canDismiss=true;
  const stale=ending();stale.lines!.push(row('确定覆盖存档'));
  assert.ok(project(stale,h,true).halt);
  assert.ok(project(frame(row('本局结束 等级结算')),h,true).halt);
  const revoke=await game([ending()],[]);revoke.cfg.allowNewGame=true;
  revoke.host.cognition.request=async()=>{revoke.cfg.allowNewGame=false;return {text:'1'};};
  await revoke.invoke('play');await sleep(20);
  assert.equal(revoke.commands.filter(c=>c.op==='act').length,0);await revoke.w.stop();
});
test('第11轮转移牌的下轮代价与恶魔之肝时效进简报，无余量提醒换酒',async()=>{
  const {readCard}=await import('../src/cards.ts');
  assert.match(readCard('呕吐之吻Lv.3|下次抽牌后手牌仅剩2张查验。|醉酒度要求:34')!.effect,/下轮仅查验×2/);
  assert.match(readCard('恶魔之肝Lv.2|使饮酒时的醉酒度上升量.2。|※2回合后消失。|醉酒度要求:0')!.effect,/少升2余2轮/);
  assert.match(riskText('我35/36 梵48/78 洗牌前 5度/1度/?度','搭配 余额999 换酒费60'),/正度即倒/);
});
test('普通单局结算后只请求退出一次，误判和交还不关游戏',async()=>{
  const settle=()=>frame(row('本局结束 等级结算',false,500,300),{...row('确认上局等级',false,500,685),option:true});
  const duel=()=>frame({...row('左杯'),option:true});
  const play=await game([duel(),settle()],['1']);
  await play.invoke('play');await sleep(25);
  assert.deepEqual(play.commands.map(c=>c.op),['status','read','act','read','finish']);
  assert.match((await play.invoke('status')).status,/未确认关闭/);
  await play.w.stop();
  for(const scenario of ['关闭设置','没打过','切出','用户交还','普通胜利字样','存档风险','未提交']){
    const end:Frame=scenario==='切出'?{status:'background'}:scenario==='普通胜利字样'?frame(row('你赢了')):
      scenario==='存档风险'?frame(row('覆盖存档')):settle();
    const g=await game([scenario==='没打过'?frame(row('交谈')):duel(),end],
      [scenario==='用户交还'?'X':scenario==='没打过'?'E':'1'],scenario==='未提交'?'unknown':'sent');
    g.cfg.closeAfterMatch=scenario!=='关闭设置';
    await g.invoke('play');await sleep(20);
    assert.ok(!g.commands.some(c=>c.op==='finish'),scenario);
    await g.w.stop();
  }
});
test('第13轮自动看牌，漏读可原地复查，危急时给出手牌与付费换酒的后果',async()=>{
  const deal=(v:string)=>({...frame(row('TURN13'),row('更改',false,116,728),row('查看手牌',false,906,482),
    row('就是它了',false,909,803)),numbers:['5','1',v,'48','78','35','36','969','60'],drinks:['玛门君度','地狱味美思','路西法苦艾酒']});
  const preview={...frame(row('查牌区 A/D翻牌 返回结束查看'),row('返回',false,845,816)),peek:['查验≥25|查验Lv.3|有60%的概率额外辨认一杯酒。|醉酒度要求：25']};
  const g=await game([deal('?'),preview,deal('?'),deal('1'),frame(row('本局结束'))],['P','G正度即倒换水保命']);
  await g.invoke('play');await sleep(30);
  assert.deepEqual(g.commands.filter(c=>c.op==='act').map(c=>c.index),[2,1,1]);
  assert.equal(g.inputs.length,2);assert.match(g.inputs[0],/P原地复查/);assert.match(g.inputs[1],/只见查验.*不能降度/);
  assert.match(g.inputs[1],/原度能喝0\/3/);assert.match(g.inputs[1],/余额969 换酒费60/);
  assert.doesNotMatch(g.inputs[1],/P原地复查/);
  await g.w.stop();
});
test('看牌与出牌分开，V序号只悬停读详情，不默认确认',async()=>{
  const opt=(t:string)=>({...row(t),option:true});
  const card='冷静Lv.3|自身醉酒度-8，醉酒度上限-1|醉酒度要求：26';
  const hand={...frame(opt('对决'),opt('看牌1'),row('按牌序 冷静≥26'),row('查看状态',false,843,482)),hand:[card]};
  const s=project(hand,newHistory(),false);
  assert.ok(select(s,'2')?.intent);
  assert.equal(select(s,'V2')?.intent,undefined);
  assert.equal(select(s,'V1'),undefined);assert.equal(select(s,'V9'),undefined);
  const detail=frame(opt('对决'),opt('出这张牌'),...card.split('|').map(t=>row(t)));
  const g=await game([hand,detail],['V2','X']);
  await g.invoke('play');await sleep(25);
  assert.match(g.inputs[0],/V.*只看/);assert.match(g.inputs[1],/自身醉酒度-8/);
  assert.equal(g.commands.filter(c=>c.op==='act').length,1);await g.w.stop();
});
test('状态按钮仅在可定位时开放，读完返回并保留本轮效果，下一搭配清除',async()=>{
  const opt=(t:string)=>({...row(t),option:true});
  const drink=()=>({...frame(opt('左杯'),opt('中杯'),opt('右杯'),row('查看状态',false,906,567)),cups:[{value:'5'},{hidden:true},{hidden:true}]});
  const panel=frame(row('状态详情'),row('脑雾'),row('使用酒诡卡所需醉酒度+20'),row('返回',false,845,817));
  const h=newHistory();
  assert.equal(select(project(frame(opt('左杯')),h,false),'I'),undefined);
  const g=await game([drink(),panel,drink(),frame(row('TURN8'),row('就是它了',false,909)),frame(row('游戏结束'))],['I','B','2','K']);
  await g.invoke('play');await sleep(30);
  assert.match(g.inputs[0],/I查状态/);assert.match(g.inputs[1],/状态详情/);assert.match(g.inputs[2],/状态页.*脑雾/);
  assert.doesNotMatch(g.inputs[3],/脑雾/);assert.deepEqual(g.commands.filter(c=>c.op==='act').map(c=>c.index),[3,3,1,1]);await g.w.stop();
});
test('规则页预览和下一轮净变化，扣币、脑雾及变更杯面风险保留在正确阶段',async()=>{
  const {acceptDeal}=await import('../src/board-info.ts');
  const h=newHistory(), opt=(t:string)=>({...row(t),option:true});
  h.note='TURN11 我34/36 梵39/78 洗牌前 5度/5度/1度';acceptDeal(h);
  project(frame(row('更改',false,116),opt('接受'),row('脑雾 使用酒证卡所需醉酒度+20'),row('使用酒诡卡将需要消耗硬币。')),h,false);
  const offer={...frame(row('TURN12'),row('就是它了',false,909)),numbers:['5','1','1','49','78','34','36','999','0'],ruleActive:true};
  const msg=brief(project(offer,h,false),h);
  assert.match(msg,/脑雾.*门槛\+20/);assert.match(msg,/出牌扣币/);assert.match(msg,/上轮净变 我0 梵\+10/);
  const changed=brief(project({...offer,ruleActive:false},h,false),h);
  assert.doesNotMatch(changed,/出牌扣币|脑雾/);
  h.changedCups=true;h.note='TURN12 我34/36 梵49/78 洗牌前 5度/5度/5度';
  const cup=brief(project({...frame(opt('左杯')),cups:[{value:'-3',detail:true,name:'水'}]},h,false),h);
  assert.doesNotMatch(cup,/原度全倒/);assert.match(cup,/当前杯面/);
});

test('本局查到的5度可用于紧接的碎杯目标，换局面或读数冲突即失效',async()=>{
  const opt=(t:string)=>({...row(t),option:true});
  const deal={...frame(row('TURN2'),row('就是它了',false,909)),numbers:['5','1','1','1','78','5','37','994','0']};
  const card={...frame(opt('对决'),opt('出这张牌'),row('碎杯破局Lv.1'),row('砸碎一个酒杯'),row('醉酒度要求:2')),
    cups:[{value:'5'}, {hidden:true},{hidden:true}]};
  const target={...frame(opt('左杯'),opt('中杯'),opt('右杯'),row('选卡牌目标非喝酒')),cups:[{hidden:true},{hidden:true},{hidden:true}]};
  const g=await game([deal,card,target,deal,frame(row('本局结束'))],['K','2','2','X']);
  await g.invoke('play');await sleep(30);
  assert.match(g.inputs[2],/出牌前已见左5度，保留左杯/);
  assert.match(g.inputs[2],/中杯\? 3=右杯\?/);
  assert.doesNotMatch(g.inputs[3],/前已见/);
  const h=newHistory();h.note='我5/37 梵1/78 洗牌前 5度/1度/1度';h.card='碎杯破局';
  h.beforeTarget={card:h.card,deal:h.note,values:['5'],original:true};
  const conflict=brief(project({...target,cups:[{value:'1'},{hidden:true},{hidden:true}]},h,false),h);
  assert.match(conflict,/读数不符/);assert.doesNotMatch(conflict,/保留左杯/);
  await g.w.stop();
});
test('出牌结算后只请求一次收起默认选中的说明，V看牌时保留说明',async()=>{
  const opt=(t:string)=>({...row(t),option:true});
  const hand={...frame(opt('对决'),opt('看牌1'),row('按牌序 查验≥1')),hand:['查验Lv.1|醉酒度要求:1']};
  const card=frame(opt('对决'),opt('出这张牌'),row('查验Lv.1'),row('醉酒度要求:1'));
  const target=frame(opt('左杯'),opt('中杯'),opt('右杯'),row('选卡牌目标非喝酒'));
  const g=await game([hand,card,target,{status:'blank',game:'g1',report:'overview'},hand,card],['2','1','V2','X']);
  await g.invoke('play');await sleep(30);
  assert.deepEqual(g.commands.filter(c=>c.op==='read').map(c=>!!c.overview),[false,false,true,true,false,false]);
  assert.equal(g.inputs.length,4);await g.w.stop();
});

test('第18轮实测顺序。先选目标再让模型选红白，等待动画，复核改杯结果与另外两杯',async()=>{
  const opt=(t:string)=>({...row(t),option:true});
  const deal={...frame(row('TURN18'),row('就是它了',false,909)),numbers:['5','5','1','57','78','24','36','124','0']};
  const prior=[{value:'5'}, {hidden:true},{hidden:true}];
  const card={...frame(opt('对决'),opt('出这张牌'),row('天堂地狱Lv.2'),row('硬币旋转速度降至50%'),row('醉酒度要求:14')),cups:prior};
  const target={...frame(opt('左杯'),opt('中杯'),opt('右杯'),row('选卡牌目标 非喝酒 我24/36 梵57/78')),cups:prior};
  const wheel={...frame(opt('停白面求水-3'),opt('停红面求生命之水+9'),row('转盘目标左杯')),wheel:true};
  const drink={...frame(opt('左杯'),opt('中杯'),opt('右杯'),row('醉度 我20/36 梵57/78')),cups:[{value:'9',name:'地狱生命之水',detail:true},{hidden:true},{hidden:true}]};
  const g=await game([deal,card,target,wheel,frame(row('你的祈祷,有人听到了吗')),drink,frame(row('本局结束'))],['K','2','1','2','2']);
  await g.invoke('play');await sleep(30);
  assert.equal(g.inputs.length,5);
  assert.match(g.inputs[3],/停红面/);assert.match(g.inputs[4],/新读20\/36待核.*\n[\s\S]*2选未改杯/);
  assert.match(g.inputs[4],/中杯\?.*右杯\?/);
  assert.equal(g.commands.filter(c=>c.op==='read')[4].overview,true);
  await g.w.stop();
});

const choice=(s:string)=>({...row(s),option:true});
const noisy=()=>frame(row('甾叩1,'),row('76'),row('跳过'),row('返回'));
const shownCups=()=>frame(choice('左杯'),choice('中杯'),choice('右杯'),row('醉度 我24/36 梵57/78'));
const finalPage=()=>frame(row('本局结束 等级结算',false,500,300),{...row('确认上局等级',false,500,685),option:true});
test('实机对白噪声、残留的三杯和跳过都不产生额外输入；目标和饮用分开',async()=>{
 const target=()=>frame(choice('左杯'),choice('中杯'),choice('右杯'),row('选卡牌目标 非喝酒 我24/36 梵57/78'));
 const g=await game([frame(choice('对决')),frame(row('是这个、!')),frame(choice('对决')),target(),target(),noisy(),
   shownCups(),shownCups(),noisy(),frame(row('彻底嗨起来了')),frame(row('TURN19'),row('基础点数：33')),
   finalPage()],['1','2','1']);
 await g.invoke('play');await sleep(30);
 assert.equal(g.inputs.length,3);assert.match(g.inputs[1],/指定目标/);
 assert.deepEqual(g.commands.filter(c=>c.op==='act').map(c=>c.index),[0,1,0]);
 assert.equal(g.commands.filter(c=>c.op==='finish').length,1);await g.w.stop();
});
test('双杯等待第一杯消失才送第二次决策，沿用当前菜单名称',async()=>{
 const two=frame(choice('对决'),choice('出这张牌'),row('双杯双饮Lv.3'),row('选定2杯酒'),row('醉酒度要求:26'));
 const rest=()=>frame(choice('左杯'),choice('右杯'),row('醉度 我27/37 梵59/78'));
 const g=await game([two,shownCups(),shownCups(),frame(choice('中杯'),choice('右杯')),rest(),rest(),finalPage()],['2','2','2']);
 await g.invoke('play');await sleep(30);
 assert.equal(g.inputs.length,3);assert.match(g.inputs[2],/1=左杯.*2=右杯/);
 assert.equal(g.commands.filter(c=>c.op==='act').length,3);await g.w.stop();
});
test('付费后必须看见余额变化，旧面板和未知余额不重付',async()=>{
 const offer=(n:string)=>({...frame(row('更改',false,116,728),row('就是它了',false,909,803)),numbers:['5','5','1','55','78','31','37',n,'30']});
 const g=await game([offer('121'),offer('121'),offer('?'),offer('91'),finalPage()],['G换酒找低度','K']);
 await g.invoke('play');await sleep(30);
 assert.equal(g.inputs.length,2);assert.match(g.inputs[1],/余额91/);
 assert.deepEqual(g.commands.filter(c=>c.op==='act').map(c=>c.index),[0,1]);await g.w.stop();
});
test('反复同一选杯画面最多等待一次阶段时限，绝不重复喝或误确认',async()=>{
 const g=await game(Array.from({length:51},shownCups),['1','2','3']);
 await g.invoke('play');await sleep(25);
 assert.match((await g.invoke('status')).status,/等饮用结果超时/);
 assert.equal(g.commands.filter(c=>c.op==='act').length,1);assert.equal(g.inputs.length,1);await g.w.stop();
});
test('读牌和弃牌时仅允许同一窗口明确未发的静默归中，丢弃旧帧；失焦人工干预未知结果均停',async()=>{
 for(const key of ['act','read','focus','manual','unknown','stale','loop','cancel']){
   const center:Frame={status:'rejected',report:'recenter',error:'光标归中，旧帧作废',game:'g1'};
   const submit=()=>frame(choice('弃牌'),row('已勾足 点弃牌完成'));
   const log:Command[]=[];let i=0,asked=0;
   const cfg={...JIUGUI.defaults(),enabled:true,allowControl:true};
   const bridge:Bridge={async request(c){
     log.push(c);
     if(c.op==='status')return {status:'ready',game:'g1'};
     if(c.op==='read'){
       i++;
       if(key==='read'&&i===1)return center;
       if(key==='loop')return center;
       if(key==='cancel'&&i===1){cfg.allowControl=false;return center;}
       if(i===1)return submit();
       if(i===2)return shownCups();
       return finalPage();
     }
     if(c.op==='act'&&i===1){
       if(key==='focus')return {status:'stop',error:'F8 停止'};
       if(key==='manual')return {status:'rejected',error:'光标已移动'};
       if(key==='stale')return {...center,game:'g2'};
       if(key==='unknown')return {...center,status:'unknown'};
       return center;
     }
     return {status:'sent',game:'g1'};
   },close(){}};
   const w=new JiuguiWorld({cfg,timezone:'Asia/Singapore',bridge,sleep:async()=>{}});
   await w.start({modelFacts:{accepts:()=>false},cognition:{request:async()=>{asked++;return {text:'2'};}},pushEvent:async()=>({})} as any);
   const call=async(m:string)=>w.webUi().invoke!('play',m,[]) as Promise<any>;
   await call('play');await sleep(20);
   const v=await call('status');
   if(key==='act'||key==='read'){
     assert.equal(asked,1);assert.equal(log.at(-1)?.op,'finish');
     assert.equal(log.filter(c=>c.op==='act').at(-1)?.index,1);
     if(key==='act')assert.notEqual(log.filter(c=>c.op==='act')[0].frame,log.filter(c=>c.op==='act')[1].frame);
   }else{
     assert.equal(asked,0,key);assert.equal(v.mode,'');assert.ok(!log.some(c=>c.op==='finish'));
     if(key==='loop')assert.equal(i,3);
     else assert.equal(i,1);
   }
   await w.stop();
 }
});


import {ShowNotes} from '../src/show-notes.ts';
test('直播解说只随轮次变化，无轮数复读和查看手牌后不重复，不泄露暗杯',()=>{
 const n=new ShowNotes(), h=newHistory();
 const deal=(round:string)=>project({...frame(row(round),row('就是它了',false,909)),numbers:['9','-3','-3','29','78','21','37','154','0']},h,false);
 assert.match(n.update(deal('TURN10'),h)!,/第10轮，我21\/37 梵29\/78，候选酒度9、-3、-3/);
 assert.equal(n.update(deal('TURN10'),h),undefined);
 assert.equal(n.update(deal(''),h),undefined);
 assert.match(n.update(deal('TURN11'),h)!,/第11轮/);
 const drawn=project({...shownCups(),cups:[{hidden:true,value:'9',name:'不应显示',detail:true},{value:'5',name:'尚未核实'},{value:'1',name:'地狱味美思',detail:true}]},h,false);
 const changed=n.update(drawn,h)!;
 assert.match(changed,/中5度、右1度地狱味美思/);assert.doesNotMatch(changed,/不应显示|尚未核实|左9/);
 assert.equal(n.update(drawn,h),undefined);
});
test('转盘解说区分意图与实际读数，旧帧和隐藏杯不报成功，满度也须等结算',()=>{
 const n=new ShowNotes(),h=newHistory();
 const scene=(c:any)=>project({...frame(choice('对决')),cups:[c,{hidden:true},{hidden:true}]},h,false);
 n.watchWheel(0,9);
 for(const c of [{value:'5'},{hidden:true,value:'9'},{value:'9',conflict:'8或9'}])assert.equal(n.update(scene(c),h),undefined);
 assert.match(n.update(scene({value:'-3'}),h)!,/目标9度，左杯现读-3度/);
 assert.equal(n.update(scene({value:'-3'}),h),undefined);
 const full=project(frame(row('梵已满度对白 我33/36 梵78/78')),h,false);
 assert.match(n.update(full,h)!,/等结算/);assert.equal(n.update(full,h),undefined);
 const reward=project(frame(row('女神碎片'),row('OK')),h,false);
 assert.match(n.update(reward,h)!,/女神碎片/);assert.equal(n.update(reward,h),undefined);
});
test('梵的上限跳变要先复查，不根据75误报结束线',()=>{
 const h=newHistory();h.previousDeal={self:24,cap:36,opponent:57,limit:78};
 const turn=(v:string)=>project({...frame(row('TURN19'),row('就是它了',false,909)),numbers:['15','15','3','62',v,'33','36','163','0']},h,false);
 const d=turn('75');assert.ok(d.moves.has('P'));assert.match(h.note,/梵62\/\?/);assert.doesNotMatch(brief(d,h),/梵差13/);
 h.readAgain=true;turn('78');assert.match(h.note,/梵62\/78/);
});


test('自动局 I 后等状态一览出现，读完自动返回，残留旧画面不再选杯或返回',async()=>{
 const f=()=>frame(choice('左杯'),choice('中杯'),choice('右杯'),row('查看状态',false,906,567));
 const board=()=>frame(row('返回',false,837,916),row('状态一览 我23/36 梵56/78'));
 const g=await game([f(),f(),board(),board(),f(),finalPage()],['I','2']);
 await g.invoke('play');await sleep(25);
 assert.equal(g.inputs.length,2);assert.match(g.inputs[1],/我23\/36 梵56\/78/);
 assert.deepEqual(g.commands.filter(c=>c.op==='act').map(c=>c.index),[3,0,1]);await g.w.stop();
});
test('仅已参与本局的满度对白免决策，奖励、选择和刚接手的对白均需另判',async()=>{
 const s=()=>frame(row('梵已满度对白 我33/36 梵78/78'));
 const g=await game([shownCups(),s(),s(),s(),frame(row('女神碎片'),row('OK')),s(),finalPage()],['1','F']);
 await g.invoke('play');await sleep(25);
 assert.equal(g.inputs.length,2);assert.match(g.inputs[1],/女神碎片/);
 assert.deepEqual(g.commands.filter(c=>c.op==='act').map(c=>c.key),['click','ok','ok','ok','ok','ok']);
 assert.equal(g.commands.filter(c=>c.op==='finish').length,1);await g.w.stop();
 const p=await game([s()],['X']);await p.invoke('play');await sleep(25);
 assert.equal(p.inputs.length,1);assert.equal(p.commands.filter(c=>c.op==='act').length,0);await p.w.stop();
 for(const extra of [row('女神碎片'),row('是否继续'),choice('接受'),row('重试')]){
   const page=s();page.lines!.push(extra);assert.notEqual(project(page,newHistory(),false).moves.get('F')?.label,'推进满度对白');
 }
});
test('已送停转后等待真实杯面，旧硬币画面不会再送指令',async()=>{
 const spin=()=>({...frame(choice('停白面求水-3'),choice('停红面求生命之水+9'),row('转盘目标左杯')),wheel:true});
 const g=await game([spin(),spin(),spin(),shownCups(),finalPage()],['2','1']);
 await g.invoke('play');await sleep(25);
 assert.equal(g.inputs.length,2);assert.deepEqual(g.commands.filter(c=>c.op==='act').map(c=>c.index),[1,0]);await g.w.stop();
});

test('付费梵诡的理由可以引用余额之前的规则名，菜单词不能授权付费，漏理由会重新询问',async()=>{
 const rule=(n:string)=>({...frame(choice('接受'),row('更改',false,116,728),row('终杯宣告'),row('梵诡 G仅随机换规则 不换酒 我36/37 梵77/78 余额'+n+' 更改费350')),
  numbers:['?','?','?','77','78','36','37',n,'350']});
 const h=newHistory(),page=project(rule('750'),h,false);
 assert.match(brief(page,h),/G附规则名和理由/);
 for(const a of ['G','G接受','G余额','G梵诡','G随机换规则','G换水'])assert.equal(select(page,a),undefined,a);
 assert.equal(select(page,'G终杯宣告不利')?.cost,350);
 const g=await game([rule('750'),rule('750'),rule('750'),rule('400'),frame(row('本局结束'))],['G','G终杯宣告不利','1']);
 await g.invoke('play');await sleep(30);
 assert.equal(g.inputs.length,3);assert.match(g.inputs[1],/上次未执行.*不能只回G/);
 assert.deepEqual(g.commands.filter(c=>c.op==='act').map(c=>c.index),[1,0]);await g.w.stop();
});
