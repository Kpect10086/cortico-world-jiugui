import type { WebUiClientBundle } from 'cortico/web/shared/client-panel.ts';

type Snapshot = { match?:number;matches?:number|'continuous'; active:boolean; allow:boolean; newGame:boolean; namedNewGame:boolean; closeAfterMatch:boolean; mode:string; paused:boolean; status:string; steps:number; images:number; text:string; last:string; chars:number; notes:string[] };
export default {
  panels:{play:{mount(ctx){
    const {root,signal}=ctx;
    const wrap=document.createElement('section');
    wrap.style.cssText='display:grid;gap:12px;padding:14px;border-radius:12px;border:1px solid #aa66784f';
    const state=document.createElement('strong');
    const tip=document.createElement('div');
    const text=document.createElement('div');
    text.style.cssText='line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere';
    const row=document.createElement('div');
    row.style.cssText='display:flex;flex-wrap:wrap;gap:10px';
    const history=document.createElement('div');
    history.style.cssText='opacity:.85;font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.7';
    const err=document.createElement('div');
    err.setAttribute('role','alert');
    const buttons=new Map<string,HTMLButtonElement>();
    let revision=0;
    async function invoke(method:string) {
      const id=++revision;
      try {
        const v=await ctx.invoke<Snapshot>(method);
        if(signal.aborted || revision!==id)return;
        state.textContent=(v.matches==='continuous'?'连玩第'+v.match+'局 · ':v.matches===2?'第'+v.match+'/2局 · ':'')+v.status+' · '+v.steps+' 步 · '+v.images+' 张场景图'+(v.chars?' · 最近请求正文 '+v.chars+' 字符':'');
        text.textContent=v.text||'等待本局文字';
        tip.textContent=!v.active?'请先启用此 World。':v.paused?'请先恢复运行。':!v.allow?'请在配置里开启「允许操作游戏」。':
          v.mode?'可自由切窗。按 F8 或停止按钮交还。':'接手一局可启动游戏。可自由切窗，找路和结算时请保留游戏画面。'+(v.newGame?'面板可新开。':'面板仅续玩。')+(v.namedNewGame?'点名开播无续玩时可新开。':'');
        if(v.closeAfterMatch)tip.textContent+=' 指定局数完成后退出。持续游玩保留原窗口，直到交还或本场到期。';
        history.textContent=[...v.notes].reverse().join('\n');
        for(const [key,b] of buttons) b.disabled=key==='stop'?!v.mode:!v.active||!v.allow||v.paused||!!v.mode;
        if(method!=='status')err.textContent='';
      }catch(e){if(!signal.aborted)err.textContent=String(e);}
    }
    for(const [id,title] of [['play','接手一局'],['playTwo','连玩两局'],['continuous','持续游玩'],['explore','只探索酒吧'],['step','只走一步'],['manual','手动工具模式'],['stop','停止并交还']]){
      const b=document.createElement('button');
      b.type='button'; b.textContent=title;
      b.addEventListener('click',()=>void invoke(id),{signal});
      b.disabled=true; b.style.cssText='padding:7px 13px;border-radius:8px;border:1px solid #a67586;cursor:pointer';
      if(id==='play')b.style.cssText+=';color:white;background:#993852';
      row.append(b);buttons.set(id,b);
    }
    wrap.append(state,tip,row,err,text,history);root.replaceChildren(wrap);
    void invoke('status');ctx.interval(()=>void invoke('status'),1600);
  }}}
} satisfies WebUiClientBundle;
