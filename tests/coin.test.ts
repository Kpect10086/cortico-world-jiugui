import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('硬币按当次转速与可见窗口择时，拒绝过期采样及单帧闪烁', {skip:process.platform!=='win32'}, () => {
  const folder=new URL('../bridge/',import.meta.url);
  // 只编译本机助手并运行纯数据测试。没有对游戏或桌面的访问。
  const source=readFileSync(new URL('launch.ps1',folder),'utf8')
    .replace('[JiuguiBridge]::Run()','[CoinCheck]::Run()')
    .replace("'service.cs' |","'service.cs','..\\tests\\coin-check.cs' |");
  assert.ok(source.includes('[CoinCheck]::Run()')&&!source.includes('[JiuguiBridge]::Run()'));
  const result=spawnSync('powershell.exe',['-NoProfile','-NoLogo','-NonInteractive','-Command',source],
    {cwd:fileURLToPath(folder),windowsHide:true,encoding:'utf8',timeout:30000});
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/coin trials passed 127/);
});
