using System;
using System.Drawing;
using System.Linq;
internal static class OpeningPrompt {
 static readonly int[] Yes={0,0,0,33554368,29360576,33554368,29360576,33554368,0,536870908,114688,134201792,134202304,118768,536870520,24,0};
 static readonly int[] No={0,268435448,245760,653312,16645888,264357872,234995832,0,67108800,58720704,58720704,58720736,67108832,62915040,0,0,0};
 static bool Match(Bitmap im,int y,int[] glyph,bool hot){
   int bad=0;
   for(int k=0;k<glyph.Length;k++)for(int x=0;x<32;x++){
    var c=im.GetPixel(im.Width/2+x-16,y+2*k-16);
    var ink=hot ? (c.G>138 && c.B>145) : c.R<115;
    if(ink!=((glyph[k]&(1<<x))!=0))bad++;
   }
   return bad<=30;
 }
 static int Read(Game g){
  g.Check();
  using(var im=Capture.Read(g)){
   if(im.Width!=1792||im.Height!=1008)return -1;
   const string phrase="是否跳过过场，|直到开始首场对决？";
   var lines=Capture.Text(im,false);
   if(!lines.All(k=>k.t=="是否跳过过场，"||k.t=="直到开始首场对决？"||k.t=="3")||
     Capture.Region(im,354,344,292,132,2)!=phrase||Capture.Region(im,360,330,280,150,1)!=phrase)return -1;
   bool hi=Capture.Heat(im,896,564,180,24)>45,lo=Capture.Heat(im,896,655,180,24)>45;
   if((hi&&lo)||!Match(im,564,Yes,hi)||!Match(im,655,No,lo))return -1;
   return hi?1:lo?2:0;
  }
 }
 public static bool TrySkip(Game g,ref bool sent){
  int state=Read(g);
  if(state<0)return false;
  if(state==0){
    Input.Submit(g,"down",80,null,ref sent);g.Wait(550);state=Read(g);
  }
  if(state==2){
    Input.Submit(g,"up",80,null,ref sent);g.Wait(550);state=Read(g);
  }
  if(state!=1 || Read(g)!=1)throw new Exception("未确认首场对决过场的「是」");
  g.Check();Input.Submit(g,"ok",85,null,ref sent);return true;
 }
}
