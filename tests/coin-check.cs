using System;
public static class CoinCheck {
    static bool Trial(int target,int step,int lag,int shift,bool strobe){
        var tr=new CoinCycle.Trace();
        int time=0;
        for(int i=0;i<16;i++){
            int s=i%2==0?1:-1;
            int part=step+((i%4)-2)*shift;
            int visible=(int)(part*0.62);
            for(int k=0;k<part;k+=10){
                int face=k<visible?s*260:0;
                if(strobe && k>0)face=0;
                if(tr.Feed(face,time+k,target,lag)){
                    if(s!=target || k+lag>=visible || i<3)throw new Exception("early or wrong side");
                    return true;
                }
            }
            time+=part;
        }
        return false;
    }
    public static void Run(){
        using(var img=new System.Drawing.Bitmap(1000,1000)){
            var old=new System.Collections.Generic.List<Line>{
                new Line{t="对决",x=780},new Line{t="呕吐之吻Lv.1",x=400}};
            TableReader.HandOptions(img,old);
            var fresh=new System.Collections.Generic.List<Line>{new Line{t="就是它了",x=909}};
            TableReader.HandOptions(img,fresh);
            if(fresh.Exists(l=>l.t.Contains("刚看过") || l.t.Contains("Lv.")))throw new Exception("old tooltip leaked into offer");
        }
        int n=0;
        foreach(var side in new[]{-1,1})foreach(var speed in new[]{120,155,276,312,500,690,1300}){
            foreach(int delta in new[]{0,3,8}){
                if(!Trial(side,speed,7,delta,false))throw new Exception("no safe window");
                if(Trial(side,speed,100,delta,false)||Trial(side,speed,7,delta,true))
                    throw new Exception("unsafe stop");
                n+=3;
            }
        }
        var slow=new CoinCycle.Trace();
        for(int i=0;i<470;i++){
            int t=i*10,dt=t<2400?600:140;
            int at=t<2400?t:t-2400;
            int face=at%dt<dt*0.7?(at/dt%2==0?260:-260):0;
            slow.Feed(face,t,0,6);
        }
        if(slow.Median()!=140)throw new Exception("stale speed");
        if(!Input.QuietCenter(1000,1000,3000,0,0,true) ||
           Input.QuietCenter(1000,1001,3000,0,0,true) ||
           Input.QuietCenter(1000,1000,3000,2,0,true) ||
           Input.QuietCenter(1000,1000,3000,0,-2,true) ||
           Input.QuietCenter(1000,1000,2000,0,0,true) ||
           Input.QuietCenter(1000,1000,3000,0,0,false) ||
           Input.QuietCenter(null,null,3000,0,0,true))
            throw new Exception("cursor release guard");
        Console.WriteLine("coin trials passed "+(n+1));
    }
}
