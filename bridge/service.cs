using System;
using System.Text;
using System.Threading;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Web.Script.Serialization;

public static class JiuguiBridge {
    public sealed class Request {
        public string id,op,key,frame;
        public int ms,index;
        public bool enhance,preview,peek,overview;
    }
    static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
    static string token;
    static Game previous;
    static List<Line> lines;
    static byte[] baseline;
    static Stopwatch age;
    static volatile bool busy;
    static volatile bool interrupted;
    static bool prepared, launched;
    static bool justStarted;
    static EventWaitHandle playLease;
    static bool requestedIntro;
    static void Protect(Game g){
        if(playLease!=null) return;
        using(var ready=EventWaitHandle.OpenExisting(@"Local\Cortico.Jiugui.Ready."+g.Pid)){
            if(!ready.WaitOne(0))throw new Exception("游戏未确认光标保护");
        }
        bool created;
        var ev=new EventWaitHandle(false,EventResetMode.ManualReset,@"Local\Cortico.Jiugui.Playing."+g.Pid,out created);
        if(!created){ev.Dispose();throw new Exception("已有另一场游戏接手");}
        playLease=ev;
        if(!ev.Set())throw new Exception("未能开启光标保护");
    }
    static void Unprotect(){
        var current=Interlocked.Exchange(ref playLease,null);
        if(current!=null){current.Reset();current.Dispose();}
    }
    // A level animation or a suspected victory never suffices. Wait for a stable final page.
    static object Finish(Request req,Game g,ref bool sent){
        if(previous==null || watch==null || watch.Identity!=g.Identity ||
           previous.Identity!=g.Identity || previous.Hwnd!=g.Hwnd || token==null || token!=req.frame ||
           age.ElapsedMilliseconds>10000 || lines==null || lines.Count==0 || lines[0].t!="本局结束 等级结算")
            throw new Exception("没有有效的本局等级结算");
        token=null;
        var elapsed=Stopwatch.StartNew();
        string last=null;
        long since=0;
        while(elapsed.ElapsedMilliseconds<9500){
            g.Wait(450);
            List<Line> fresh;
            using(var image=Capture.Read(g))fresh=Capture.Text(image,false);
            if(!Labels.Settled(fresh)){
                if(fresh.Count!=1 || fresh[0].t!="本局结束 等级结算")throw new Exception("结算页变化，保留游戏");
                last=null;continue;
            }
            if(last!=fresh[1].t){last=fresh[1].t;since=elapsed.ElapsedMilliseconds;continue;}
            if(elapsed.ElapsedMilliseconds-since<2200)continue;
            return ExitConfirmedWindow(req,g,ref sent);
        }
        throw new Exception("等级结算未稳定，保留游戏");
    }
    static object ExitConfirmedWindow(Request req,Game g,ref bool sent){
            var same=Game.Find();
            if(same==null || same.Identity!=g.Identity || same.Hwnd!=g.Hwnd)throw new Exception("游戏窗口已更换");
            using(var proc=Process.GetProcessById(g.Pid)){
                if(proc.MainWindowHandle!=g.Hwnd)throw new Exception("主窗口不一致");
                g.Check();
                if(!proc.CloseMainWindow())throw new Exception("窗口拒绝正常退出");
                sent=true;
                bool exited=proc.WaitForExit(4500);
                return new {req.id,status=exited?"closed":"sent",game=g.Identity};
            }
    }
    static volatile Game watch;
    static void Watch() {
        while(true) {
            Game g=watch;
            if(g!=null && !interrupted && (!g.SameWindow || Game.Held(0x77))) {
                interrupted=true; Game.Cancel=true;
                if(g.SameWindow)Write(new {status="stop",error="F8 停止"});
            }
            Thread.Sleep(50);
        }
    }
    static readonly object Output=new object();
    static bool Rack(List<Line> ui){
        return !Danger(ui)&&ui.Any(l=>l.x>770&&l.t=="就是它了") &&
            ui.Any(l=>l.x>770&&l.t=="查看手牌") && ui.Any(l=>l.x<300&&l.t=="更改");
    }

