import test from 'node:test';
import assert from 'node:assert/strict';
import {brief,project,newHistory,select,type History} from '../src/decision.ts';
import {PairBook} from '../src/wines.ts';
import {plan} from '../src/tactics.ts';
import type {Frame} from '../src/bridge.ts';

const row=(t:string,option=false,x=500,y=500)=>({t,option,x,y,h:20,w:33,hot:false});
const opt=(s:string)=>row(s,true);
const frame=(...lines:ReturnType<typeof row>[]):Frame=>({status:'ready',frame:'test',lines});
const check='查验Lv.3|额外60%|醉酒度要求:25',kiss='呕吐之吻Lv.3|下次抽牌后手牌仅剩2张查验|醉酒度要求:34',smash='碎杯破局Lv.3|砸碎一个酒杯|醉酒度要求:26',bless='恶魔的祝福Lv.2|使所选的一杯酒度数变为3倍。|醉酒度要求:22',double='双杯双饮Lv.3|25%|选定2杯酒|醉酒度要求:26',cool='冷静Lv.3|自身醉酒度-8,醉酒度上限-1|醉酒度要求:26';
const hand=(cards:string[],cups?:Frame['cups'])=>({...frame(opt('对决'),...cards.map((_,i)=>opt('看牌'+(i+1))),row('按牌序 '+cards.map(x=>x.split('Lv')[0]+'≥'+x.split('要求:')[1]).join(' '))),hand:cards,cups});
const cup=(n:number,name?:string)=>({value:String(n),name,detail:!!name});
const cups=(c:Frame['cups'],target=false)=>({...frame(...['左杯','中杯','右杯'].map((x,i)=>row(x,true,[348,500,652][i],target?800:681)),row(target?'选卡牌目标 非喝酒':'选吧')),cups:c});
const hist=(note:string,extra:Partial<History>={}):History=>({...newHistory(),pairs:new PairBook(),note,...extra});
const pick=(f:Frame,h:History)=>plan(project(f,h,false),h);

