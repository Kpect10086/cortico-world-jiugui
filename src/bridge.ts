import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export type Line = { t: string; x: number; y: number; w: number; h: number; hot: boolean; option?: boolean };
export type Frame = {
  shift?:number;
  status: 'ready' | 'background' | 'closed' | 'stop' | 'blank' | 'rejected' | 'unknown' | 'sent';
  moved?:boolean; glare?:boolean; wheel?:boolean;
  hand?:string[];peek?:string[];report?:string;ruleActive?:boolean|null;
  drinks?: (string|null)[]; cups?: { value?: string; again?:string; conflict?:string; name?: string; effect?: string; hidden?: boolean; detail?:boolean }[];
  id?: string; numbers?: string[]; thumb?: string; blue?: string; game?: string; frame?: string; lines?: Line[]; error?: string;
};
export type Command = { op: 'protect' | 'intro' | 'scan' | 'navigate' | 'read' | 'status' | 'act' | 'prepare' | 'finish'; frame?: string; key?: string; ms?: number; index?: number; enhance?: boolean; preview?: boolean; peek?:boolean; overview?:boolean };
export interface Bridge {
  request(command: Command, signal?: AbortSignal): Promise<Frame>;
  close(endShow?:boolean): void;
}

const dir = fileURLToPath(new URL('../bridge/', import.meta.url));
export class GameBridge implements Bridge {
  constructor(private onStop?:()=>void){}
  private proc?: ChildProcessWithoutNullStreams;
  private seq = 0;
  private pending?: { id: string; done: (result: Frame) => void };
  private boot = false;

  private open() {
    const shell = join(process.env.SystemRoot ?? 'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
    const p = spawn(shell, ['-NoLogo','-NoProfile','-NonInteractive','-Command',readFileSync(join(dir,'launch.ps1'),'utf8')],
      { cwd: dir, windowsHide: true, stdio: 'pipe' });
    this.proc = p;
    let detail = '';
    p.stderr.setEncoding('utf8').on('data', s => { detail = (detail + s).slice(0, 480); });
    const lost = (e?: Error) => {
      if (this.proc !== p) return;
      this.proc = undefined;
      this.pending?.done({status:'unknown',error:e?.message || detail || '游戏助手断开'});
      p.stdin.end();
    };
    p.once('error',lost);
    p.stdin.on('error', lost);
    p.once('close', () => lost());
    createInterface({input:p.stdout, crlfDelay:Infinity}).on('line', raw => {
      if (p !== this.proc) return;
      try {
        const reply = JSON.parse(raw) as Frame;
        if(reply.status==='stop'&&!reply.id){this.onStop?.();return;}
        if (this.pending && reply.id === this.pending.id) {
          this.boot = true;
          this.pending.done(reply);
        }
      } catch { lost(new Error('游戏助手回执格式错误')); }
    });
    return p;
  }

  async request(command: Command, signal?: AbortSignal): Promise<Frame> {
    if (this.pending) return {status:'rejected',error:'游戏助手忙'};
    if (signal?.aborted) return {status:'rejected',error:'操作已撤销'};
    const p = this.proc ?? this.open();
    const id = String(++this.seq);
    return new Promise<Frame>(resolve => {
      const cancel = () => { if(p.stdin.writable) p.stdin.write('{"op":"cancel"}\n'); };
      const timer = setTimeout(() => {
        cancel();
        this.close();
      }, this.boot ? 20200 : 28000);
      this.pending = { id, done:(result) => {
        this.pending = undefined;
        clearTimeout(timer);
        signal?.removeEventListener('abort',cancel);
        resolve(result);
      }};
      signal?.addEventListener('abort',cancel,{once:true});
      p.stdin.write(JSON.stringify({ ...command,id }) + '\n');
    });
  }

  close(endShow=false) {
    const p = this.proc;
    this.proc = undefined;
    this.boot = false;
    this.pending?.done({ status:'unknown',error:'游戏助手已停止或超时' });
    if (p) {
      p.stdin.end(JSON.stringify({op:endShow?'endShow':'cancel'})+'\n');
      const timer = setTimeout(()=>{ if(p.exitCode===null) p.kill(); },4000);
      timer.unref();
      p.once('close',()=>clearTimeout(timer));
    }
  }
}
