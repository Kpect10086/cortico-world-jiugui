using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

internal class Game {
    const string Name="PUKEY_GODDESS_SHOT_TRICK";
    const string Shipping=Name+"-Win64-Shipping";
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left,Top,Right,Bottom; }
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h,out Rect r);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h,ref Point p);
    [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h,out int pid);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
    public IntPtr Hwnd;
    public int Left,Top,Width,Height,Pid;
    public string Identity;
    public static volatile bool Cancel;
    public static bool Held(int key) { return GetAsyncKeyState(key)<0; }
    public bool SameWindow {
        get { int id;return Hwnd!=IntPtr.Zero && IsWindow(Hwnd) &&
            GetWindowThreadProcessId(Hwnd,out id)!=0 && id==Pid; }
    }
    public bool Drawable {get{return SameWindow && IsWindowVisible(Hwnd) && !IsIconic(Hwnd) &&
        Width>=320&&Height>=180;}}
    internal sealed class NotReady:Exception {}
    delegate bool EnumProc(IntPtr hwnd,IntPtr param);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb,IntPtr param);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd,System.Text.StringBuilder s,int size);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access,bool inherit,int pid);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h,int flags,System.Text.StringBuilder path,ref int len);
    [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr h,out long start,out long exit,out long kernel,out long user);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    public static Game Find() {
        SetThreadDpiAwarenessContext(new IntPtr(-4));
        Game found=null;
        EnumWindows(delegate(IntPtr hwnd, IntPtr ignored) {
            if(!IsWindowVisible(hwnd)) return true;
            var cls=new System.Text.StringBuilder(128);
            GetClassName(hwnd,cls,128);
            if(cls.ToString()!="UnrealWindow") return true;
            int pid; GetWindowThreadProcessId(hwnd,out pid);
            IntPtr handle=OpenProcess(0x1000,false,pid);
            if(handle==IntPtr.Zero) return true;
            try {
                int len=1024;
                var path=new System.Text.StringBuilder(len);
                long start,exit,kernel,user;
                if(!QueryFullProcessImageName(handle,0,path,ref len) || !GetProcessTimes(handle,out start,out exit,out kernel,out user)) return true;
                if(!path.ToString().EndsWith(@"\"+Name+@"\Binaries\Win64\"+Shipping+".exe",StringComparison.OrdinalIgnoreCase)) return true;
                var dir=Path.GetFullPath(Path.Combine(Path.GetDirectoryName(path.ToString()),@"..\..\.."));
                if(!File.Exists(Path.Combine(dir,Name+".exe")) ||
                   !File.Exists(Path.Combine(dir,Name,@"Config\SteamInput\game_actions_4150720.vdf"))) return true;
                Rect r; var pt=new Point();
                if(!GetClientRect(hwnd,out r) || !ClientToScreen(hwnd,ref pt)) return true;
                found=new Game { Hwnd=hwnd, Pid=pid, Identity=pid+"-"+start, Left=pt.X,Top=pt.Y,Width=r.Right,Height=r.Bottom };
                return false;
            } finally { CloseHandle(handle); }
        },IntPtr.Zero);
        return found;
    }
    public static bool Prepare(Game game) {
        if(Held(0x77) || Cancel) throw new Exception("停止操作");
        if(game==null){
            foreach(var process in Process.GetProcessesByName(Shipping))using(process){return false;}
            foreach(var process in Process.GetProcessesByName(Name))using(process){return false;}
            Process.Start(new ProcessStartInfo("steam://rungameid/4150720"){UseShellExecute=true});
            return true;
        }
        return false;
    }
    public void Check() {
        if(Cancel) throw new OperationCanceledException("已撤回操作");
        if(!SameWindow) throw new Exception("原游戏窗口已关闭或更换");
        if(!Drawable) throw new NotReady();
        if(Held(0x77)) throw new OperationCanceledException("F8 停止");
        int pid; Rect r;
        GetWindowThreadProcessId(Hwnd,out pid);
        if(pid!=Pid || !GetClientRect(Hwnd,out r))throw new Exception("游戏窗口已变化");
        if(r.Right!=Width || r.Bottom!=Height)throw new NotReady();
    }
    public void Wait(int ms) {
        var watch=Stopwatch.StartNew();
        do {
            Check();
            int remain=ms-(int)watch.ElapsedMilliseconds;
            if(remain<=0) break;
            Thread.Sleep(Math.Min(remain,15));
        } while(true);
    }
}