test('临界回合先保住后手。普通过线与终杯分别验算',()=>{
  const h=hist('我34/36 梵39/78 洗牌前 5度/5度/1度');
  assert.match(pick(hand([kiss,smash,check,double]),h),/^3碎杯/);
  h.note='我34/36 梵39/? 洗牌前 5度/5度/1度';
  assert.match(pick(hand([kiss,smash,check,double]),h),/^3碎杯/);
  h.note='我34/36 梵74/78 洗牌前 5度/5度/5度';
  const f=hand([cool,check,kiss]);
  const text=brief(project(f,h,false),h);
  assert.match(text,/4出吻.*单转最低\+5/);assert.doesNotMatch(text,/优先降回/);
  h.rule='终杯须超上限+10，普通过线会恢复';
  assert.match(pick(f,h),/^2冷静/);
  h.rule='恶魔谕令，梵饮酒会减醉';
  assert.doesNotMatch(pick(f,h),/够结束/);
});
test('桌面完全可见才规划两杯，逐一轮换最高杯与动作序号',()=>{
  for(let i=0;i<3;i++){
    const h=hist('我27/37 梵59/78 洗牌前 5度/1度/1度',{changedCups:true});
    const board=[cup(1),cup(1),cup(1)];board[i]=cup(20);
    const choice=pick(hand([check,double],board),h);
    assert.match(choice,new RegExp('3双饮.*共2，留'+'左中右'[i]+'20'));
    assert.doesNotMatch(pick(hand([check,double],board.map((c,j)=>i===j?{...c,hidden:true}:c)),h),/20够结束/);
    h.note='我35/37 梵59/78 洗牌前 5度/1度/1度';
    assert.doesNotMatch(pick(hand([double],board),h),/双饮.*留/);
  }
});
test('先加倍再留高，终杯不会把未够超醉的15度当成可结束',()=>{
  const h=hist('我27/39 梵72/78 洗牌前 5度/1度/1度',{rule:'终杯须超上限+10',changedCups:true});
  assert.match(pick(hand([double,bless],[cup(15),cup(1),cup(1)]),h),/^3祝福左到45/);
  h.card='碎杯破局';
  assert.match(pick(cups([cup(15),cup(1),cup(10)],true),h),/^2砸中/);
  h.rule='梵饮酒会减醉';
  assert.match(pick(cups([cup(15),cup(1),cup(10)],true),h),/^1砸高/);
});
test('先看度数再权衡专属，未打开的酒名及冲突均不用于选择',()=>{
  const h=hist('我34/36 梵49/78 洗牌前 1度/1度/5度');
  const f=cups([cup(5,'撒旦伏特加'),cup(1,'贝尔芬格蜂蜜酒'),cup(1,'地狱味美思')]);
  assert.match(pick(f,h),/^2.*错乱之钟/);
  f.cups![1].detail=false;
  assert.doesNotMatch(brief(project(f,h,false),h),/错乱之钟|蜜酒/);
  f.cups![1].conflict='1或5';
  assert.match(pick(f,h),/^P/);
  h.readAgain=true;assert.match(pick(f,h),/^3/);
});
test('三高先转移和随机换酒是不同选择，付费理由须经动作校验',()=>{
  const h=hist('',{peek:'呕吐之吻MAX转移即饮'});
  const f={...frame(row('更改',false,116,728),row('就是它了',false,909,803)),numbers:['5','5','1','71','78','36','37','750','0']};
  assert.match(pick(f,h),/^G免费/);
  f.numbers[2]='5';assert.match(pick(f,h),/^K后转移/);
  const rule={...frame(opt('接受'),row('更改',false,116,728),row('梵诡 我34/36 梵49/78 余额999 更改费200'),row('恶魔谕令 梵的醉酒度会按所饮之酒的度数减少。')),numbers:['?','?','?','49','78','34','36','999','200']};
  const s=project(rule,h,false),code=plan(s,h).split('只答')[1];
  assert.equal(select(s,code)?.cost,200);
  assert.equal(select(s,'G'),undefined);
  rule.numbers[7]='?';assert.doesNotMatch(pick(rule,h),/G恶魔/);
});
test('双杯第二选按首杯与当前剩余杯合计，序号按当前菜单映射',()=>{
  const h=hist('我27/37 梵59/78 洗牌前 5度/1度/1度',{card:'双杯双饮',doubleFirst:{me:27,cap:37,amount:2}});
  const f={...frame(opt('中杯'),opt('右杯')),cups:[{hidden:true},cup(20),cup(1)]};
  assert.match(pick(f,h),/^2两杯共3，留20/);
  h.doubleFirst!.amount=undefined;
  assert.doesNotMatch(pick(f,h),/两杯共/);
});
test('开场提示含干杯也不算对局。到标题页仍须核对新局权限',()=>{
  const h=hist('');
  const notice=frame(row('来自地狱酒吧的请求',false,273,250),row('本作包含与酒类及饮酒相关的内容。'),row('那么，为地狱干杯。'));
  assert.equal(project(notice,h,true).kind,'启动提示');
  assert.equal(h.started,false);
  assert.equal(project(frame(row('跳过',false,898,941)),h,true).kind,'片头');
  assert.equal(h.started,false);
  const menu=frame(row('新游戏',false,500,550),row('制作人员',false,500,780));
  assert.ok(project(menu,h,false).halt);
  assert.equal(project(menu,h,true).kind,'标题');
  assert.ok(project({...notice,lines:[...notice.lines!,row('覆盖存档')]},hist(''),true).halt);
});

