using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Text.RegularExpressions;

public class CupInfo {
    public string value,name,effect,again;
    public bool hidden,detail;
}

internal static class Labels {
    static readonly int[] Far={386,500,614}, Near={348,500,652}, Target={397,500,603};
    static string[] known={"查验","双杯双饮","冷静","恶魔的祝福","错乱之钟","碎杯破局","兴奋剂","天堂地狱","呕吐之吻","重置一饮","恶魔之肝"};
    public static bool Hand(Bitmap img) {return Far.All(x=>TableReader.HasCup(img,x,455));}
    public static bool Settled(List<Line> ui) {
        if(ui==null || ui.Count!=2 || ui[0].t!="本局结束 等级结算")return false;
        var action=ui[1];
        return action.option && ((action.t=="确认上局等级" && action.x==500 && action.y==685) ||
            (action.t=="结局页新游戏" && action.x==910 && (action.y==798 || action.y==750)));
    }
    public static bool Blocked(Bitmap img) {
        int red=0;
        for(int x=430;x<570;x+=2)for(int y=940;y<977;y+=2){
            var p=img.GetPixel(img.Width*x/1000,img.Height*y/1000);
            if(p.R>120 && p.R>p.G+55 && p.G<100)red++;
        }
        return red>28;
    }
    // A full score is only dialogue evidence. Never close the game from this screen.
    public static string FullScore(Bitmap img) {
        int red=0,green=0;
        for(int y=340;y<570;y+=6){
            for(int x=704;x<713;x++){
                var c=img.GetPixel(img.Width*x/1000,img.Height*y/1000);
                if(c.R>160 && c.G<65)red++;
            }
            for(int x=880;x<886;x++){
                var c=img.GetPixel(img.Width*x/1000,img.Height*y/1000);
                if(c.G>160 && c.R<70)green++;
            }
        }
        if(red<150 || green<65)return null;
        var d=TableReader.Digits(img,new[]{new[]{760,408,75,86},new[]{761,495,65,65},new[]{833,407,75,86},new[]{834,495,60,65}},false,true);
        int now,cap,opp;
        if(!int.TryParse(d[0],out opp)||opp<10||d[0]!=d[1]||!int.TryParse(d[2],out now)||!int.TryParse(d[3],out cap)||now>=cap)return null;
        return "梵已满度对白 我"+d[2]+"/"+d[3]+" 梵"+d[0]+"/"+d[1];
    }
    public static void Fix(Bitmap img,List<Line> lines) {
        if(lines.Any(l=>l.y>200 && Regex.IsMatch(l.t,"覆盖|覆写|无法撤销|删除存档|丢失.*进度|清除存档|重置存档")))return;
        if(lines.Any(l=>l.t.Contains("剩余生命")||l.t.Contains("初始手牌数")||l.t.Contains("等级")&&l.t.Contains("/20")||l.t.Contains("手牌上限")&&l.x<440)
            || img.GetPixel(img.Width/2,img.Height*154/1000).GetBrightness()<0.18 && Capture.Region(img,381,232,226,152,1).Contains("/20")){
            var statsText=Capture.Region(img,305,395,246,232,1);
            if(statsText.Contains("初始手牌") || statsText.Contains("剩余生命") || Capture.Region(img,381,232,226,152,1).Contains("等级/20")) {
                lines.Clear();
                lines.Add(new Line{t="本局结束 等级结算",x=500,y=300,h=24});
                if(Capture.Heat(img,img.Width/2,img.Height*685/1000,img.Width/10,img.Height/40)>60 &&
                   Capture.Region(img,386,655,218,65,2)=="OK")
                    lines.Add(new Line{t="确认上局等级",x=500,y=685,w=165,h=45,option=true});
                    // 生命耗尽后，只有标题和新游戏。升级动画、普通 OK 结算都不能产生此选项。
                    else if(Capture.Heat(img,img.Width*910/1000,img.Height*750/1000,img.Width/10,img.Height/40)>45 &&
                            Capture.Heat(img,img.Width*116/1000,img.Height*814/1000,img.Width/10,img.Height/40)<15 &&
                            Capture.Region(img,5,738,188,138,1)=="标题画面" &&
                            Capture.Region(img,815,688,167,117,1)=="新游戏" &&
                            Capture.Region(img,789,681,194,160,2)=="新游戏")
                        lines.Add(new Line{t="结局页新游戏",x=910,y=750,w=85,h=38,option=true});
                    else if(Capture.Region(img,30,711,135,89,1)=="标题画面" &&
                            Capture.Region(img,818,748,151,99,1)=="新游戏" &&
                            Capture.Region(img,789,681,194,160,2)=="新游戏")
                        lines.Add(new Line{t="结局页新游戏",x=910,y=798,w=85,h=38,option=true});
                return;
            }
        }
        if(!lines.Any(l=>l.option || Regex.IsMatch(l.t,"跳过|更改|选吧|返回|对决|标题|开始|重新|重试|确认|接受|继续|存档|购买|取消|退出|是否|设置|手牌|查看|领取|选择|女神碎片|奖励|同意"))) {
            var score=FullScore(img);
            if(score!=null){
                lines.Add(new Line{t=score,x=500,y=125,h=25});
                return;
            }
        }
        bool three=Target.All(x=>TableReader.HasCup(img,x,800));
        if(three && !lines.Any(l=>l.t=="返回" && l.x>740 && l.y>680) &&
           (Capture.Region(img,762,866,150,99,2)=="返回" || Capture.Region(img,758,874,160,87,1)=="返回"))
            lines.Add(new Line{t="返回",x=837,y=916,h=27,w=32});
        if(three && lines.Any(l=>l.t=="返回" && l.x>740 && l.y>680) && !lines.Any(l=>l.t.Contains("跳过") || l.t.Contains("手牌上限") || l.t.Contains("要求"))) {
            var stats=TableReader.Numbers(img);
            lines.RemoveAll(l=>l.y<600);
            // Both overlays have three cups and a Back button. Only the silver framed
            // card picker accepts a target. The coloured status view is read-only.
            double chroma=BorderChroma(img);
            if(chroma>16){
                lines.Add(new Line{t=(chroma>28?"状态一览":"边框待核")+" 我"+stats[5]+"/"+stats[6]+" 梵"+stats[3]+"/"+stats[4],x=500,y=153,h=30});
                return;
            }
            for(int i=0;i<3;i++) lines.Add(new Line{t=new[]{"左杯","中杯","右杯"}[i],option=true,x=Target[i],y=800,w=42,h=86});
            lines.Add(new Line{t="选卡牌目标 非喝酒 我"+stats[5]+"/"+stats[6]+" 梵"+stats[3]+"/"+stats[4],x=500,y=153,h=30});
            return;
        }
        if(!Hand(img) || lines.Any(l=>l.t.Contains("手牌上限")||l.t.Contains("就是它了")))return;
        int bar=0;
        for(int x=380;x<=620;x+=2){
            var p=img.GetPixel(img.Width*x/1000,img.Height*832/1000);
            if(p.B>110 && p.G>176 && p.R<110)bar++;
        }
        if(bar>56) {
            var body=Capture.Region(img,244,777,510,221,1).Split('|');
            if(body.Length>1){
                lines.RemoveAll(l=>l.x<795 && l.y>570);
                for(int i=0;i<body.Length;i++){
                    if(body[i].Length<2)continue;
                    string item=body[i];
                    if(item.Contains("Lv") && body.Any(t=>t.Contains("全部醉酒度转移")))item="呕吐之吻"+item.Substring(item.IndexOf("Lv"));
                    if(item.Contains("Lv") && body.Any(t=>t.Contains("选定2杯酒")))item="双杯双饮"+item.Substring(item.IndexOf("Lv"));
                    if(item.Contains("Lv") && body.Any(t=>t.Contains("砸碎一个酒杯")))item="碎杯破局"+item.Substring(item.IndexOf("Lv"));
                    if(item.Contains("Lv") && body.Any(t=>t.Contains("随机酒诡卡")||t.Contains("随机卡牌")))item="重置一饮"+item.Substring(item.IndexOf("Lv"));
                    lines.Add(new Line{t=item,x=480,y=752+i*34,h=21});
                }
            }
        }
        if(bar>56){
            var fee=Regex.Match(Capture.Region(img,674,793,67,64,3),@"(\d{1,3})$");
            if(fee.Success && fee.Groups[1].Value!="0")
                lines.Add(new Line{t="出牌费用"+fee.Groups[1].Value,x=706,y=830,h=22});
        }
        lines.RemoveAll(l=>l.t=="对决" && (l.y<716 || l.y>857));
        if(!lines.Any(l=>l.t=="对决" && l.x>680) && (Capture.Region(img,798,701,152,183,1).Contains("对决")||Capture.Region(img,810,714,139,104,3).Contains("对决"))) {
            bool hot=Capture.Heat(img,img.Width*865/1000,img.Height*760/1000,img.Width/12,img.Height/17)>48;
            lines.Add(new Line{t="对决",x=885,y=hot?758:815,w=44,h=33,hot=hot});
        }
    }
    public static string Card(Bitmap img,out string details) {
        string desc=Capture.Region(img,244,777,510,221,1);
        if(!Regex.IsMatch(desc,@"(?i)Lv\.?([1234]|MAX)") && img.Width<1400)
            desc=Capture.Region(img,244,777,510,221,2);
        string title=known.FirstOrDefault(s=>desc.Contains(s+"Lv"));
        if(title==null){
            string h=Capture.Region(img,340,801,321,62);
            title=known.FirstOrDefault(s=>h.Contains(s));
            if(title==null && desc.Contains("全部醉酒度转移"))title="呕吐之吻";
            if(title==null && desc.Contains("辨认一只酒杯"))title="查验";
            if(title==null && desc.Contains("抛一枚硬币"))title="天堂地狱";
            if(title==null && desc.Contains("选定2杯酒"))title="双杯双饮";
            if(title==null && desc.Contains("砸碎一个酒杯"))title="碎杯破局";
            if(title==null && desc.Contains("随机卡牌"))title="重置一饮";
            if(title==null)title=Regex.Match(h,@"[\u4e00-\u9fff]{2,8}(?=Lv)").Value;
        }
        var need=Regex.Match(desc,@"要求[：:](\d{1,3})");
        int level=desc.IndexOf("Lv",StringComparison.OrdinalIgnoreCase);
        details=level>=0 && !String.IsNullOrEmpty(title)?title+desc.Substring(level):"";
        var fee=Regex.Match(Capture.Region(img,674,793,67,64,3),@"(\d{1,3})$");
        if(fee.Success && fee.Groups[1].Value!="0")details+="|出牌费用"+fee.Groups[1].Value;
        return (String.IsNullOrEmpty(title)?"?":title)+(Blocked(img)||Unavailable(img,desc)?"锁≥":"≥")+(need.Success?need.Groups[1].Value:"?");
    }
    public static bool Unavailable(Bitmap img,string desc) {
        if(desc.Contains("无法使用")||desc.Contains("不可使用"))return true;
        if(desc.Contains("醉酒度要求"))return false;
        return Regex.IsMatch(Capture.Region(img,390,922,220,65,2),@"(无法|不可)使用");
    }
    public static string[] Cards(Game g,List<Line> lines,out string[] hand) {
        hand=null;
        var targets=lines.Where(l=>l.option && l.t.StartsWith("看牌")).ToList();
        if(targets.Count==0)return null;
        var names=new List<string>();
        var descriptions=new List<string>();
        foreach(var l in targets) {
            Input.Hover(g,l.x,l.y,215);
            using(var shot=Capture.Read(g)){
                if(!Hand(shot)) return null;
                string details;
                names.Add(Card(shot,out details));descriptions.Add(details);
            }
        }
        // 离开卡牌时上一个说明仍会保留。悬停对决收起它，不发点击。
        Input.Hover(g,887,800,320);
        hand=descriptions.ToArray();
        return names.ToArray();
    }
    public static bool IsPreview(List<Line> lines){
        return lines.Any(l=>l.t.StartsWith("查牌区")) && lines.Any(l=>l.t=="返回" && l.x>740 && l.y>670) &&
            !lines.Any(l=>l.option || l.t=="跳过" || l.t=="对决" || l.t.Contains("弃牌"));
    }
    static double BorderChroma(Bitmap img){
        int chroma=0,count=0;
        for(int x=90;x<915;x+=6)for(int y=8;y<86;y+=4){
            var p=img.GetPixel(img.Width*x/1000,img.Height*y/1000);
            chroma+=Math.Max(p.R,Math.Max(p.G,p.B))-Math.Min(p.R,Math.Min(p.G,p.B));count++;
        }
        return (double)chroma/count;
    }
    public static bool PreviewBack(Bitmap img,List<Line> lines){
        if(lines.Any(l=>l.option || Regex.IsMatch(l.t,"对决|弃牌|跳过|标题|新游戏|手牌上限|存档|退出|选择|更改|就是它了|结算|接受|满度对白")) ||
           BorderChroma(img)>16)return false;
        int lo,hi;
        if(Fan(img,out lo,out hi)==0)return false;
        if(lines.Any(l=>l.t=="返回" && Math.Abs(l.x-844)<31 && Math.Abs(l.y-829)<27))return true;
        if(Capture.Region(img,776,789,133,80,1)!="返回" && Capture.Region(img,765,777,162,98,2)!="返回" &&
           Capture.Region(img,759,789,176,80,3)!="返回")return false;
        lines.Add(new Line{t="返回",x=844,y=829,h=32,w=95});return true;
    }
    static int Fan(Bitmap img,out int lo,out int hi){
        lo=1000;hi=0;
        for(int x=75;x<773;x+=2){
            int count=0;
            for(int y=608;y<778;y+=3) {
                var p=img.GetPixel(img.Width*x/1000,img.Height*y/1000);
                if(p.R>135 && p.G>60 && p.R>p.G+22 && p.G>p.B+32 && p.B<112)count++;
            }
            if(count>4){lo=Math.Min(lo,x);hi=Math.Max(hi,x);}
        }
        if(hi-lo<60 || lo>510 || hi<310)return 0;
        return TableReader.FanCount(hi-lo);
    }
    // 搭配和规则页的手牌扇面更宽。只悬停读取，绝不在预览页按确认。
    public static string[] Preview(Game g,Bitmap img) {
        int lo,hi,n=Fan(img,out lo,out hi);
        if(n==0)return null;
        var info=new List<string>();
        for(int i=0;i<n;i++){
            Input.Hover(g,lo+(hi-lo)*(2*i+1)/(2*n),688,195);
            using(var shot=Capture.Read(g)){
                string details;
                var name=Card(shot,out details);
                info.Add(name+"|"+details);
            }
        }
        return info.ToArray();
    }
    public static void ReadBoard(Bitmap img,List<Line> lines){
        var stats=TableReader.Digits(img,new[]{new[]{785,230,61,90},new[]{785,326,58,61},new[]{870,212,57,88},new[]{870,313,58,61}},false,true);
        for(int k=0;k<4;k+=2){
            int now,cap;
            if(int.TryParse(stats[k],out now) && int.TryParse(stats[k+1],out cap) && now>=cap)stats[k]="?";
        }
        lines.RemoveAll(l=>l.y<409 && !l.option && !l.t.Contains("查验") && !l.t.Contains("选择") && !l.t.Contains("查一杯"));
        lines.Add(new Line{t="醉度 我"+stats[2]+"/"+stats[3]+" 梵"+stats[0]+"/"+stats[1],x=500,y=205,h=30});
    }
    public static void StatusButton(Bitmap img,List<Line> lines) {
        bool near=lines.Any(l=>l.option && l.y==681 && Near.Contains(l.x) && l.t.EndsWith("杯"));
        bool hand=lines.Any(l=>l.option && l.t=="对决") && Hand(img);
        if((!near && !hand) || lines.Any(l=>l.t.Contains("手牌上限") || l.t.Contains("跳过")))return;
        int x=near?906:843,y=near?567:482;
        var matches=lines.Where(l=>Math.Abs(l.x-x)<55 && Math.Abs(l.y-y)<36 && l.t.EndsWith("状态")).ToList();
        if(!matches.Any(l=>l.t=="查看状态")){
            var local=near?Capture.Region(img,811,508,183,112,2):Capture.Region(img,797,428,170,98,2);
            if(!local.Contains("查看状态") && !(matches.Count!=0 && local.Contains("看状态")))return;
        }
        foreach(var line in matches)lines.Remove(line);
        lines.Add(new Line{t="查看状态",x=x,y=y,w=80,h=32});
    }
    public static CupInfo[] Cups(Bitmap img,List<Line> lines){
        bool target=lines.Any(l=>l.option && l.y==800 && l.t.EndsWith("杯"));
        bool near=lines.Any(l=>l.option && l.y==681 && Near.Contains(l.x) && l.t.EndsWith("杯"));
        if(!near && !target && !(lines.Any(l=>l.t=="对决") && Hand(img)))return null;
        var positions=target?Target:near?Near:Far;
        int y=target?654:near?479:299;
        // 三种宽度交叉读取。旧窄框会漏掉 27 的首尾笔画。
        int width=target?74:near?102:82;
        var boxes=positions.Select(x=>new[]{x,y,width,near?142:110}).ToArray();
        var several=new[]{0,-6,6}.SelectMany(d=>boxes.Select(b=>new[]{b[0],b[1],b[2]+d,b[3]})).ToArray();
        var raw=TableReader.Digits(img,several,false,true);
        var digits=Enumerable.Range(0,3).Select(i=>{
            var a=raw[i];var b=raw[i+3];var c=raw[i+6];
            return a==b||a==c?a:b==c?b:"?";
        }).ToArray();
        TableReader.Signed(img,boxes,digits);
        var result=new CupInfo[3];
        for(int i=0;i<3;i++) {
            var value=digits[i];
            if(value.TrimStart('-').Length>2 || value=="?")value=null;
            // 手中选牌时，已揭示的杯底有白色光圈。只凭问号形状偶尔会读成 2。
            if(value!=null && !near) {
                int halo=0;
                int radius=target?42:46, from=target?836:498, to=target?866:536;
                for(int x=positions[i]-radius;x<positions[i]+radius;x++)for(int yy=from;yy<to;yy+=2) {
                    var color=img.GetPixel(img.Width*x/1000,img.Height*yy/1000);
                    if(color.R>204 && color.G>185 && color.B>180)halo++;
                }
                if(halo<(target?350:375))value=null;
            }
            // 杯上只能读到度数，酒种只能来自随后逐杯悬停打开的详情。
            result[i]=new CupInfo{value=value,hidden=value==null};
        }
        return result;
    }
    // 详情会高亮当前酒杯。切换到另一杯后，重新读取已经揭示的度数。
    // 不按酒种推算，不从其他杯复制名称，不用悬停后的红色数字覆盖正常读数。
    public static void Recheck(Bitmap img,List<Line> lines,CupInfo[] cups,int hovering) {
        var check=Cups(img,lines);if(check==null)return;
        for(int i=0;i<cups.Length;i++){
            if(i==hovering || cups[i].hidden || check[i].hidden || cups[i].value==check[i].value)continue;
            if(lines.Any(l=>l.option && l.x==Near[i] && l.y==681 && l.t.EndsWith("杯")))
                cups[i].again=check[i].value;
        }
    }
    public static void InspectCups(Game g,Bitmap initial,List<Line> lines,CupInfo[] cups) {
        var targets=lines.Where(l=>l.option && l.y==681 && Near.Contains(l.x) && l.t.EndsWith("杯")).ToList();
        if(targets.Count==0)return;
        ReadBoard(initial,lines);
        int red=0;
        foreach(var slot in targets) {
            int i=Array.IndexOf(Near,slot.x);
            for(int x=slot.x-24;x<slot.x+24;x+=2)for(int y=406;y<538;y+=2) {
                var c=initial.GetPixel(initial.Width*x/1000,initial.Height*y/1000);
                if(c.R>201 && c.G<41 && c.B<124)red++;
            }
            if(red>155) {
                var other=targets.FirstOrDefault(t=>t!=slot);
                if(other!=null){
                    Input.Hover(g,other.x,other.y,245);
                    using(var shot=Capture.Read(g)) {
                        var ids=Cups(shot,lines);
                        if(ids!=null && !ids[i].hidden)cups[i]=ids[i];
                    }
                }
                break;
            }
            red=0;
        }
        foreach(var slot in targets){
            int i=Array.IndexOf(Near,slot.x);
            if(cups[i].hidden)continue;
            Input.Hover(g,slot.x,slot.y,350);
            using(var shot=Capture.Read(g)){
                if(cups.Where((c,k)=>k!=i&&!c.hidden).Any())Recheck(shot,lines,cups,i);
                var tip=Capture.Region(shot,703,167,238,320);
                var name=Regex.Match(tip,@"(?:^|\|)([\u4e00-\u9fff·]{1,13}(酒|伏特加|龙舌兰|君度|阿夸维特|波本|味美思|威士忌|白兰地|生命之水)|水)(?:$|\|)");
                if(name.Success) {
                    cups[i].name=name.Groups[1].Value; cups[i].detail=true;
                    var effect=tip.Split('|').FirstOrDefault(t=>t.Length>5 && !t.Contains(cups[i].name) && !t.Contains("查看状态") && Regex.IsMatch(t,@"[\u4e00-\u9fff]{3}"));
                    if(effect!=null)cups[i].effect=effect.Substring(0,Math.Min(32,effect.Length));
                }
            }
        }
    }
}
