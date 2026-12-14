using System;
using System.Linq;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Diagnostics;

// 每次出牌重新测量，不把牌面比例当作固定毫秒数。只在游戏已进入抛硬币流程后启用。
internal sealed class CoinCycle {
    public static int Face(Bitmap bmp) { return Score(bmp,0,0,bmp.Width,bmp.Height); }
    static int Score(Bitmap bmp,int left,int top,int width,int height) {
        int white=0,fire=0;
        for(int y=340;y<=560;y+=7)for(int x=438;x<=562;x+=4) {
            var p=bmp.GetPixel(width*x/1000-left,height*y/1000-top);
            if(p.R>210 && p.G>201 && p.B>194)white++;
            if(p.R>183 && p.G<133 && p.B<95 && p.R-p.G>82)fire++;
        }
        return white-fire;
    }
    public static int Side(int score){return score>=112?1:score<=-145?-1:0;}
    // Offline evaluator and window-only sampling. Live wheel timing belongs to the game bridge.
    public sealed class Sampler:IDisposable {
        readonly Game game;
        public Sampler(Game g){game=g;}
        public int Read(){game.Check();using(var frame=Capture.Read(game))return Face(frame);}
        public void Dispose(){}
    }
    public class Trace {
        readonly List<int> steps=new List<int>();
        readonly List<int>[] widths={new List<int>(),new List<int>()};
        long entry,seen,edge,lastSample;
        int last,stable;
        bool complete;
        static void Push(List<int> seq,int value){
            seq.Add(value); if(seq.Count>5)seq.RemoveAt(0);
        }
        static int Middle(List<int> seq){
            if(seq.Count==0)return 0;
            var a=seq.OrderBy(n=>n).ToArray();return a[a.Length/2];
        }
        public int Median(){
            if(steps.Count<3)return 0;
            int m=Middle(steps);
            return steps.Count(s=>Math.Abs(s-m)<=Math.Max(m*0.30,25))>=3?m:0;
        }
        public int Visible(int side){return Middle(widths[side==1?0:1]);}
        public bool Feed(int score,long time,int desired,int lag){
            int s=Side(score);
            int gap=(int)(time-lastSample);lastSample=time;
            if(gap<0 || gap>100)stable=0;
            if(s==0){
                stable=0;
                if(complete && last!=0){
                    int size=(int)(time-entry);
                    if(size>12 && size<=1600 && gap<=60)Push(widths[last==1?0:1],size);
                    complete=false;
                }
                return false;
            }
            if(s!=last) {
                int duration=(int)(time-edge);
                if(last==-s && duration>=42 && duration<=1900){
                    int m=Median();
                    if(m>0 && (duration>m*1.65 || duration<m*0.48)) {
                        steps.Clear(); widths[0].Clear(); widths[1].Clear();
                    }
                    Push(steps,duration);
                } else { steps.Clear(); widths[0].Clear(); widths[1].Clear(); }
                complete=last!=0 && gap>0 && gap<=55;
                entry=edge=time;stable=0;last=s;
            }
            if(time>seen)stable++;
            seen=time;
            int step=Median(),dwell=Visible(s),elapsed=(int)(time-entry);
            if(s!=desired || !complete || step==0 || stable<2 || dwell==0 || gap<1 || gap>50 || lag<0 || lag>40)return false;
            // 新鲜的目标面至少两帧，落键前预留采集及调度延迟。错过窗口则等下一圈。
            int margin=Math.Max(19,Math.Max(gap,lag)+12);
            int width=Math.Min(step,dwell);
            return elapsed>=Math.Max(6,width/8) && elapsed+margin<width && elapsed<step*0.6;
        }
    }
    public string Summary;
    static string Report(Trace tr){return "换面约"+tr.Median()+"ms 白窗"+tr.Visible(1)+"ms 红窗"+tr.Visible(-1)+"ms";}
    public static CoinCycle Observe(Game g) {
        var trace=new Trace();var sw=Stopwatch.StartNew();
        using(var sampler=new Sampler(g)){
            while(sw.ElapsedMilliseconds<6500){
                long begin=sw.ElapsedMilliseconds;
                int score=sampler.Read();
                long now=sw.ElapsedMilliseconds;
                trace.Feed(score,now,0,(int)(now-begin));
                if(trace.Median()>0 && trace.Visible(1)>0 && trace.Visible(-1)>0)
                    return new CoinCycle{Summary=Report(trace)};
                g.Wait(5);
            }
        }
        return null;
    }
    public string Stop(Game g,bool water,ref bool sent){
        // 等模型选择期间可能已经变速，按键只依据刚测完的周期。
        var trace=new Trace();var sw=Stopwatch.StartNew();
        using(var sampler=new Sampler(g)){
            while(sw.ElapsedMilliseconds<8500){
                long begin=sw.ElapsedMilliseconds;
                int score=sampler.Read();
                long now=sw.ElapsedMilliseconds;
                if(trace.Feed(score,now,water?1:-1,(int)(now-begin))){
                    g.Check();Input.Submit(g,"ok",60,null,ref sent);
                    return Report(trace);
                }
                g.Wait(5);
            }
        }
        throw new Exception("画面已切换或硬币窗口不可靠，未按键");
    }
}
