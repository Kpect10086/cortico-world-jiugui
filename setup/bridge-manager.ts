import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {existsSync, readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {inspectInProcessBridge,installInProcessBridge,uninstallInProcessBridge} from '../vendor/dgr/src/installer.ts';
const packageDir=fileURLToPath(new URL('../vendor/dgr/',import.meta.url));
export const hashes=JSON.parse(readFileSync(join(packageDir,'files.json'),'utf8')) as Record<string,string>;
export function verify(dir:string){
  if(Object.keys(hashes).length!==6)throw Error('桥接清单不完整');
  for(const [f,h] of Object.entries(hashes)){
    if(!/^(version\.dll|dgr_bridge\/Dgr\.\w+\.(?:dll|deps\.json|runtimeconfig\.json))$/.test(f)||
      createHash('sha256').update(readFileSync(join(dir,f))).digest('hex')!==h.toLowerCase())throw Error('桥接校验失败 '+f);
  }
}
export async function inspect(configuredDir?:string){
  const result=await inspectInProcessBridge({packageDir,configuredDir});
  if(result.status==='installed' && result.binDir)verify(result.binDir);
  return result;
}
async function main(){
  const [, ,action,configuredDir]=process.argv;
  const opts={packageDir,configuredDir};
  const s=await inspect(configuredDir);
  if(action==='status'){console.log(JSON.stringify(s));return;}
  if(!s.binDir || s.gameRunning || s.hasForeignBackup||s.hasForeignVersionDll)throw Error('游戏运行中，或目录存在第三方文件');
  if(action==='install'){
    if(s.status!=='not_installed'||existsSync(join(s.binDir,'dgr_bridge')))throw Error('已有桥接文件，不覆盖');
    verify(join(packageDir,'bridge/Dgr.NativeBridge/package'));
    const r=await installInProcessBridge(opts);
    if(!r.ok||r.install.status!=='installed')throw Error(r.message);
    verify(s.binDir);
    console.log(r.message);
  } else if(action==='remove'){
    if(s.status!=='installed')throw Error('未找到本扩展管理的完整安装');
    const r=await uninstallInProcessBridge(opts);
    if(!r.ok)throw Error(r.message);
    console.log(r.message);
  } else throw Error('status / install / remove');
}
if(process.argv[1] && process.argv[1].replaceAll('\\','/').endsWith('/setup/bridge-manager.ts'))
  main().catch(e=>{console.error(e.message);process.exitCode=1;});
