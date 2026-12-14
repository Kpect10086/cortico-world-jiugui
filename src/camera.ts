import {existsSync,readFileSync,writeFileSync,renameSync,unlinkSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {DGR_UE5_SHIPPING_EXE} from '../vendor/dgr/src/installer.ts';

// Only add keys to the saved exploration mapping. Leave all original bindings,
// including controller mappings and the user's move preset, untouched.
export function extraLookKeys(config:string){
  if(!config.includes('[/Script/UINavigation.UINavDefaultInputSettings]')||
     config.includes('UINavSavedInputSettings]')||config.includes('SavedEnhancedInputMappings=')||
     !config.match(/^DefaultInputVersion=0\s*$/m))return;
  const prefix='/Game/Bacchus/Gameplay/Input/';
  const context=prefix+'IMC_Search.IMC_Search';
  const action=prefix+'IA_Look.IA_Look';
  const pos=config.indexOf('("'+context+'", (InputMappings=(');
  if(pos<0)return;
  let depth=0,stop=pos;
  for(;stop<config.length;stop++){
    if(config[stop]==='(')depth++;
    if(config[stop]===')'&&--depth===0)break;
  }
  const original=config.slice(pos,stop+1);
  if(depth||!original.endsWith('))))')||!original.includes(action)||!original.includes('Key=E)')||
    /Key=[IJKL][,)]/.test(original))return;
  const keys=[['J','InputModifierNegate_1'],['L'],['I','InputModifierSwizzleAxis_1','InputModifierNegate_4'],['K','InputModifierSwizzleAxis_0']];
  const added=keys.map(([key,...axis])=>{
    const modifiers=[...axis,'BCS_InputModifier_LookSettings_1'].map(x=>'"'+context+':'+x+'"');
    if(!modifiers.every(m=>original.includes(m)))throw Error('当前转镜设置不可用');
    return '(Action="'+action+'",Key='+key+',Modifiers=('+modifiers.join(',')+'))';
  });
  const mappings=original.slice(0,-3)+','+added.join(',')+')))';
  const nl=config.includes('\r\n')?'\r\n':'\n';
  return config+['','[/Script/UINavigation.UINavSavedInputSettings]','SavedEnhancedInputMappings=('+mappings+')','SavedInputVersion=0','',''].join(nl);
}
export const inputFile=join(process.env.LOCALAPPDATA??'','PUKEY_GODDESS_SHOT_TRICK','Saved','Config','Windows','UINavigation.ini');
function replaceIfSame(file:string,old:string,next:string){
  if(readFileSync(file,'utf8')!==old)throw Error('键位已变化，保留现有设置');
  const tmp=file+'.jiugui-'+randomUUID();
  writeFileSync(tmp,next,{flag:'wx'});
  try{
    if(readFileSync(file,'utf8')!==old)throw Error('检测到新的键位设置');
    renameSync(tmp,file);
  }finally{if(existsSync(tmp))unlinkSync(tmp);}
}
// UE serializes the added section on shutdown. Only ignore blank lines at
// section boundaries and line endings, never a changed binding or comment.
const canonical=(s:string)=>s.replace(/\r\n/g,'\n').replace(/\n+(?=\[\/Script\/)/g,'\n').replace(/\n+$/,'');
export function restoreLookKeys(path=inputFile) {
  const backup=path+'.jiugui-original';
  if(!existsSync(backup))return true;
  const before=readFileSync(backup,'utf8'),after=extraLookKeys(before);
  if(!after||!existsSync(path))return false;
  const live=readFileSync(path,'utf8');
  if(canonical(live)===canonical(after))replaceIfSame(path,live,before);
  if(readFileSync(path,'utf8')!==before||readFileSync(backup,'utf8')!==before)return false;
  unlinkSync(backup);
  return true;
}
const tasklist=promisify(execFile);
async function gameRunning(){
  const {stdout}=await tasklist('tasklist.exe',['/FI','IMAGENAME eq '+DGR_UE5_SHIPPING_EXE,'/FO','CSV','/NH'],
    {windowsHide:true,timeout:3000});
  if(!stdout.trim())throw Error('未确认游戏是否已退出');
  return stdout.toLowerCase().includes(DGR_UE5_SHIPPING_EXE.toLowerCase());
}
// Only create a session-specific UE navigation override when none exists.
// A private marker distinguishes it from the player's own configuration.
const navFile=(path:string)=>join(dirname(path),'UINavSettings.ini');
const navBody='[/Script/UINavigation.UINavSettings]\r\nMoveMouseToButtonPosition=None\r\nbMoveMouseToButtonForKeyboard=False\r\n';
const navOwner=(path:string)=>navFile(path)+'.jiugui-created';
export function restoreCursorSnap(path=inputFile){
  const file=navFile(path),mark=navOwner(path);
  if(!existsSync(mark))return true;
  if(readFileSync(mark,'utf8')!==navBody)return false;
  if(existsSync(file)){
    if(readFileSync(file,'utf8')!==navBody)return false;
    unlinkSync(file);
  }
  unlinkSync(mark);return true;
}
export function disableCursorSnap(path=inputFile){
  const file=navFile(path),mark=navOwner(path);
  if(!existsSync(path)||!restoreCursorSnap(path)||existsSync(file))return false;
  writeFileSync(mark,navBody,{flag:'wx'});
  try{writeFileSync(file,navBody,{flag:'wx'});}
  catch(e){unlinkSync(mark);throw e;}
  generation++;return true;
}
let generation=0;
export function afterGameExit(warn:(msg:string)=>void,path=inputFile,running=gameRunning,delay=2000){
  if(!existsSync(path+'.jiugui-original')&&!existsSync(navOwner(path)))return;
  const current=++generation;
  let gone=0;
  const check=async()=>{
    if(current!==generation)return;
    try{gone=await running()?0:gone+1;}catch{gone=0;}
    if(current!==generation)return;
    if(gone<2){setTimeout(check,delay).unref();return;}
    try{if(!restoreCursorSnap(path))warn('导航配置有变化，已保留');}
    catch{warn('恢复导航设置未完成');}
    try{if(!restoreLookKeys(path))warn('键位有其他修改，已保留设置和备份');}
    catch{warn('恢复未完成，已保留原键位备份');}
  };
  void check();
}
// No custom mapping is replaced, including changes made during the session.
export function addLookKeys(path=inputFile){
  if(!existsSync(path))return;
  if(!restoreLookKeys(path))throw Error('键位有其他修改，已保留设置和备份');
  generation++;
  const before=readFileSync(path,'utf8');
  const after=extraLookKeys(before);
  if(!after)return;
  const backup=path+'.jiugui-original';
  if(existsSync(backup)&&readFileSync(backup,'utf8')!==before)throw Error('已有另一份键位备份，未覆盖');
  if(!existsSync(backup))writeFileSync(backup,before,{flag:'wx'});
  if(readFileSync(backup,'utf8')!==before)throw Error('键位备份校验失败');
  replaceIfSame(path,before,after);
  return ()=>restoreLookKeys(path);
}
