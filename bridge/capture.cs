using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using Windows.Foundation;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage.Streams;

public sealed class Line {
    public string t;
    public int x,y,w,h;
    public bool hot,option;
}

internal static class Capture {
    [DllImport("user32.dll",SetLastError=true)] static extern bool PrintWindow(IntPtr hwnd,IntPtr dc,uint flags);
    static OcrEngine engine;
    static OcrEngine Engine() {
        if(engine!=null) return engine;
        var lang=OcrEngine.AvailableRecognizerLanguages.FirstOrDefault(l=>l.LanguageTag.StartsWith("zh"));
        if(lang==null) throw new Exception("缺少 Windows 简体中文 OCR 语言包");
        return engine=OcrEngine.TryCreateFromLanguage(lang);
    }
    static T Await<T>(IAsyncOperation<T> op) {
        var clock=Stopwatch.StartNew();
        while(op.Status==AsyncStatus.Started) {
            if(clock.ElapsedMilliseconds>4500 || Game.Cancel) { op.Cancel(); throw new TimeoutException("本地识字已中断"); }
            Thread.Sleep(8);
        }
        return op.GetResults();
    }
    public static void Refresh(Game game,Bitmap raw) {
            using(var gfx=Graphics.FromImage(raw)) {
                IntPtr dc=gfx.GetHdc();
                try { if(!PrintWindow(game.Hwnd,dc,3)) throw new Exception("游戏客户区捕获失败"); }
                finally { gfx.ReleaseHdc(dc); }
            }
    }
    public static Bitmap Read(Game game) {
        if(game.Width<320 || game.Height<180 || game.Width>8192 || game.Height>4608) throw new Exception("窗口尺寸不可用");
        using(var raw=new Bitmap(game.Width,game.Height,PixelFormat.Format32bppRgb)) {
            Refresh(game,raw);
            int w=Math.Min(1792,game.Width), h=game.Height*w/game.Width;
            var bmp=new Bitmap(w,h,PixelFormat.Format32bppRgb);
            using(var g=Graphics.FromImage(bmp)) {
                g.InterpolationMode=InterpolationMode.HighQualityBilinear;
                g.DrawImage(raw,0,0,w,h);
            }
            return bmp;
        }
    }
    public static byte[] Sample(Bitmap bitmap) {
        using(var small=new Bitmap(bitmap,48,27)) {
            var sample=new byte[48*27*3]; int i=0;
            for(int y=0;y<27;y++) for(int x=0;x<48;x++) {
                var c=small.GetPixel(x,y); sample[i++]=c.R; sample[i++]=c.G; sample[i++]=c.B;
            }
            return sample;
        }
    }
    public static int Diff(byte[] a,byte[] b) {
        int sum=0;
        for(int i=0;i<a.Length;i++) sum+=Math.Abs(a[i]-b[i]);
        return sum*100/(a.Length*255);
    }
    public static bool Pink(Color p) { return p.R>154 && p.R>p.G+105 && p.B>40 && p.B<200; }
    public static int Heat(Bitmap img,int cx,int cy,int w,int h) {
        int pink=0,all=0;
        for(int y=Math.Max(0,cy-h/2);y<Math.Min(img.Height,cy+h/2);y+=3)
            for(int x=Math.Max(0,cx-w/2);x<Math.Min(img.Width,cx+w/2);x+=3) {
                if(Pink(img.GetPixel(x,y))) pink++; all++;
            }
        return pink*100/Math.Max(1,all);
    }
    public static string Preview(Bitmap img) {
        int w=Math.Min(640,img.Width);
        using(var preview=new Bitmap(img,w,w*img.Height/img.Width))
        using(var bytes=new System.IO.MemoryStream()) {
            preview.Save(bytes,ImageFormat.Jpeg);
            return Convert.ToBase64String(bytes.ToArray());
        }
    }
    public static bool Glare(Bitmap img) {
        using(var s=new Bitmap(img,80,45)) {
            int bright=0;
            for(int y=2;y<42;y++)for(int x=13;x<67;x++){
                Color c=s.GetPixel(x,y);
                if(c.R>180&&c.G>187&&c.B>205) bright++;
            }
            return bright>175;
        }
    }
    public static string Prompt(List<Line> lines) {
        foreach(var row in lines.Where(l=>l.y>770 && l.y<860 && Math.Abs(l.x-500)<85)) {
            foreach(string label in new[]{"返回吧台","查看","交谈","调查","互动","开门","拾取"})
                if(row.t.EndsWith(label) && row.t.Length<=label.Length+2)return label;
        }
        return null;
    }
    static void PromptRegion(Bitmap img,List<Line> lines) {
        if(lines.Count>9 || Prompt(lines)!=null || lines.Any(l=>l.option))return;
        int light=0;
        for(int y=795;y<834;y+=2)for(int x=451;x<492;x+=2) {
            var c=img.GetPixel(img.Width*x/1000,img.Height*y/1000);
            if(c.R>205 && c.G>205 && c.B>205)light++;
        }
        if(light<20)return;
        var item=new Line{x=500,y=817,w=90,h=28,t=Region(img,399,779,212,76,2)};
        if(Prompt(new List<Line>{item})==null)item.t=Region(img,461,789,160,63,2);
        if(Prompt(new List<Line>{item})!=null)lines.Add(item);
    }
    public static string Region(Bitmap img,int x,int y,int w,int h,int zoom=2) {
        var box=new Rectangle(x*img.Width/1000,y*img.Height/1000,w*img.Width/1000,h*img.Height/1000);
        using(var crop=new Bitmap(box.Width*zoom,box.Height*zoom,PixelFormat.Format32bppRgb)) {
            using(var g=Graphics.FromImage(crop)){
                g.InterpolationMode=InterpolationMode.HighQualityBicubic;
                g.DrawImage(img,new Rectangle(0,0,crop.Width,crop.Height),box,GraphicsUnit.Pixel);
            }
            return String.Join("|",Recognize(crop,false).Select(r=>r.t));
        }
    }
    public static List<Line> Text(Bitmap img,bool enhance) {
        var lines=Recognize(img,enhance);
        TableReader.PanelLabels(img,lines);
        Labels.Fix(img,lines);
        TableReader.CupOptions(img,lines);
        TableReader.RuleOptions(img,lines);
        TableReader.HandOptions(img,lines);
        Labels.StatusButton(img,lines);
        PromptRegion(img,lines);
        return lines;
    }
    static List<Line> Recognize(Bitmap img,bool enhance) {
        int width=img.Width,height=img.Height;
        var raw=new byte[width*height*4];
        var data=img.LockBits(new Rectangle(0,0,width,height),ImageLockMode.ReadOnly,PixelFormat.Format32bppRgb);
        try { Marshal.Copy(data.Scan0,raw,0,raw.Length); } finally { img.UnlockBits(data); }
        if(enhance) {
            for(int i=0;i<raw.Length;i+=4) {
                var n=raw[i+2];
                raw[i]=raw[i+1]=raw[i+2]=(byte)(n>185 ? 255 : n<132 ? 0 : (n-132)*4);
            }
        }
        using(var stream=new InMemoryRandomAccessStream())
        using(var writer=new DataWriter(stream)) {
            writer.WriteBytes(raw);
            using(var soft=SoftwareBitmap.CreateCopyFromBuffer(writer.DetachBuffer(),BitmapPixelFormat.Bgra8,width,height,BitmapAlphaMode.Ignore)) {
                var lines=new List<Line>();
                foreach(var row in Await(Engine().RecognizeAsync(soft)).Lines) {
                    if(row.Words.Count==0) continue;
                    var words=row.Words.Select(word=>word.BoundingRect).ToList();
                    int x=(int)words.Min(r=>r.X), y=(int)words.Min(r=>r.Y);
                    int w=(int)words.Max(r=>r.Right)-x, h=(int)words.Max(r=>r.Bottom)-y;
                    int cx=x+w/2,cy=y+h/2;
                    bool hot=Heat(img,cx,cy,w+width/30,h+height/65)>47;
                    lines.Add(new Line { t=row.Text.Replace(" ",""), x=cx*1000/width,y=cy*1000/height,w=w*1000/width,h=h*1000/height,hot=hot });
                }
                return lines;
            }
        }
    }
}
