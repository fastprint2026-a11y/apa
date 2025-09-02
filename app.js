
// ===== Helpers & Indicator Math =====
const $ = s => document.querySelector(s);
const fmt = (n,d=2)=>Number(n).toLocaleString('en-US',{maximumFractionDigits:d});

const SMA=(arr,len)=>arr.map((_,i)=> i>=len-1 ? arr.slice(i-len+1,i+1).reduce((a,b)=>a+b,0)/len : null);
const EMA=(arr,len)=>{ const k=2/(len+1); let out=[], prev=null;
  for(let i=0;i<arr.length;i++){ if(i<len-1){out.push(null); continue;}
    if(prev===null){prev = arr.slice(0,i+1).reduce((a,b)=>a+b,0)/(i+1);} prev = arr[i]*k + prev*(1-k); out.push(prev);} return out; };
const RSI=(arr,len=14)=>{ let g=[],l=[]; for(let i=1;i<arr.length;i++){const d=arr[i]-arr[i-1]; g.push(Math.max(d,0)); l.push(Math.max(-d,0));}
  const avg=x=>x.reduce((a,b)=>a+b,0)/x.length; let rs=Array(arr.length).fill(null); if(g.length<len) return rs;
  let ag=avg(g.slice(0,len)), al=avg(l.slice(0,len)); rs[len]=100-(100/(1+(ag/(al||1))));
  for(let i=len+1;i<arr.length;i++){ ag=(ag*(len-1)+g[i-1])/len; al=(al*(len-1)+l[i-1])/len; rs[i]=100-(100/(1+(ag/(al||1)))); } return rs; };
const MACD=(arr,fast=12,slow=26,signal=9)=>{ const e1=EMA(arr,fast), e2=EMA(arr,slow);
  const macd=arr.map((_,i)=>(e1[i]!=null&&e2[i]!=null)?e1[i]-e2[i]:null);
  const sig=EMA(macd.map(v=>v??0),signal).map((v,i)=>macd[i]==null?null:v);
  const hist=macd.map((v,i)=>(v==null||sig[i]==null)?null:(v-sig[i])); return {macd,sig,hist}; };
const Boll=(arr,len=20,m=2)=>{ const sma=SMA(arr,len);
  return arr.map((_,i)=>{ if(i<len-1) return null; const slice=arr.slice(i-len+1,i+1), mean=sma[i];
    const sd=Math.sqrt(slice.reduce((a,b)=>a+(b-mean)*(b-mean),0)/len); return {mid:mean, upper:mean+m*sd, lower:mean-m*sd}; }); };
const swingHigh=(H,lb=10)=>{ for(let i=H.length-2;i>=lb;i++){ const s=H.slice(i-lb,i+lb+1); if(H[i]===Math.max(...s)) return {i,value:H[i]}; } return {i:H.length-2,value:H[H.length-2]}; };
const swingLow=(L,lb=10)=>{ for(let i=L.length-2;i>=lb;i++){ const s=L.slice(i-lb,i+lb+1); if(L[i]===Math.min(...s)) return {i,value:L[i]}; } return {i:L.length-2,value:L[L.length-2]}; };

// ===== API (dengan fallback proxy otomatis kalau CORS/SSL blok) =====
const API_BASES = ["https://api.binance.com","https://api1.binance.com","https://api2.binance.com","https://api3.binance.com"];
const throughProxy = url => "https://api.allorigins.win/raw?url=" + encodeURIComponent(url);
async function fetchJSON(path){
  let lastErr=null;
  for(const b of API_BASES){
    const url=b+path;
    try{ const r=await fetch(url); if(!r.ok) throw new Error('HTTP '+r.status); return await r.json(); }catch(e){ lastErr=e; }
    try{ const r=await fetch(throughProxy(url)); if(!r.ok) throw new Error('PX '+r.status); return await r.json(); }catch(e){ lastErr=e; }
  }
  throw lastErr || new Error('fetch failed');
}

async function top50(){
  const data=await fetchJSON("/api/v3/ticker/24hr");
  const usdt=data.filter(x=>x.symbol.endsWith("USDT"));
  usdt.sort((a,b)=> parseFloat(b.quoteVolume)-parseFloat(a.quoteVolume));
  return usdt.slice(0,50);
}
async function klines(sym, tf, limit=300){
  const raw=await fetchJSON(`/api/v3/klines?symbol=${sym}&interval=${tf}&limit=${limit}`);
  return raw.map(k=>({t:k[0], o:+k[1], h:+k[2], l:+k[3], c:+k[4], v:+k[5]}));
}

// ===== Chart Instances =====
let mainChart=null, rsiChart=null, macdChart=null;

