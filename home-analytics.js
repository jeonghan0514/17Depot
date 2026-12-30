"use strict";
// Dashboard period: sales, costs and open second charges are attributed by order date;
// recorded merchandise receipts and actual shipping counts use their own event dates.
function haDate(value){
 const d=String(value??"");
 if(!/^\d{4}-\d{2}-\d{2}$/.test(d))return "";
 const parsed=new Date(d+"T00:00:00Z");
 return !isNaN(parsed.getTime())&&parsed.toISOString().slice(0,10)===d?d:"";
}
const haIn=(value,prefix)=>{const d=haDate(value);return !!d&&(!prefix||d.startsWith(prefix))};
const haNumber=v=>v!==""&&v!=null&&Number.isFinite(Number(v))&&Number(v)>=0;
const haCostKnown=o=>haNumber(o.costTwd)||(haNumber(o.krwUnit)&&(o.currency==="TWD"||haNumber(o.rate)&&Number(o.rate)>0));
const haMerchPayment=p=>paymentStage(p)==="商品金額"&&["收款","退款"].includes(p.kind);
function haYears(){
 const years=new Set([today().slice(0,4)]);
 for(const o of data.orders)for(const d of [o.date,o.shipDate])if(haDate(d))years.add(d.slice(0,4));
 for(const p of data.payments)if(haMerchPayment(p)&&haDate(p.date))years.add(p.date.slice(0,4));
 return [...years].sort().reverse();
}
function haDefaultYear(){
 const y=today().slice(0,4),dates=[...data.orders.map(o=>o.date),...data.orders.map(o=>o.shipDate),...data.payments.filter(haMerchPayment).map(p=>p.date)].map(haDate).filter(Boolean);
 const ys=dates.map(d=>d.slice(0,4));
 return ys.includes(y)||!ys.length?y:ys.sort().at(-1);
}
const haMonths=Array.from({length:12},(_,i)=>String(i+1).padStart(2,"0"));
function haStats(prefix=""){
 const orders=data.orders.filter(o=>haIn(o.date,prefix)&&orderQty(o)>0);
 const known=orders.filter(haCostKnown);
 const revenue=sum(orders,o=>first(o)+(o.secondReady?prServiceFee(o):0)),cost=sum(known,purchaseCost),missing=orders.length-known.length;
 const shipRows=data.orders.filter(o=>sfShipped(normalizeOrderStatus(o.status))&&haIn(o.shipDate,prefix));
 return {
  orders:orders.length,qty:sum(orders,orderQty),groups:new Set(orders.map(o=>o.groupId).filter(Boolean)).size,
  revenue,cost,missing,gross:missing?null:revenue-cost,
  receipts:sum(data.payments.filter(p=>haMerchPayment(p)&&haIn(p.date,prefix)),p=>num(p.amount)*(p.kind==="退款"?-1:1)),
  secondary:sum(orders,o=>second(o)),
  shipped:new Set(shipRows.map(o=>o.sfId||o.id)).size
 };
}
function haSelect(key,label,value,options,disabled=false){
 return '<div class="form-group ha-filter"><label for="ha-'+key+'">'+esc(label)+'</label><select id="ha-'+key+'" data-filter="'+key+'" '+(disabled?'disabled':'')+'>'+options.map(([v,t])=>'<option value="'+esc(v)+'" '+(v===value?'selected':'')+'>'+esc(t)+'</option>').join("")+'</select></div>';
}
function haBreakdown(year,month,years){
 const breakdown=year==="all"?years.slice().reverse().map(y=>({key:y,label:y+" 年",stats:haStats(y)})):haMonths.map(m=>({key:m,label:Number(m)+" 月",stats:haStats(year+"-"+m)}));
 const max=Math.max(1,...breakdown.map(r=>r.stats.revenue));
 const body=breakdown.map(({key,label,stats:t})=>{
  const selected=year!=="all"&&key===month;
  const bar=t.revenue?'<div class="ha-bar" aria-hidden="true"><span style="width:'+100*t.revenue/max+'%"></span></div>':"";
  return '<tr'+(selected?' class="ha-highlight"':'')+'><th scope="row">'+esc(label)+(selected?' <span class="ha-selected">所選</span>':'')+'</th><td class="num">'+t.orders.toLocaleString("zh-TW")+'</td><td class="num">'+t.qty.toLocaleString("zh-TW")+'</td><td class="num ha-money">'+money(t.revenue)+bar+'</td><td class="num">'+money(t.cost)+(t.missing?' <small class="ha-missing">（缺 '+t.missing+' 筆）</small>':'')+'</td><td class="num '+(t.gross===null?'':t.gross<0?'ha-negative':'ha-positive')+'">'+(t.gross===null?"—":money(t.gross))+'</td><td class="num">'+money(t.receipts)+'</td><td class="num">'+money(t.secondary)+'</td><td class="num">'+t.shipped.toLocaleString("zh-TW")+'</td></tr>';
 }).join("");
 return '<section class="card ha-breakdown"><div class="panel-head"><div><h2>'+esc(year==="all"?"年度比較":year+" 年月份比較")+'</h2><p>商品／服務金額長條以此表最高金額為基準，可橫向滑動查看完整資料。</p></div></div><div class="ot-scroll"><table class="ot-table ha-table"><thead><tr><th scope="col">'+(year==="all"?"年度":"月份")+'</th><th scope="col" class="num">有效品項</th><th scope="col" class="num">商品件數</th><th scope="col" class="num">商品／服務金額</th><th scope="col" class="num">已知採購成本</th><th scope="col" class="num">預估商品毛利</th><th scope="col" class="num">商品款實收</th><th scope="col" class="num">已開帳二補</th><th scope="col" class="num">寄件張數</th></tr></thead><tbody>'+body+'</tbody></table></div></section>';
}
function haPage(){
 const years=haYears();
 const year=filters.hy==="all"||years.includes(filters.hy)?filters.hy:haDefaultYear();
 const month=year!=="all"&&haMonths.includes(filters.hm)?filters.hm:"all";
 const prefix=year==="all"?"":year+(month==="all"?"":"-"+month);
 const t=haStats(prefix);
 const period=year==="all"?"所有年份":year+" 年"+(month==="all"?" 全年":" "+Number(month)+" 月");
 const undatedOrders=data.orders.filter(o=>orderQty(o)>0&&!haDate(o.date)).length;
 const undatedPayments=data.payments.filter(p=>haMerchPayment(p)&&!haDate(p.date)).length;
 const placeholder=(!t.orders&&!t.receipts&&!t.shipped)?'<div class="notice ha-empty">此期間尚無有效訂單、商品款收款或出貨紀錄，可切換其他期間。</div>':"";
 return '<section class="ha-section"><div class="card ha-head"><div><h2>營運分析</h2><p class="muted">'+esc(period)+'</p></div><div class="ha-controls">'+haSelect("hy","年份",year,[["all","所有年份"],...years.map(y=>[y,y+" 年"])])+haSelect("hm","月份",month,[["all","全年"],...haMonths.map(m=>[m,Number(m)+" 月"])],year==="all")+'</div></div>'+
 '<div class="metrics ha-metrics">'+
 metric("商品／服務金額",money(t.revenue),"按收單日；含已開帳代收服務費")+
 metric("採購成本",money(t.cost),t.missing?"尚有 "+t.missing+" 筆缺少成本":"實際成本優先，否則依匯率")+
 metric("預估商品毛利",t.gross===null?"—":money(t.gross),t.missing?"待成本補齊後計算":"不含運費、包材及營運支出",t.gross===null?"":t.gross<0?"negative":"positive")+
 metric("商品款實收",money(t.receipts),"按實際收款日期，扣除退款")+
 metric("已開帳二補",money(t.secondary),"含代收服務費及另下包材；非實收")+
 metric("有效訂單品項",t.orders.toLocaleString("zh-TW")+" 筆",t.qty.toLocaleString("zh-TW")+" 件・"+t.groups+" 個團務")+
 '</div>'+placeholder+
 ((undatedOrders||undatedPayments)?'<div class="notice ha-empty">未納入期間統計：'+undatedOrders+' 筆訂單、'+undatedPayments+' 筆商品款收款／退款紀錄缺少正確日期。</div>':"")+
 '<p class="ha-basis">商品、成本、毛利與已開帳二補以訂單收單月份歸屬，反映目前紀錄；商品款實收依收款日期，寄件張數依實際寄件日期。代收服務費同時包含於商品／服務金額與已開帳二補，兩欄不可相加；平台撥款不列入商品款實收。</p>'+
 haBreakdown(year,month,years)+'</section>';
}
