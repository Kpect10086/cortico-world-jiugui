using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Collections.Generic;
using System.Linq;
using Windows.Media.Ocr;
using Windows.Graphics.Imaging;
using Windows.Storage.Streams;
using System.Runtime.InteropServices;
using System.Threading;

internal static class TableReader {
    // 只确认杯身是否可见。洗牌后问号保持未知。
    public static bool HasCup(Bitmap image,int column,int row=680) {
        int cx=image.Width*column/1000, cy=image.Height*row/1000;
        int w=image.Width/47, h=image.Height/19;
        int pink=0,bright=0,area=0;
        for(int y=cy-h;y<cy+h;y+=2)for(int x=cx-w;x<cx+w;x+=2){
            Color c=image.GetPixel(x,y);
            if(c.R>209 && c.B>128 && c.G>50 && c.R-c.G>39) pink++;
            if(c.R>222 && c.B>207 && c.G>176)bright++;
            area++;
        }
        return (pink+bright)*100>area*27 && bright*100>area*5;
    }
    public static void CupOptions(Bitmap img,List<Line> lines) {
        if(lines.Any(l=>l.option || l.t=="对决" || l.t.Contains("醉酒度要求")))return;
        var cups=new[]{348,500,652};
        if(!lines.Any(l=>l.t.Contains("选吧") || l.t.Contains("选一杯") || l.t.Contains("选择酒杯") ||
            l.t.Contains("选酒杯") || l.t.Contains("选定") || l.t.Contains("选择一杯") ||
            (l.t.Contains("查看状态") && cups.All(x=>HasCup(img,x)))))return;
        for(int i=0;i<3;i++)if(HasCup(img,cups[i]))lines.Add(new Line {t=new[]{"左杯","中杯","右杯"}[i],x=cups[i],y=681,w=48,h=95,option=true});
    }
    public static void PanelLabels(Bitmap img,List<Line> lines) {
        bool hot=Capture.Heat(img,img.Width*115/1000,img.Height*739/1000,img.Width/11,img.Height/15)>45;
        if(!lines.Any(l=>l.t.Contains("就是它了") || l.t.Contains("挑战加成") || l.t.Contains("查看手牌") ||
            (l.x>710 && (l.t.Contains("是它了") || l.t=="接受")) || l.t.Contains("更改") || l.t.StartsWith("TURN"))
            && !hot && Capture.Heat(img,img.Width*900/1000,img.Height*748/1000,img.Width/9,img.Height/16)<45)return;
        var right=Capture.Region(img,801,657,197,200);
        bool deal=right.Contains("就是它了") || lines.Any(l=>l.t.Contains("就是它了") && l.x>770);
        bool rule=right.Contains("接受") || lines.Any(l=>l.x>770 && l.t=="接受");
        if(!deal && !rule)return;
        lines.RemoveAll(l=>l.t.Contains("就是它了") || l.t=="接受");
        lines.Add(new Line{t=deal?"就是它了":"接受",x=909,y=hot?803:748,w=88,h=38,hot=!hot});
        if(lines.Any(l=>l.t=="查看手牌")||Capture.Region(img,808,413,180,120).Contains("看手牌")){
            lines.RemoveAll(l=>l.t=="查看手牌");
            lines.Add(new Line{t="查看手牌",x=906,y=482,w=90,h=38});
        }
        if(lines.Any(l=>l.t.Contains("更改") && l.x<300) || Capture.Region(img,63,689,140,136).Contains("更改")){
            lines.RemoveAll(l=>l.t.Contains("更改") && l.x<300);
            lines.Add(new Line{t="更改",x=116,y=hot?728:783,w=42,h=38,hot=hot});
        }
    }
    public static string[] Bottles(Game game) {
        var names=new string[3];
        for(int i=0;i<3;i++){
            Input.Hover(game,440+i*61,503,310);
            using(var shot=Capture.Read(game)) {
                var detail=Capture.Region(shot,645,535,186,100);
                if(detail!="水" && !System.Text.RegularExpressions.Regex.IsMatch(detail,@"^[\u4e00-\u9fff·]{2,16}"))continue;
                names[i]=detail.Length>38?detail.Substring(0,38):detail;
            }
        }
        Input.Hover(game,500,634,330);
        return names;
    }
    public static void RuleOptions(Bitmap img,List<Line> lines) {
        var accept=lines.FirstOrDefault(l=>l.t=="接受" && l.x>700);
        if(accept==null || !lines.Any(l=>l.t.Contains("更改"))) return;
        var n=Numbers(img);
        // 两层梵诡遮住比分时会读到残缺数字。未结算的规则页不显示已倒的数值。
        for(int k=3;k<=5;k+=2){
            int now,cap;
            if(int.TryParse(n[k],out now)&&int.TryParse(n[k+1],out cap)&&now>=cap)n[k]="?";
        }
        lines.RemoveAll(l=>l.t.All(char.IsDigit) || (l.x<350 && l.y<620 && !l.t.Contains("更改")) || l.y<145);
        foreach(var y in new[]{425,649}) {
            var parts=Capture.Region(img,250,y,480,183,1).Split('|');
            // A title may stay readable even if the effect below it is obscured.
            var known=new[]{"终杯宣告","恶魔谕令","诡计税","限制","脑雾","混沌诡计","三倍","末日决战","殊死一搏"};
            var title=known.FirstOrDefault(v=>parts.Contains(v));
            if(title==null){
                foreach(int zoom in new[]{1,2,3}){
                    var text=Capture.Region(img,380,y+25,240,74,zoom);
                    if(known.Contains(text)){title=text;break;}
                }
            }
            if(title==null && (!parts.Contains("更改规则") || parts.Length<3))continue;
            lines.RemoveAll(l=>l.x>210 && l.x<680 && l.y>=y-5 && l.y<=y+183);
            if(title!=null)lines.Add(new Line{t=title,x=500,y=y+61,h=26});
            var effect=String.Join(" ",parts.Where(t=>t!="更改规则" && t!=title &&
                (title==null || !t.StartsWith("终怀")&&!t.StartsWith("脆计税"))));
            if(effect.Length>0)lines.Add(new Line{t=effect,x=500,y=y+103,h=24});
        }
        accept.option=true;
        var hand=lines.FirstOrDefault(l=>l.t=="查看手牌");
        if(hand!=null)hand.option=true;
        lines.Add(new Line {t="梵诡 G仅随机换规则 不换酒 我"+n[5]+"/"+n[6]+" 梵"+n[3]+"/"+n[4]+" 余额"+n[7]+" 更改费"+n[8],x=500,y=200,h=25});
    }
    // 问号底部的点与上部断开。含此特征时绝不把问号识作酒度。
    private static bool Unknown(Bitmap mono) {
        int gap=0,first=-1;
        for(int y=0;y<mono.Height;y++) {
            int count=0;
            for(int x=0;x<mono.Width;x++)if(mono.GetPixel(x,y).R<128)count++;
            if(count>=4){
                if(first>=0 && gap>0 && y>mono.Height/2 && y-first>mono.Height/4)return true;
                if(first<0)first=y;
                gap=0;
            } else if(first>=0) gap++;
        }
        return false;
    }
    static bool[] EightMask(Bitmap im) {
        var spans=new List<Rectangle>();
        int begin=-1;
        for(int i=0;i<=im.Width;i++) {
            int pixels=0;
            if(i<im.Width)for(int j=0;j<im.Height;j++)if(im.GetPixel(i,j).R<128)pixels++;
            if(pixels!=0) {if(begin==-1)begin=i;}
            else if(begin!=-1) {
                if(i-begin>=3) spans.Add(new Rectangle(begin,0,i-begin,im.Height));
                begin=-1;
            }
        }
        return spans.Select(span=>{
            using(var glyph=im.Clone(span,PixelFormat.Format32bppRgb)) return EndsInEight(glyph);
        }).ToArray();
    }
    public static bool Marked;
    // 手牌扇面会随卡数增加而重叠。实机宽度（千分比）约为 100、225、340、450、535、600、636、660。
    public static int FanCount(int span) {
        if(span<60 || span>740)return 0;
        if(span<166)return 1;
        if(span<282)return 2;
        if(span<395)return 3;
        if(span<493)return 4;
        if(span<566)return 5;
        return span<621?6:span<648?7:8;
    }
    // 仅在无遮挡的搭配和手牌画面判断左侧梵诡条是否仍在。颜色不用于识别规则内容。
    public static bool RuleBar(Bitmap img) {
        int rows=0;
        for(int y=184;y<=324;y+=4) {
            int count=0;
            for(int x=96;x<=200;x+=2) {
                Color p=img.GetPixel(x*img.Width/1000,y*img.Height/1000);
                if(p.R>202 && p.G<53 && p.B>35 && p.B<140)count++;
            }
            if(count>26 && ++rows>=4)return true;
        }
        return false;
    }
    public static void HandOptions(Bitmap img,List<Line> lines) {
        var duel=lines.FirstOrDefault(l=>l.t=="对决" && l.x>680);
        var back=lines.FirstOrDefault(l=>l.t=="返回" && l.x>680);
        var discard=lines.FirstOrDefault(l=>l.t.Contains("弃牌") && l.x>720);
        if(discard!=null || lines.Any(l=>l.t.Contains("超出手牌") || l.t.Contains("手牌上限")&&l.x>440&&l.x<580)) {
            // 数张超限时，灰色的「弃牌 (1/2)」不能提交。只在白色按钮点亮时确认。
            int white=0;
            for(int x=859;x<914;x++)for(int y=770;y<=812;y++) {
                var p=img.GetPixel(img.Width*x/1000,img.Height*y/1000);
                if(p.R>231 && p.G>231 && p.B>231)white++;
            }
            lines.RemoveAll(l=>l.y<400 || l==discard);
            if(white>=12) {
                lines.Add(new Line{t="弃牌",x=885,y=789,w=36,h=34,option=true});
                lines.Add(new Line{t="已勾足 点弃牌完成",x=500,y=205,h=20});
            } else {
                var progress=Digits(img,new[]{new[]{879,841,8,36},new[]{895,839,10,36}},false,false);
                int count,total;string detailText="未达所需数量";
                if(int.TryParse(progress[0],out count) && int.TryParse(progress[1],out total) && total<=7 && total>count)
                    detailText="已勾"+count+"/"+total+" 还需选"+(total-count)+"张";
                lines.Add(new Line{t="弃牌必选 "+detailText+(Marked?" 请换一张继续勾选":" 可弃重复牌换币 选够才可提交"),x=500,y=410,h=22});
                if(!Marked)lines.Add(new Line{t="勾选这张",option=true,x=480,y=206,h=20});
                lines.Add(new Line{t="翻到下一张待弃",option=true,x=550,y=205,h=20});
                lines.Add(new Line{t="翻到上一张待弃",option=true,x=620,y=205,h=20});
            }
            return;
        }
        Marked=false;
        if(duel==null && Labels.PreviewBack(img,lines)){
            lines.Add(new Line{t="查牌区 返回结束查看",x=500,y=210,h=20});return;
        }
        bool detail=lines.Any(l=>l.t.Contains("醉酒度要求") || l.t.Contains("Lv.") || l.t.Contains("LV."));
        if(detail) {
            if(duel!=null && Labels.Hand(img)) {
                duel.option=true;
                if(Labels.Unavailable(img,String.Join("|",lines.Select(l=>l.t)))) {
                    if(!lines.Any(l=>l.t.Contains("无法使用")))lines.Add(new Line{t="无法使用",x=400,y=666,h=22});
                }
                else if(!Labels.Blocked(img))lines.Add(new Line{t="出这张牌",x=494,y=176,h=26,option=true});
                else lines.Add(new Line{t="醉酒度未满足",x=400,y=666,h=22});
                lines.Add(new Line{t="翻到下一张",x=570,y=176,h=26,option=true});
                lines.Add(new Line{t="翻到上一张",x=640,y=176,h=26,option=true});
                lines.RemoveAll(l=>l.y<570 && !l.option);
                return;
            }
            lines.RemoveAll(l=>l.x>610 && l.x<829 && l.y<580 && l.t.All(char.IsDigit));
            lines.Add(new Line{t=back!=null?"查牌区 A/D翻牌 返回结束查看":"手牌区 A/D翻牌 F确认使用",x=500,y=210,h=20});
            return;
        }
        // Do not append an earlier tooltip to a new deal. The current preview
        // already supplies the hand, including level changes after drinking.
        if(duel==null || lines.Any(l=>l.option)) return;

        // 金边覆盖区只用来定位悬停点。牌面效果由游戏给出的说明读取。
        int lo=1000,hi=0;
        for(int x=50;x<770;x+=3) {
            int count=0;
            for(int y=606;y<850;y+=3) {
                Color p=img.GetPixel(x*img.Width/1000,y*img.Height/1000);
                if(p.R>135 && p.G>60 && p.R>p.G+22 && p.G>p.B+32 && p.B<112) count++;
            }
            if(count>4) {lo=Math.Min(x,lo);hi=Math.Max(x,hi);}
        }
        if(hi-lo<60 || lo>510 || hi<310) return;
        int size=FanCount(hi-lo);
        if(size==0)return;
        for(int i=0;i<size;i++) {
            int x=lo+(hi-lo)*(2*i+1)/(size*2);
            lines.Add(new Line{t="看牌"+(i+1),x=x,y=745,w=60,h=40,option=true});
        }
        duel.option=true;
        lines.Add(new Line{t="对决直接选杯 看牌仅悬停",x=500,y=405,h=22});
    }
    static OcrEngine english;
    // 两个闭孔可用于区分细体 8 与 OCR 常误读的 6。区域边缘、微小缝隙不参与。
    static bool EndsInEight(Bitmap im) {
        int w=im.Width,h=im.Height,holes=0;
        bool[,] touched=new bool[w,h];
        for(int i=0;i<w;i++) for(int j=0;j<h;j++) {
            if(touched[i,j] || im.GetPixel(i,j).R<128)continue;
            var q=new Queue<Point>(); q.Enqueue(new Point(i,j)); int size=0;
            bool edge=false;
            while(q.Count>0) {
                var p=q.Dequeue();int x=p.X,y=p.Y;
                if(x<0 || x>=w || y<0 || y>=h) {edge=true;continue;}
                if(touched[x,y] || im.GetPixel(x,y).R<128) continue;
                touched[x,y]=true;size++;
                q.Enqueue(new Point(x-1,y));q.Enqueue(new Point(x+1,y));
                q.Enqueue(new Point(x,y-1));q.Enqueue(new Point(x,y+1));
            }
            if(!edge && size>=6)holes++;
        }
        return holes==2;
    }
    // 度数左侧的短横单独定位，分开识别符号和右边的数字。不会按瓶名写死度数。
    public static void Signed(Bitmap img,int[][] boxes,string[] values) {
        for(int i=0;i<Math.Min(3,boxes.Length);i++){
            int x=boxes[i][0],y=boxes[i][1],h=boxes[i][3];
            int left=x-h*33/100,right=x-h*5/100;
            int minus=0,top=0,bottom=0;
            for(int yy=-h/3;yy<=h/3;yy++){
                int n=0;
                for(int xx=left;xx<right;xx++){
                    var c=img.GetPixel(img.Width*xx/1000,img.Height*(y+yy)/1000);
                    if((c.R>205 && c.G>199 && c.B>114 && c.G-c.B<90) ||
                       (c.R>240 && c.G<10 && c.B>78 && c.B<110))n++;
                }
                if(Math.Abs(yy)*100<=h*16 && n*100>65*(right-left))minus++;
                if(yy<-h/5)top+=n;
                if(yy>h/5)bottom+=n;
            }
            if(minus<h/18 || Math.Max(top,bottom)>(right-left)*h/28)continue;
            var single=Digits(img,new[]{new[]{x+h*16/100,y,h*36/100,h+3}},false,true)[0];
            values[i]=single!="?" && single.Length==1 && single!="0"?"-"+single:"?";
        }
    }
    public static bool SameOffer(string[] a,string[] b) {
        if(a==null || b==null || a.Length!=9 || b.Length!=9)return false;
        int coins,cost;
        if(!int.TryParse(a[7],out coins)||!int.TryParse(a[8],out cost)||cost<0||cost>coins||
           a[7]!=b[7] || a[8]!=b[8])return false;
        // 付费仍要全表一致。免费允许局部问号，已读到的数值冲突就拒绝。
        if(cost!=0)return a.SequenceEqual(b);
        for(int i=0;i<7;i++)if(a[i]!=b[i] && a[i]!="?" && b[i]!="?")return false;
        return true;
    }
    // Only compare observations from one uninterrupted bottle preview. The last read owns all prices.
    public static string[] Reconcile(string[] a,string[] b,string[] c) {
        if(a==null || b==null || c==null || a.Length!=9 || b.Length!=9 || c.Length!=9)return c;
        var output=c.ToArray();
        for(int i=0;i<9;i++) {
            if(a[i]!="?" && b[i]!="?" && a[i]!=b[i] ||
               b[i]!="?" && c[i]!="?" && b[i]!=c[i] ||
               a[i]!="?" && c[i]!="?" && a[i]!=c[i])return c;
        }
        for(int i=0;i<7;i++)if(c[i]=="?" && a[i]==b[i])output[i]=a[i];
        return output;
    }
    public static string[] Numbers(Bitmap img) {
        // 把短数字排在已知数字之间，避免识字引擎忽略孤立的一位数。
        var boxes = new int[][]{
            new[]{439,284,39,78},new[]{502,284,39,78},new[]{562,284,39,78},
            new[]{707,454,49,68},new[]{707,522,49,44},new[]{765,454,49,68},new[]{765,522,49,44},
            new[]{102,413,130,60},new[]{131,843,55,49},
        };
        bool hot=Capture.Heat(img,img.Width*115/1000,img.Height*739/1000,img.Width/11,img.Height/15)>45;
        if(hot)boxes[8][1]=787;
        var values=Digits(img,boxes,hot,false);
        // 币图标可能进入宽框。窄框与局部文字完全一致才补余额，读数冲突禁止付费。
        if(values[7]=="?" || values[4]=="?" || values[6]=="?"){
            var retry=Digits(img,new[]{new[]{102,413,96,60},boxes[4],boxes[6],new[]{102,413,80,62}},false,false);
            if(values[7]=="?" && retry[0]!="?" && retry[0]==retry[3] && Capture.Region(img,49,360,98,119)==retry[0])values[7]=retry[0];
            for(int k=4;k<=6;k+=2){
                int cap,now;
                var value=retry[k/2-1];
                if(values[k]=="?" && int.TryParse(values[k-1],out now) && int.TryParse(value,out cap) && cap>now && cap<=999)values[k]=value;
            }
        }
        Signed(img,boxes,values);
        var total=System.Text.RegularExpressions.Regex.Match(Capture.Region(img,268,710,136,85),@"基础点数[：:](\d{1,3})");
        if(total.Success) {
            int expected=int.Parse(total.Groups[1].Value);
            bool signed=values.Take(3).Any(v=>v.StartsWith("-"));
            if(values.Take(3).Contains("?") || values.Take(3).Sum(v=>int.Parse(v))!=expected){
                string[] agreed=null;int matches=0;
                foreach(int width in new[]{28,31,34,41,44}){
                    var narrow=new[]{new[]{441,284,width,78},new[]{502,284,width,78},new[]{562,284,width,78}};
                    var read=Digits(img,narrow,false,false);
                    Signed(img,narrow,read);
                    if(read.Contains("?") || read.Sum(v=>int.Parse(v))!=expected)continue;
                    if(Enumerable.Range(0,3).Any(i=>values[i].StartsWith("-") && values[i]!=read[i]))continue;
                    if(agreed!=null && !agreed.SequenceEqual(read)){matches=0;break;}
                    agreed=read;if(++matches>=2)break;
                }
                if(matches>=2)Array.Copy(agreed,values,3);
                else if(signed)for(int i=0;i<3;i++)if(!values[i].StartsWith("-"))values[i]="?";
            }
        }
        if(total.Success && !values.Take(3).Any(v=>v.StartsWith("-"))) {
            int basis=int.Parse(total.Groups[1].Value);
            if(values.Take(3).Any(v=>v=="?") || values.Take(3).Sum(v=>int.Parse(v))!=basis) {
                // 改变裁剪区域交叉核对。只用画面读数，不按固定酒名补值。
                var check=Digits(img,new[]{new[]{439,284,31,94},new[]{502,284,31,94},new[]{562,284,31,94}},false,true);
                // Triple-strength bottles have two wide digits. Keep only a unique
                // triple that was actually read and matches the printed base score.
                if(basis>=10 && (check.Any(v=>v=="?") || check.Sum(v=>int.Parse(v))!=basis)){
                    var candidates=new List<string[]> {values.Take(3).ToArray(),check};
                    foreach(int width in new[]{46,52,54}){
                        var wide=new[]{new[]{439,284,width,79},new[]{502,284,width,79},new[]{560,284,width,79}};
                        var d=Digits(img,wide,false,false);
                        Signed(img,wide,d);
                        candidates.Add(d);
                    }
                    var seen=Enumerable.Range(0,3).Select(i=>candidates.Select(row=>row[i])
                       .Where(v=>v!="?" && v.Length<=2 && !v.StartsWith("-"))
                       .GroupBy(v=>v).Where(g=>g.Count()>=2).Select(g=>g.Key)).ToArray();
                    var triples=(from a in seen[0] from b in seen[1] from c in seen[2]
                       where int.Parse(a)+int.Parse(b)+int.Parse(c)==basis select new[]{a,b,c}).Take(2).ToList();
                    if(triples.Count==1)check=triples[0];
                }
                if(check.Any(v=>v=="?") || check.Sum(v=>int.Parse(v))!=basis) {
                    // 第十轮的吊链会被读作首位 1。避开左边缘，仍以三项都可见且符合总分为条件。
                    var shifted=Digits(img,new[]{new[]{443,284,37,74},new[]{502,284,36,74},new[]{562,284,36,74}},false,false);
                    if(shifted.All(v=>v!="?") && shifted.Sum(v=>int.Parse(v))==basis)check=shifted;
                }
                if(check.All(v=>v!="?") && check.Sum(v=>int.Parse(v))==basis)Array.Copy(check,values,3);
                else if(values.Take(3).All(v=>v!="?")) {
                    for(int i=0;i<3;i++)if(values[i]!=check[i])values[i]="?";
                    if(values.Take(3).All(v=>v!="?"))for(int i=0;i<3;i++)values[i]="?";
                }
                else for(int i=0;i<3;i++)
                    if(values[i]!="?" && int.Parse(values[i])>=basis && check[i]!=values[i])values[i]="?";
            }
        }
        return values;
    }
    public static string[] Digits(Bitmap img,int[][] boxes,bool hot,bool cups){
        int h=92;
        var adjusted=new bool[boxes.Length][];
        using(var strip=new Bitmap(400,h*boxes.Length,PixelFormat.Format32bppRgb)) {
            using(var gfx=Graphics.FromImage(strip))
            using(var face=new Font("Arial",32,FontStyle.Bold)) {
                gfx.Clear(Color.White);
                for(int n=0; n<boxes.Length;n++){
                    var b=boxes[n]; int w=img.Width*b[2]/1000,hh=img.Height*b[3]/1000;
                    int left=b[0]*img.Width/1000-w/2, top=b[1]*img.Height/1000-hh/2;
                    using(var raster=new Bitmap(w,hh)) {
                        for(int y=0;y<hh;y++) for(int x=0;x<w;x++) {
                            Color c=img.GetPixel(left+x,top+y);
                            bool on=cups? ((c.R>202 && c.G>199 && c.B>114 && c.G-c.B<90) ||
                              (b[1]>=275 && b[3]>=95 && c.R>240 && c.G<10 && c.B>78 && c.B<110)) : n==8? (hot? c.R<140 && c.B<133 && c.G>12 : c.R>184 && c.G<45 && c.B<158) : c.R>184 && c.G>(n<3?192:170) && c.B>(n<3?98:155);
                            raster.SetPixel(x,y,on?Color.Black:Color.White);
                        }
                        if(cups && Unknown(raster)) continue;
                        adjusted[n]=EightMask(raster);
                        int x0=w,x1=-1,y0=hh,y1=-1;
                        for(int yy=0;yy<hh;yy++)for(int xx=0;xx<w;xx++)if(raster.GetPixel(xx,yy).R<80){
                            x0=Math.Min(xx,x0);x1=Math.Max(xx,x1);y0=Math.Min(yy,y0);y1=Math.Max(yy,y1);
                        }
                        if(y1<=y0 || x1<=x0)continue;
                        var box=new Rectangle(x0,y0,x1-x0+1,y1-y0+1);
                        int span=(int)Math.Round((double)box.Width/box.Height*36);
                        gfx.DrawString("123",face,Brushes.Black,new Point(10,n*h+18));
                        gfx.DrawImage(raster,new Rectangle(116,n*h+29,span,38),box,GraphicsUnit.Pixel);
                        gfx.DrawString("456",face,Brushes.Black,new Point(112+span,n*h+18));
                    }
                }
            }
            int width=strip.Width,height=strip.Height;
            var raw=new byte[width*height*4];
            var data=strip.LockBits(new Rectangle(0,0,width,height),ImageLockMode.ReadOnly,PixelFormat.Format32bppRgb);
            try {Marshal.Copy(data.Scan0,raw,0,raw.Length);} finally {strip.UnlockBits(data);}
            using(var writer=new DataWriter()) {
                writer.WriteBytes(raw);
                using(var soft=SoftwareBitmap.CreateCopyFromBuffer(writer.DetachBuffer(),BitmapPixelFormat.Bgra8,width,height,BitmapAlphaMode.Ignore)){
                    if(english==null) {
                        var lang=OcrEngine.AvailableRecognizerLanguages.FirstOrDefault(l=>l.LanguageTag.StartsWith("en"));
                        english=lang==null?OcrEngine.TryCreateFromUserProfileLanguages():OcrEngine.TryCreateFromLanguage(lang);
                    }
                    var op=english.RecognizeAsync(soft);
                    var watch=System.Diagnostics.Stopwatch.StartNew();
                    while(op.Status==Windows.Foundation.AsyncStatus.Started && watch.ElapsedMilliseconds<1800) Thread.Sleep(5);
                    var values=Enumerable.Repeat("?",boxes.Length).ToArray();
                    foreach(var row in op.GetResults().Lines) {
                        int n=(int)(row.Words[0].BoundingRect.Y/h);
                        var text=row.Text.Replace(" ","");
                        var match=System.Text.RegularExpressions.Regex.Match(text,@"^123([0-9]{1,5})456$");
                        if(n>=0 && n<values.Length && match.Success) {
                            string number=match.Groups[1].Value;
                            if(adjusted[n]!=null && adjusted[n].Length==number.Length) {
                                var chars=number.ToCharArray();
                                for(int k=0;k<chars.Length;k++)if(adjusted[n][k] && (chars[k]=='6'||chars[k]=='0'||chars[k]=='9'))chars[k]='8';
                                number=new string(chars);
                            }
                            values[n]=number;
                        }
                    }
                    return values;
                }
            }
        }
    }
}
