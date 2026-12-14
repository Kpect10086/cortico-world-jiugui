using System;
using System.Collections.Generic;
using System.Drawing;
using System.Runtime.InteropServices;

internal static class Input {
    [DllImport("user32.dll",SetLastError=true)] static extern bool PostMessage(IntPtr hwnd,uint message,IntPtr key,IntPtr flags);
    [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code,uint mode);
    internal sealed class Recenter:Exception {}
    internal static bool QuietCenter(uint? before,uint? after,uint now,int dx,int dy,bool owned){
        return owned && before.HasValue && before==after && unchecked(now-before.Value)>=1500 &&
               Math.Abs(dx)<=1 && Math.Abs(dy)<=1;
    }
    static readonly Dictionary<string,int> Keys=new Dictionary<string,int>{
        {"lookLeft",74},{"lookRight",76},{"lookUp",73},{"lookDown",75},
        {"up",87},{"down",83},{"left",65},{"right",68},{"ok",13},{"space",32},{"next",69},{"prev",81},{"back",9},{"pause",27}
    };
    static void Send(Game g,uint msg,int code,int flags) {
        if(!g.SameWindow || !PostMessage(g.Hwnd,msg,new IntPtr(code),new IntPtr(flags))) throw new Exception("游戏窗口拒绝输入");
    }
    public static void NotifyGameReady(Game g){
        // A window-local notification only. No activation or global keyboard event.
        g.Check();
        Send(g,0x0007,0,0);
        g.Wait(140);
    }
    public static void Hover(Game game,int x,int y,int wait) {
        throw new InvalidOperationException("查看酒杯与手牌请使用游戏内详情");
    }
    // Non-table scenes only. Never move a pointer or activate a window.
    public static void Submit(Game game, string key,int ms,Line target,ref bool sent) {
        game.Check();
        int vk;
        if(ms<45 || ms>1600 || !Keys.TryGetValue(key,out vk)) throw new Exception("游戏窗口按键不可用");
        int flags=1|((int)MapVirtualKey((uint)vk,0)<<16);
        Send(game,0x100,vk,flags); sent=true;
        try { game.Wait(ms); } finally { Send(game,0x101,vk,flags|unchecked((int)0xC0000000)); }
    }
}
