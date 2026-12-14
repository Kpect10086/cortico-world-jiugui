const ops = ['status','play','playTwo','continuous','explore','step','stop'];
const op=process.argv[2]??'status';
if (!ops.includes(op)) throw Error('使用 status、play、playTwo、continuous、explore、step 或 stop');
const res=await fetch('http://127.0.0.1:7788/api/webui/providers/world%3Ajiugui/panels/play/'+op,{
  method:'POST', body:'{}', headers:{'content-type':'application/json'}, signal:AbortSignal.timeout(12000),
});
const v=await res.json();
if(!res.ok) throw Error(v.error??'请先在 WebUI 启用酒鬼女神的酒诡');
console.log(v.status,v.last,v.text);
