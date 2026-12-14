import type {Command,Frame} from './bridge.ts';
import type {Brief} from './native-board.ts';

type Route={game:string;ctl:(c:Command)=>Promise<Frame>;alive:()=>boolean;pause:(ms:number)=>Promise<void>;
  report:(text:string)=>void;ask:(m:Brief,f:Frame)=>Promise<string|undefined>};
function prompt(f:Frame){
  return f.lines?.find(l=>l.y>770&&l.y<860&&Math.abs(l.x-500)<85&&/返回吧台|查看|调查|交谈|开门/.test(l.t))?.t;
}
export async function stairs(route:Route){
  const {ctl,alive,report,pause,game}=route;
  const scan=async(preview=false)=>{
    for(let i=0;i<15&&alive();i++){
      const f=await ctl({op:'scan',preview});
      if(!alive())return;
      if(f.status==='ready'&&f.frame&&f.game===game){
        if(f.lines?.some(l=>/存档|新游戏|确认上局|退出游戏|选好了|更改|查看手牌|清除|覆盖|查看状态|第一杯|选吧|[左中右]杯|就是它了|手牌上限|确认弃牌/.test(l.t)||
          (l.x>800&&l.y>500&&l.y<630&&l.t.endsWith('状态'))))return;
        return f;
      }
      if(!['background','blank'].includes(f.status))throw Error(f.error||'房间画面不可用');
      await pause(430);
    }
    if(alive())throw Error('房间画面没有恢复');
  };
  const go=async(f:Frame,key:string,ms:number)=>{
    if(!alive())return;
    const v=await ctl({op:'navigate',key,ms,frame:f.frame});
    if(v.status!=='sent'||v.game!==game)throw Error(v.error||'房间输入未确认');
    return v;
  };
  const open=async(f:Frame)=>{
    if(!/返回吧台/.test(prompt(f)??''))return false;
    report('已到门前，复核返回吧台提示');
    const result=await go(f,'next',105);
    if(!result)return false;
    await pause(2350);
    return true;
  };
  let frame=await scan();if(!frame)return false;
  if(await open(frame))return true;
  // The stairway is directly behind the starting seat. Moving backwards
  // preserves the centre line before orienting toward the door.
  report('沿马桶背后的台阶后退靠近门');
  await go(frame,'down',1250);await pause(390);
  let speed=0,up='lookUp',down='lookDown',left='lookLeft',right='lookRight';
  const moveTime=(amount:number)=>speed?Math.max(46,Math.min(1550,Math.round(amount/speed))):150;
  let last='',flat=0;
  for(const vertical of [true,false]){
    let travel=0;
    const goal=vertical?39:177;
    for(let step=0;step<(vertical?8:17)&&alive();step++){
      frame=await scan();if(!frame)return false;
      if(await open(frame))return true;
      const key=vertical?up:left;
      const ms=flat?Math.min(1550,Math.round(moveTime(14)*Math.pow(2.3,flat))):moveTime(Math.min(vertical?11:16,goal-travel));
      const v=await go(frame,key,ms);
      if(!v)return false;
      const delta=v.shift??0;
      if(delta<0){
        if(vertical)[up,down]=[down,up];else [left,right]=[right,left];
      }
      if(Math.abs(delta)>=1){
        const sample=Math.abs(delta)/ms;
        speed=speed?0.4*speed+0.6*sample:sample;
        flat=0;
      }else flat++;
      travel+=delta;
      last=(vertical?'抬头':'左转')+' 画面移动估计'+Math.round(delta)+'° 合计'+Math.round(travel)+'°';
      report(last);
      if(travel>=goal-3 || flat>=3)break;
    }
    flat=0;
  }
  // Ask Vanilla to handle offsets, non-standard spawns or an obstructed path.
  const walk=[['up','朝前上楼'],['down','后退'],[left,'左转'],[right,'右转'],[up,'仰视'],[down,'俯视'],
    ['left','左移'],['right','右移'],[left,'大左转'],[right,'大右转']];
  let still=0;
  for(let n=0;n<10&&alive();n++){
    frame=await scan(true);if(!frame)return false;
    if(await open(frame))return true;
    const choices=walk.map(([id,labelZh],i)=>({code:String(i+1),labelZh,actionId:id+(i>=8?'Wide':''),cost:0}));
    const text='厕所。目标是蓝色竖把手的门，靠近出现返回吧台。忽略窗外、洗手台、画。'+
      (prompt(frame)||'无交互提示')+'。上步'+last+'。'+choices.map(x=>x.code+x.labelZh).join(' ');
    const key=await route.ask({text,input:'只回一个编号，调整镜头或位置。见门正对时朝前走。\n---\n'+text,choices},frame);
    if(!key||!alive())return false;
    const v=await go(frame,key.replace('Wide',''),key.startsWith('look')?moveTime(key.endsWith('Wide')?46:13):450);
    if(!v)return false;
    if(key.startsWith('look')){
      still=Math.abs(v.shift??0)<1?still+1:0;
      if(still>=3)throw Error('转镜后连续三次无位移，已停止寻路');
    }
    last=choices.find(x=>x.actionId===key)!.labelZh+(v.shift!=null?'画面位移约'+Math.round(v.shift)+'°':'');
    await pause(260);
  }
  if(alive())throw Error('尚未出现返回吧台，未点击其他物品');
  return false;
}