// ===== Draw Custom Chart with Auto Lines =====
function drawAll(symbol, candles){
  const C=candles.map(x=>x.c), H=candles.map(x=>x.h), L=candles.map(x=>x.l);
  const last=C.length-1, price=C[last];

  const sma50=SMA(C,50), sma200=SMA(C,200);
  const bb=Boll(C,20,2);
  const rsi=RSI(C,14);
  const macd=MACD(C);
  const sh=swingHigh(H), sl=swingLow(L);
  const hi=sh.value, lo=sl.value;
  const fib=[0.236,0.382,0.5,0.618,0.786].map(p=>hi - p*(hi-lo));

  // signal & risk
  const golden = sma50[last]!=null && sma200[last]!=null && sma50[last]>sma200[last];
  const death  = sma50[last]!=null && sma200[last]!=null && sma50[last]<sma200[last];
  const macdUp   = macd.macd[last]!=null && macd.macd[last] > (macd.sig[last]??0);
  const macdDown = macd.macd[last]!=null && macd.macd[last] < (macd.sig[last]??0);
  const rsiBull = (rsi[last]??50) > 50;
  const rsiBear = (rsi[last]??50) < 50;

  let signal="NEUTRAL"; if(golden&&macdUp&&rsiBull) signal="LONG"; else if(death&&macdDown&&rsiBear) signal="SHORT";
  let entry=price, stop, tp1,tp2,tp3;
  if(signal==="LONG"){
    stop=Math.min(sl.value, (bb[last]?.lower ?? sl.value)); const risk=entry-stop;
    tp1=entry+2*risk; const res=[fib[1],fib[0],hi].filter(x=>x>entry).sort((a,b)=>a-b); tp2=res[0]??entry+3*risk; tp3=res[1]??entry+4*risk;
  }else if(signal==="SHORT"){
    stop=Math.max(sh.value, (bb[last]?.upper ?? sh.value)); const risk=stop-entry;
    tp1=entry-2*risk; const sup=[fib[3],fib[4],lo].filter(x=>x<entry).sort((a,b)=>b-a); tp2=sup[0]??entry-3*risk; tp3=sup[1]??entry-4*risk;
  }else{ stop=price*0.98; tp1=price*1.02; tp2=price*1.03; tp3=price*1.05; }

  // main candlestick + overlays
  const ctx = $("#chart").getContext("2d");
  if(mainChart) mainChart.destroy();
  const kd = candles.map(c=>({x:new Date(c.t), o:c.o, h:c.h, l:c.l, c:c.c}));
  const sma50d = sma50.map((v,i)=> v?{x:new Date(candles[i].t), y:v}:null).filter(Boolean);
  const sma200d= sma200.map((v,i)=> v?{x:new Date(candles[i].t), y:v}:null).filter(Boolean);
  const bbu = bb.map((v,i)=> v?{x:new Date(candles[i].t), y:v.upper}:null).filter(Boolean);
  const bbm = bb.map((v,i)=> v?{x:new Date(candles[i].t), y:v.mid}:null).filter(Boolean);
  const bbl = bb.map((v,i)=> v?{x:new Date(candles[i].t), y:v.lower}:null).filter(Boolean);

  const ann = {};
  const addH=(id,y,color,label)=>{ ann[id]={type:"line",yMin:y,yMax:y,borderColor:color,borderWidth:2,label:{display:true,content:label,backgroundColor:color}} };
  addH("entry", entry, "#3b82f6", "ENTRY");
  addH("sl", stop, "#ef4444", "SL");
  addH("tp1", tp1, "#22c55e", "TP1");
  addH("tp2", tp2, "#16a34a", "TP2");
  addH("tp3", tp3, "#15803d", "TP3");
  addH("f236", fib[0], "#f59e0b", "Fib 0.236");
  addH("f382", fib[1], "#f59e0b", "Fib 0.382");
  addH("f500", fib[2], "#f59e0b", "Fib 0.5");
  addH("f618", fib[3], "#f59e0b", "Fib 0.618");
  addH("f786", fib[4], "#f59e0b", "Fib 0.786");

  mainChart = new Chart(ctx, {
    type: "candlestick",
    data: {
      datasets: [
        { label: symbol, data: kd },
        { type:"line", label:"MA50", data: sma50d, borderColor:"#3b82f6", borderWidth:1, pointRadius:0 },
        { type:"line", label:"MA200", data: sma200d, borderColor:"#f97316", borderWidth:1, pointRadius:0 },
        { type:"line", label:"BB Upper", data: bbu, borderColor:"#9ca3af", borderWidth:1, pointRadius:0 },
        { type:"line", label:"BB Middle", data: bbm, borderColor:"#6b7280", borderWidth:1, pointRadius:0 },
        { type:"line", label:"BB Lower", data: bbl, borderColor:"#9ca3af", borderWidth:1, pointRadius:0 }
      ]
    },
    options: {
      parsing:false, responsive:true, animation:false,
      plugins:{ legend:{display:false}, annotation:{annotations:ann}},
      scales:{ x:{ ticks:{display:false} } }
    }
  });

  // RSI subchart
  const rsiCtx = $("#rsiChart").getContext("2d");
  if(rsiChart) rsiChart.destroy();
  const rsiData = rsi.map((v,i)=> v?{x:new Date(candles[i].t), y:v}:null).filter(Boolean);
  rsiChart = new Chart(rsiCtx, {
    type:"line",
    data:{ datasets:[ {label:"RSI14", data:rsiData, borderWidth:1, pointRadius:0} ] },
    options:{
      parsing:false, responsive:true, animation:false,
      plugins:{ legend:{display:false}, annotation:{annotations:{
        l30:{type:"line",yMin:30,yMax:30,borderColor:"#6b7280",borderWidth:1,label:{display:true,content:"30"}},
        l70:{type:"line",yMin:70,yMax:70,borderColor:"#6b7280",borderWidth:1,label:{display:true,content:"70"}}
      }}},
      scales:{ y:{ suggestedMin:0, suggestedMax:100 } }
    }
  });

  // MACD subchart
  const macdCtx = $("#macdChart").getContext("2d");
  if(macdChart) macdChart.destroy();
  const macdLine = macd.macd.map((v,i)=> v?{x:new Date(candles[i].t), y:v}:null).filter(Boolean);
  const macdSig  = macd.sig.map((v,i)=> v?{x:new Date(candles[i].t), y:v}:null).filter(Boolean);
  const macdHist = macd.hist.map((v,i)=> v?{x:new Date(candles[i].t), y:v}:null).filter(Boolean);
  macdChart = new Chart(macdCtx, {
    type:"line",
    data:{ datasets:[
      { label:"MACD", data: macdLine, borderWidth:1, pointRadius:0 },
      { label:"Signal", data: macdSig, borderWidth:1, pointRadius:0 },
      { label:"Histogram", data: macdHist, borderWidth:1, pointRadius:0 }
    ]},
    options:{ parsing:false, responsive:true, animation:false, plugins:{legend:{display:false}} }
  });

  // info box
  $("#chartTitle").innerText = `${symbol} — Custom Chart`;
  $("#smartBox").innerHTML = `
    <div>Harga: <b>${fmt(price)}</b> • Sinyal: <b class="${signal==='LONG'?'badge-up':(signal==='SHORT'?'badge-dn':'')}">${signal}</b></div>
    <div>Entry ${fmt(entry)} • SL ${fmt(stop)} • TP1 ${fmt(tp1)} • TP2 ${fmt(tp2)} • TP3 ${fmt(tp3)}</div>
    <div>Fibonacci: ${fib.map(x=>fmt(x)).join(' · ')}</div>
  `;
  $("#tvLink").href = `https://www.tradingview.com/chart/?symbol=BINANCE:${symbol}`;
}