    static void Write(object response) {
        lock(Output) { Console.WriteLine(Json.Serialize(response)); Console.Out.Flush(); }
    }
    static object Handle(Request req,ref bool sent) {
        Game g=Game.Find();
        if(interrupted) return new {req.id,status="stop",error="游戏窗口已更换或按下 F8"};
        if(watch!=null && g!=null && (watch.Hwnd!=g.Hwnd || watch.Identity!=g.Identity))
            return new {req.id,status="stop",error="原游戏窗口已变化"};
        string status=g==null?"closed":Game.Held(0x77)?"stop":!g.Drawable?"background":"ready";
        if(status=="background" && watch!=null && (req.op=="read"||req.op=="act")){
            token=null;
            return new {req.id,status=req.op=="read"?"background":"rejected",game=g.Identity,report="minimized",error="画面已切换，等原窗口恢复"};
        }
        if(status!="ready") token=null;
        if(req.op=="protect" && g!=null && watch!=null && status!="stop"){
            Protect(g);
            return new {req.id,status="ready",game=g.Identity};
        }
        if(req.op=="prepare" && !prepared && status!="stop"){
            prepared=true;
            launched=Game.Prepare(g);
            return new {req.id,status,game=g==null?null:g.Identity};
        }
        if(req.op=="status" && g!=null && watch==null) watch=g;
        if(req.op=="status" || status!="ready") return new {req.id,status,game=g==null?null:g.Identity};
        if(req.op=="intro"){
            if(!requestedIntro||playLease==null||watch==null)throw new Exception("没有首场过场");
            bool skipped=OpeningPrompt.TrySkip(g,ref sent);
            if(skipped)requestedIntro=false;
            return new {req.id,status=skipped?"sent":"blank",game=g.Identity};
        }
        if(req.op=="finish")return Finish(req,g,ref sent);
        if(req.op=="scan") {
            token=null;g.Check(); watch=g;
            using(var image=Capture.Read(g)) {
                var sample=Capture.Sample(image);
                if(sample.Max()-sample.Min()<8) return new {req.id,status="blank",game=g.Identity};
                lines=Scene(image);
                previous=g; baseline=sample;
                age=Stopwatch.StartNew();token=Guid.NewGuid().ToString("N");
                var numbers=Rack(lines)?TableReader.Numbers(image):null;
                return new {req.id,status,game=g.Identity,frame=token,lines,numbers,thumb=req.preview&&numbers==null?Capture.Preview(image):null};
            }
        }
        if(req.op!="navigate" || token==null || req.frame!=token || age.ElapsedMilliseconds>40000 ||
            previous.Hwnd!=g.Hwnd || previous.Identity!=g.Identity) throw new Exception("观察已过期");
        token=null; previous.Check();
        using(var check=Capture.Read(g)){
            var fresh=Scene(check);
            string key=req.key;
            if(Danger(fresh))throw new Exception("存档确认或危险界面，已停止");
            if(key=="continue"||key=="new") {
                string label=key=="continue"?"继续游戏":"新游戏";
                if(!fresh.Any(l=>l.t==label && l.option) || !lines.Any(l=>l.t==label && l.option)
                    || (key=="new" && fresh.Any(l=>l.t=="继续游戏")))throw new Exception("标题选项已变化");
                for(int i=0;i<6;i++){
                    var row=fresh.FirstOrDefault(l=>l.hot && l.option && l.x==500);
                    if(row!=null && row.t==label) {requestedIntro=key=="new";Input.Submit(g,"ok",88,null,ref sent);return new {req.id,status="sent",game=g.Identity};}
                    bool nav=false;
                    Input.Submit(g,row!=null && row.y>(key=="continue"?658:600)?"up":"down",80,null,ref nav);
                    g.Wait(320);
                    using(var next=Capture.Read(g))fresh=Scene(next);
                    if(Danger(fresh)||!fresh.Any(l=>l.t==label && l.option))break;
                }
                throw new Exception("标题没有选中正确的选项，未确认");
            }
            if(fresh.Any(l=>l.t.Contains("退出游戏")||l.t=="新游戏"||l.t=="继续游戏"||l.t.Contains("删除存档")))
                throw new Exception("标题只允许确认指定选项");
            // Only the free right-hand confirmation on a reverified rack.
            // Never infer a highlighted button from the other button being dark.
            if(key=="rackKeep"){
                if(!Rack(lines)||!Rack(fresh)||Capture.Diff(baseline,Capture.Sample(check))>15)
                    throw new Exception("选酒页面已变化");
                if(!Hot(check,909,748)||Hot(check,116,728)){
                    if(!Hot(check,116,728))throw new Exception("当前高亮无法确认");
                    bool nav=false;
                    Input.Submit(g,"right",90,null,ref nav);g.Wait(450);
                }
                using(var next=Capture.Read(g)){
                    if(!Rack(Scene(next))||!Hot(next,909,748)||Hot(next,116,728))
                        throw new Exception("右侧保留选项未高亮，未确认");
                    g.Check();Input.Submit(g,"ok",95,null,ref sent);
                    return new {req.id,status="sent",game=g.Identity};
                }
            }
            if(key=="prior"){
                if(!Labels.Settled(fresh)||!Labels.Settled(lines)||fresh[1].t!=lines[1].t)throw new Exception("上局结算已变化");
                if(fresh[1].t=="结局页新游戏"){
                    if(!Hot(check,910,fresh[1].y)){
                        bool nav=false;
                        Input.Submit(g,"right",80,null,ref nav);g.Wait(360);
                        using(var next=Capture.Read(g)){
                            var now=Scene(next);
                            if(!Labels.Settled(now)||now[1].t!=fresh[1].t||!Hot(next,910,now[1].y))throw new Exception("没有选中新游戏");
                        }
                    }
                }
                requestedIntro=fresh[1].t=="结局页新游戏";
                key="ok";
            }else{
                if(fresh.Any(l=>l.t.Contains("本局结束")||l.t.Contains("就是它了")||l.t.Contains("更改")||l.t.Contains("手牌上限")||l.t.Contains("查看手牌")||
                    l.t.Contains("查看状态")||l.t.Contains("第一杯")||(l.x>800&&l.y>500&&l.y<630&&l.t.EndsWith("状态"))||
                    l.t=="选吧"||l.t=="左杯"||l.t=="中杯"||l.t=="右杯"))
                    throw new Exception("已进入对局或结算");
                if(key=="next" && (Capture.Prompt(lines)==null||Capture.Prompt(lines)!=Capture.Prompt(fresh)))throw new Exception("交互提示已变化");
                if((key=="space"||key=="ok") && Capture.Diff(baseline,Capture.Sample(check))>15)throw new Exception("画面已变化");
            }
            if(key=="notice"){
                if(playLease==null||!fresh.Any(l=>l.t=="来自地狱酒吧的请求")||
                    !fresh.Any(l=>l.t.Contains("饮酒"))||fresh.Any(l=>l.option))
                    throw new Exception("启动提示已变化");
                if(!justStarted){Input.NotifyGameReady(g);justStarted=true;}
                key="ok";
            }
            if(key.StartsWith("look")){
                var before=Motion(check);
                Input.Submit(g,key,req.ms,null,ref sent);
                g.Wait(210);
                using(var after=Capture.Read(g)){
                    double shift=Offset(before,Motion(after),key=="lookUp" || key=="lookDown");
                    return new {req.id,status="sent",game=g.Identity,shift};
                }
            }
            Input.Submit(g,key,req.ms,null,ref sent);
        }
        return new {req.id,status="sent",game=g.Identity};
    }
    // Optical displacement of the central crop. Match the scene on a single
    // axis and ignore the HUD. Positive Y means the camera looked up.
    internal static double[] Motion(System.Drawing.Bitmap image){
        var a=new double[180*100];
        using(var small=new System.Drawing.Bitmap(180,100)){
            using(var gfx=System.Drawing.Graphics.FromImage(small)){
                gfx.InterpolationMode=System.Drawing.Drawing2D.InterpolationMode.HighQualityBilinear;
                gfx.DrawImage(image,0,0,180,100);
            }
            for(int y=0;y<100;y++)for(int x=0;x<180;x++){
                var c=small.GetPixel(x,y);a[y*180+x]=c.B*0.42+c.G*0.41+c.R*0.17;
            }
        }
        return a;
    }
    internal static double Offset(double[] a,double[] b,bool vertical){
        double min=double.MaxValue,orig=0;int pos=0;
        int stride=vertical?180:1;
        int range=vertical?27:37;
        for(int i=-range;i<=range;i++){
            double error=0;
            for(int y=vertical?30:18;y<(vertical?70:82);y+=2)for(int x=42;x<138;x+=2){
                int k=y*180+x,j=k+i*stride;
                double e=Math.Abs(a[k]-b[j]);
                double edges=Math.Abs(a[k+stride]-a[k-stride]-b[j+stride]+b[j-stride]);
                error+=Math.Min(45,e)+Math.Min(32,edges)*0.5;
            }
            if(i==0)orig=error;
            if(error<min){min=error;pos=i;}
        }
        if(orig<240 || min>orig*0.94 || Math.Abs(pos)>=range)return 0;
        return Math.Round(Math.Atan(pos/94.0)*180/Math.PI,1);
    }
    static bool Danger(List<Line> ui){
        return ui.Any(l=>l.y>220 && System.Text.RegularExpressions.Regex.IsMatch(l.t,"清空存|覆盖|覆写|无法撤销|删除|丢失.*进度|清除存档|重置存档|保存并退出|确定退出|付款|充值"));
    }
    static bool Hot(System.Drawing.Bitmap image,int x,int y){
        return Capture.Heat(image,image.Width*x/1000,image.Height*y/1000,image.Width/10,image.Height/40)>45;
    }
    public static List<Line> Scene(System.Drawing.Bitmap image){
        var ui=Capture.Text(image,false);
        if(Danger(ui)||!ui.Any(l=>(l.x<232 && l.y>430 && System.Text.RegularExpressions.Regex.IsMatch(l.t,"反馈|制作|[Dd]iscord|scord|直播|播相关")) || (l.x>380 && l.x<620 && l.y>560 && System.Text.RegularExpressions.Regex.IsMatch(l.t,"新游戏|继续游戏|退出游戏"))))return ui;
        var rows=new []{"新游戏","继续游戏","设置","退出游戏"};
        var menu=new List<Line>();
        for(int i=0;i<4;i++){
            int y=600+i*59;
            var t=Capture.Region(image,416,y-29,168,58,2).Replace("|","").Replace(" ","");
            if(t==rows[i]||ui.Any(l=>l.t==rows[i] && Math.Abs(l.x-500)<55 && Math.Abs(l.y-y)<30))
                menu.Add(new Line{t=rows[i],option=true,x=500,y=y,hot=Hot(image,500,y)});
        }
        if(menu.Count>=2 && (menu.Any(l=>l.t=="继续游戏") ||
            (menu.Any(l=>l.t=="新游戏")&&!ui.Any(l=>l.t.Contains("继续游戏"))&&
             Capture.Region(image,416,629,168,58,2).Trim().Length==0))) return menu;
        return ui;
    }
    static void Execute(Request req) {
        bool sent=false;
        object response;
        try { response=Handle(req,ref sent); }
        catch(Game.NotReady) {
            token=null;
            response=new {req.id,status=sent?"unknown":req.op=="read"?"background":"rejected",report="minimized",
                error=sent?"输入结果未知":"画面已切换，原窗口尺寸变化",game=watch==null?null:watch.Identity};
        }
        catch(Exception e) {
            token=null;
            response=new {req.id,status=sent?"unknown":e.Message=="F8 停止"?"stop":"rejected",error=e.Message};
        }
        lock(Output) { busy=false; Write(response); }
    }
    public static void Run() {
        Console.OutputEncoding=new UTF8Encoding(false);
        Console.InputEncoding=new UTF8Encoding(false);
        Game.SetProcessDpiAwarenessContext(new IntPtr(-4));
        var monitor=new Thread(Watch); monitor.IsBackground=true; monitor.Start();
        string line;
        while((line=Console.ReadLine())!=null) {
            var req=Json.Deserialize<Request>(line);
            if(req.op=="endShow"){
                if(launched && watch!=null && !interrupted && !Game.Held(0x77)){
                    Game.Cancel=true;
                    for(int i=0;busy && i<120;i++)Thread.Sleep(15);
                    if(!busy && watch.Drawable && !interrupted){
                        Game.Cancel=false;
                        try {
                            watch.Check();
                            using(var image=Capture.Read(watch)){
                                var ui=Scene(image);
                                if(!Danger(ui) && !ui.Any(k=>k.t.Contains("是否")||k.t.Contains("保存中"))){
                                    bool submitted=false;
                                    ExitConfirmedWindow(req,watch,ref submitted);
                                }
                            }
                        } catch(Exception){ /* On uncertainty keep the game open. */ }
                    }
                }
                break;
            }
            if(req.op=="cancel") { Game.Cancel=true; Unprotect();continue; }
            if(busy) { Write(new {req.id,status="rejected",error="动作正在执行"}); continue; }
            busy=true; Game.Cancel=false;
            var thread=new Thread(()=>Execute(req));
            thread.SetApartmentState(ApartmentState.MTA); thread.Start();
        }
        Game.Cancel=true;Unprotect();
        for(int i=0;busy && i<150;i++) Thread.Sleep(15);
    }
}