test('早期终杯与濒临胜负不同，记分牌被遮时只引用上轮读数，连付有成本提示',()=>{
  const screen=(numbers:string,balance=999,cost=350,rule='终杯宣告 超过醉酒度上限+10，诡计税')=>({...frame(opt('接受'),row('更改',false,116,728),row('梵诡 '+numbers+'余额'+balance+'更改费'+cost),row(rule)),numbers:['?','?','?','?','?','6','37',String(balance),String(cost)]});
  const h=hist('',{previousDeal:{self:13,cap:37,opponent:13,limit:78}});
  const early=screen('我6/37梵?/?');
  const t=brief(project(early,h,false),h);
  assert.match(t,/上次选酒时我13\/37 梵13\/78/);assert.doesNotMatch(t,/我6\/37/);
  assert.match(t,/1接受.*暂不为终杯付费/);
  assert.match(pick(screen('我36/37梵77/78'),h),/G终杯宣告/);
  const next=screen('我6/37梵?/?',299,280,'恶魔谕令 末日决战');
  h.rerolls=2;h.ruleSpend=700;
  const b=brief(project(next,h,false),h);
  assert.match(b,/本次已提交改规则费700.*G后余19/);
  assert.match(b,/1接受，已经付过一次/);
  assert.doesNotMatch(b,/选重抽只答/);
});
test('弃牌仅提示此前真实看见的重复项，下一搭配清空',()=>{
  const h=hist('我18/37 梵18/78 洗牌前 5度/1度/1度');
  project(hand([double,double,check]),h,false);
  const discard=()=>frame(opt('勾选这张'),opt('翻到下一张待弃'),row('弃牌必选 还需选1张'),row('查验Lv.1'));
  assert.match(brief(project(discard(),h,false),h),/抽牌前重复 双杯双饮/);
  project(frame(row('就是它了',false,909,803)),h,false);
  assert.doesNotMatch(brief(project(discard(),h,false),h),/抽牌前重复/);
});

test('第17轮查看状态不是选目标，重新接手也只可返回，冷静后的分数同步',()=>{
  const back=row('返回',false,837,916);
  const h=hist('我31/37 梵56/78 洗牌前 5度/1度/1度',{card:'查验',statusRequested:true,cooled:true});
  const raw=frame(back,row('选卡牌目标 非喝酒 我23/36 梵56/78'),opt('左杯'),opt('中杯'),opt('右杯'));
  const p=project(raw,h,false);
  assert.equal(p.kind,'查看状态');assert.equal(select(p,'1'),undefined);assert.equal(select(p,'B')?.index,0);
  assert.equal(h.note,'我23/36 梵56/78 洗牌前 5度/1度/1度');
  const empty=newHistory(), reopened=project(frame(back,row('状态一览 我23/36 梵56/78')),empty,false);
  assert.equal(select(reopened,'B')?.index,0);assert.equal(select(reopened,'I'),undefined);
  assert.equal(empty.note,'我23/36 梵56/78');
  assert.equal(project(raw,newHistory(),false).kind,'指定目标');
  assert.equal(select(project(frame(back,row('边框待核 我23/36 梵56/78')),empty,false),'B'),undefined);
});
test('冷静详情漏级别需明确门槛，收费或禁用时不允许 F 盲确认',()=>{
  const raw=[row('手牌区 A/D翻牌 F确认使用'),row('冷静Lv'),row('醉酒度要求:26')];
  const h=hist('我31/37 梵56/78');
  assert.equal(select(project(frame(...raw),h,false),'F')?.label,'出这张牌');
  for(const t of ['醉酒度未满足','无法使用','出牌费用100'])
    assert.equal(select(project(frame(...raw,row(t)),h,false),'F'),undefined);
  assert.equal(select(project(frame(...raw),hist('我23/36 梵56/78'),false),'F'),undefined);
});
test('重复重置只有在限制、其余锁定且原酒全安全时才提示结束出牌',()=>{
 const reset='重置一饮Lv.2|随机酒诡卡|醉酒度要求:22';
 const h=hist('我29/37 梵55/78 洗牌前 5度/1度/1度',{resets:1,rule:'只可用一种牌'});
 const f=hand([reset,kiss]);
 assert.match(pick(f,h),/重复重置/);
 h.note='我34/37 梵55/78 洗牌前 5度/1度/1度';
 assert.doesNotMatch(pick(f,h),/重复重置/);
});