// ===== Table & Scan =====
let timer=null;
async function renderTable(){
  $("#status").textContent = "Loading…";
  try{
    const list = await top50();
    const tbody = $("#tbl tbody");
    tbody.innerHTML = "";
    list.forEach((x,i)=>{
      const price = (+x.lastPrice||0);
      const chg = (+x.priceChangePercent||0);
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${i+1}</td>
        <td>${x.symbol}</td>
        <td>${fmt(price)}</td>
        <td class="${chg>=0?'badge-up':'badge-dn'}">${fmt(chg,2)}%</td>
        <td><button class="btn btn-sm" data-s="${x.symbol}">Detail</button></td>`;
      tbody.appendChild(tr);
    });
    // bind detail
    tbody.querySelectorAll("button.btn-sm").forEach(btn=>{
      btn.addEventListener("click", async e=>{
        const s = e.currentTarget.getAttribute("data-s");
        const ks = await klines(s, $("#tf").value, 300);
        drawAll(s, ks);
      });
    });
    // default BTC chart
    const ks = await klines("BTCUSDT", $("#tf").value, 300);
    drawAll("BTCUSDT", ks);
    $("#status").textContent = "OK";
  }catch(e){
    console.error(e);
    $("#status").textContent = "Gagal memuat (SSL/CORS). Coba lagi.";
  }
}

function start(){
  if(timer) clearInterval(timer);
  renderTable();
  const min = +$("#autoMin").value||3;
  timer = setInterval(renderTable, min*60*1000);
}
function stop(){ if(timer) clearInterval(timer); timer=null; }

// ===== Bind =====
$("#btnStart").addEventListener("click", start);
$("#btnStop").addEventListener("click", stop);
$("#tf").addEventListener("change", async ()=>{
  // refresh chart for currently shown symbol title
  const sym = $("#chartTitle").innerText.split(" ")[0] || "BTCUSDT";
  const ks = await klines(sym, $("#tf").value, 300);
  drawAll(sym, ks);
});

// initial paint (no auto)
renderTable();