test('第18轮查牌返回遇到动画，保留预览，只能返回。接手时无预览也不能盲确认',()=>{
  const back=row('返回',false,844,829), same=frame(back,row('查牌区 A/D翻牌 返回结束查看'),row('查验Lv.2'));
  const h=hist('TURN18 我24/36 梵57/78',{handChecked:true,peek:'冷静2 查验2'});
  for(const history of [h,newHistory()]){
    const panel=project(same,history,false);
    assert.equal(panel.kind,'查牌');
    assert.equal(select(panel,'1')?.index,0);
    for(const code of ['F','A','D','B'])assert.equal(select(panel,code),undefined);
  }
  assert.equal(h.peek,'冷静2 查验2');
  assert.equal(project(frame(back,row('76')),h,false).kind,'演出');
});

test('满度对白只能推进，不视作已结算，不覆盖存档或再来一局',()=>{
  const marker=row('梵已满度对白 我33/36 梵78/78');
  const h=hist('我33/36 梵62/78');
  const scene=project(frame(marker),h,true);
  assert.equal(scene.kind,'剧情');assert.equal(h.note,'我33/36 梵78/78');
  assert.equal(select(scene,'F')?.label,'推进满度对白');assert.equal(select(scene,'1'),undefined);
  for(const other of ['再来一局','覆盖存档','新游戏','返回标题画面']){
    assert.ok(project(frame(marker,row(other)),h,true).halt);
  }
});

test('第18轮改了一杯可界定其余上界。未查不赋值，反向效果、余量不足、读数冲突禁用',()=>{
 const h=hist('我24/36 梵57/78 洗牌前 5度/5度/1度',{changedCups:true,card:'天堂地狱',changedOne:{seat:0,old:'5',pool:'5度/5度/1度'}});
 const nine=cup(9,'地狱生命之水'),f=cups([nine,{hidden:true},{hidden:true}]);
 const p=brief(project(f,h,false),h);
 assert.match(p,/2选未改杯，按原池最多5度，留左9给梵/);assert.match(p,/2=中杯\? 3=右杯\?/);
 assert.match(pick(hand([bless],f.cups),h),/^2祝福左到27/);
 h.rule='梵饮酒会减醉';assert.doesNotMatch(pick(f,h),/选未改杯/);
 h.rule='';h.note=h.note.replace('24','31');assert.doesNotMatch(pick(f,h),/选未改杯/);
 h.note=h.note.replace('31','24');h.changedOne!.old='7';assert.doesNotMatch(pick(f,h),/选未改杯/);
 h.changedOne!.old='5';f.cups![1].conflict='1或5';assert.doesNotMatch(pick(f,h),/选未改杯/);
});
test('选杯前醉度无故读低不放大余量，同屏复查恢复后清除冲突',()=>{
 const h=hist('我24/36 梵57/78 洗牌前 5度/5度/1度');
 const screen=(n:number)=>frame(opt('左杯'),row('醉度 我'+n+'/36 梵57/78'));
 const p=brief(project(screen(20),h,false),h);
 assert.match(p,/新读20\/36待核/);assert.match(p,/增量最多11/);
 assert.match(h.note,/我24\/36/);
 assert.doesNotMatch(brief(project(screen(24),h,false),h),/待核/);
});
test('第19轮确认三倍高酒与唯一可用转移。已够结束不刷酒',()=>{
 const h=hist('',{peek:'呕吐之吻2转移即饮下轮仅查验×1 冷静3锁'});
 project(frame(opt('接受'),row('梵诡 G仅随机换规则'),row('本回合只可使用1种随机的酒诡卡。')),h,false);
 assert.match(h.rule!,/只可用一种牌/);
 const f={...frame(row('更改',false,116,728),row('就是它了',false,909,803)),numbers:['15','15','3','62','78','33','36','163','0']};
 assert.match(pick(f,h),/K后转移.*最低\+18已够/);
 const k2='呕吐之吻Lv.2|下次抽牌后手牌仅剩1张查验|醉酒度要求:32';
 assert.match(pick(hand([k2]),h),/^2出吻.*最低\+18够结束/);
});
