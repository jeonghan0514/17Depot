"use strict";
// Income is attributed to the original order date; recorded expenses, receipts
// and actual shipping counts use their own dates. The result is an accrual-style
// estimate, not a statement of actual cash or platform settlement.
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
const haOperatingExpense=e=>["包材採購","營運支出"].includes(e.kind);
function haDates(){
 return [...data.orders.flatMap(o=>[o.date,o.shipDate]),...data.payments.filter(haMerchPayment).map(p=>p.date),...data.expenses.filter(haOperatingExpense).map(e=>e.date)].map(haDate).filter(Boolean);
}
function haYears(){return [...new Set([today().slice(0,4),...haDates().map(d=>d.slice(0,4))])].sort().reverse()}
function haDefaultYear(){
 const y=today().slice(0,4),ys=haDates().map(d=>d.slice(0,4));
 return ys.includes(y)||!ys.length?y:ys.sort().at(-1);
}
const haMonths=Array.from({length:12},(_,i)=>String(i+1).padStart(2,"0"));
// Use the frozen service fee from the issued parcel when present; older
// records created before that field existed use the configured category.
const haBookedService=o=>prIs(o)&&o.secondReady&&orderQty(o)>0?(haNumber(o.sfService)?num(o.sfService):prServiceFee(o)):0;
function haProfit(os,es){
 const active=os.filter(o=>orderQty(o)>0),purchases=active.filter(o=>!prIs(o)),receiving=active.filter(prIs);
 const purchaseRevenue=sum(purchases,first),purchaseKnown=purchases.filter(haCostKnown),purchaseCosts=sum(purchaseKnown,purchaseCost),purchaseMissing=purchases.length-purchaseKnown.length;
 const serviceRevenue=sum(receiving,haBookedService),reinforceRevenue=sum(receiving,prBookedReinforce),serviceOther=sum(receiving,first),serviceKnown=receiving.filter(haCostKnown),serviceCosts=sum(serviceKnown,purchaseCost),serviceMissing=receiving.length-serviceKnown.length;
 const purchaseGross=purchaseMissing?null:purchaseRevenue-purchaseCosts;
 const serviceGross=serviceMissing?null:serviceRevenue+reinforceRevenue+serviceOther-serviceCosts;
 const packIncome=sum(active.filter(o=>o.secondReady),o=>o.packFee),packExpense=sum(es.filter(e=>e.kind==="包材採購"),e=>e.amount);
 const packNet=packIncome-packExpense,otherExpense=sum(es.filter(e=>e.kind==="營運支出"),e=>e.amount);
 const revenue=purchaseRevenue+serviceRevenue+reinforceRevenue+serviceOther,cost=purchaseCosts+serviceCosts,missing=purchaseMissing+serviceMissing,gross=missing?null:revenue-cost;
 return {
  purchaseRevenue,purchaseCosts,purchaseMissing,purchaseGross,serviceRevenue,reinforceRevenue,serviceOther,serviceCosts,serviceMissing,serviceGross,
  serviceBooked:receiving.filter(o=>o.secondReady).length,servicePending:sum(receiving.filter(o=>!o.secondReady),prServiceFee),reinforcePending:sum(receiving.filter(o=>!o.secondReady),prReinforceFee),
  packIncome,packExpense,packNet,otherExpense,profit:gross===null?null:gross+packNet-otherExpense,
  expenseCount:es.filter(haOperatingExpense).length,revenue,cost,missing,gross
 };
}
function haStats(prefix=""){
 const orders=data.orders.filter(o=>haIn(o.date,prefix)&&orderQty(o)>0);
 const expenses=data.expenses.filter(e=>haIn(e.date,prefix));
 const shipRows=data.orders.filter(o=>sfShipped(normalizeOrderStatus(o.status))&&haIn(o.shipDate,prefix));
 return {
  ...haProfit(orders,expenses),
  orders:orders.length,qty:sum(orders,orderQty),groups:new Set(orders.filter(o=>!prIs(o)).map(o=>o.groupId).filter(Boolean)).size,receivingCount:orders.filter(prIs).length,
  receipts:sum(data.payments.filter(p=>haMerchPayment(p)&&haIn(p.date,prefix)),p=>num(p.amount)*(p.kind==="退款"?-1:1)),
  secondary:sum(orders,o=>second(o)),shipped:new Set(shipRows.map(o=>o.sfId||o.id)).size
 };
}
const haAmount=v=>v===null?"—":money(v);
const haTone=v=>v===null?"":v<0?"ha-negative":"ha-positive";
const haSubtract=v=>money(v===0?0:-v);
const haMissingCost=n=>n?"（尚缺 "+n+" 筆）":"";
function haProfitCards(t,compact=false){
 const card=(k,title,value,note,rows)=>'<section class="card ha-profit-card '+k+'"><h3>'+esc(title)+'</h3><div class="ha-profit-value '+haTone(value)+'">'+esc(haAmount(value))+'</div><p class="ha-profit-note">'+esc(note)+'</p><div class="ha-profit-lines">'+rows+'</div></section>';
 const unusualReceiving=t.serviceOther!==0||t.serviceCosts!==0||t.serviceMissing!==0;
 return '<div class="ha-profit-grid">'+
  card("ha-operating","預估營運利潤",t.profit,t.missing?"成本資料未齊，暫不顯示利潤":"代購毛利＋代收毛利＋包材差額－營運支出。",
   (compact?"":row("包材收入（已開帳）",money(t.packIncome))+row("包材採購支出",haSubtract(t.packExpense)))+row("包材收支差額",money(t.packNet))+row("其他營運支出",haSubtract(t.otherExpense)))+
  card("ha-purchase","代購毛利",t.purchaseGross,t.purchaseMissing?"部分採購成本未填，暫不顯示毛利":"商品金額減採購成本，不含運費。",
   row("代購商品收入",money(t.purchaseRevenue))+row("代購商品成本",haSubtract(t.purchaseCosts)+haMissingCost(t.purchaseMissing)))+
  card("ha-service","代收收入",t.serviceRevenue+t.reinforceRevenue,"已開帳 "+t.serviceBooked+" 個原始包裹；非實收。",
   row("代收服務收入",money(t.serviceRevenue))+row("加強包裝收入",money(t.reinforceRevenue))+
   (!compact||t.servicePending?row("尚未開帳服務費",money(t.servicePending)):"")+(!compact||t.reinforcePending?row("尚未開帳加強包裝費",money(t.reinforcePending)):"")+
   (unusualReceiving?row("代收其他商品款",money(t.serviceOther))+row("代收直接成本",haSubtract(t.serviceCosts)+haMissingCost(t.serviceMissing))+row("代收毛利",haAmount(t.serviceGross)):""))+
  '</div>';
}
function haSelect(key,label,value,options,disabled=false){
 return '<div class="form-group ha-filter"><label for="ha-'+key+'">'+esc(label)+'</label><select id="ha-'+key+'" data-filter="'+key+'" '+(disabled?'disabled':'')+'>'+options.map(([v,t])=>'<option value="'+esc(v)+'" '+(v===value?'selected':'')+'>'+esc(t)+'</option>').join("")+'</select></div>';
}
// Show the profit components first, so there is no need to infer receiving
// income from combined totals. Retain sales/receipts/dispatch counts at the right.
function haProfitTable(breakdown,periodLabel,activity=false,selectedKey=""){
 const extraService=breakdown.some(({stats:t})=>t.serviceOther||t.serviceCosts||t.serviceMissing);
 const max=Math.max(1,...breakdown.map(({stats:t})=>t.purchaseRevenue));
 const cols=[periodLabel,"代購商品收入","代購商品成本","代購毛利","代收服務收入","加強包裝收入",...(extraService?["代收毛利"]:[]),"包材收支差額","其他營運支出","預估營運利潤",...(activity?["有效品項","商品／包裹件數","商品款實收","已開帳二補","寄件張數"]:[])];
 const cell=(amount,tone=false)=>'<td class="num'+(tone?' '+haTone(amount):'')+'">'+esc(haAmount(amount))+'</td>';
 const body=breakdown.map(({key,label,stats:t})=>{
  const selected=key===selectedKey;
  const bar=t.purchaseRevenue?'<div class="ha-bar" aria-hidden="true"><span style="width:'+100*t.purchaseRevenue/max+'%"></span></div>':"";
  return '<tr'+(selected?' class="ha-highlight"':'')+'><th scope="row">'+esc(label)+(selected?' <span class="ha-selected">所選</span>':'')+'</th><td class="num ha-money">'+money(t.purchaseRevenue)+bar+'</td><td class="num">'+haSubtract(t.purchaseCosts)+(t.purchaseMissing?' <small class="ha-missing">（缺 '+t.purchaseMissing+' 筆）</small>':'')+'</td>'+cell(t.purchaseGross,true)+cell(t.serviceRevenue)+cell(t.reinforceRevenue)+
   (extraService?cell(t.serviceGross,true):"")+cell(t.packNet,true)+'<td class="num">'+haSubtract(t.otherExpense)+'</td><td class="num ha-profit-total '+haTone(t.profit)+'">'+haAmount(t.profit)+'</td>'+
   (activity?'<td class="num">'+t.orders.toLocaleString("zh-TW")+'</td><td class="num">'+t.qty.toLocaleString("zh-TW")+'</td>'+cell(t.receipts)+cell(t.secondary)+'<td class="num">'+t.shipped.toLocaleString("zh-TW")+'</td>':"")+'</tr>';
 }).join("");
 return '<div class="ot-scroll"><table class="ot-table ha-table"><thead><tr>'+cols.map((h,i)=>'<th scope="col"'+(i?' class="num"':'')+'>'+esc(h)+'</th>').join("")+'</tr></thead><tbody>'+body+'</tbody></table></div>';
}
function haBreakdown(year,month,years){
 const breakdown=year==="all"?years.slice().reverse().map(y=>({key:y,label:y+" 年",stats:haStats(y)})):haMonths.map(m=>({key:m,label:Number(m)+" 月",stats:haStats(year+"-"+m)}));
 return '<section class="card ha-breakdown"><div class="panel-head"><div><h2>'+esc(year==="all"?"年度比較":year+" 年月份比較")+'</h2><p>各項利潤分開列示；可橫向滑動查看收款及寄件統計。</p></div></div>'+haProfitTable(breakdown,year==="all"?"年度":"月份",true,year==="all"?"":month)+'</section>';
}
function haFinanceMonths(){
 const months=[...new Set([...data.orders.map(o=>haDate(o.date)),...data.expenses.filter(haOperatingExpense).map(e=>haDate(e.date))].filter(Boolean).map(d=>d.slice(0,7)))].sort().reverse();
 return months.length?haProfitTable(months.map(m=>({key:m,label:m,stats:haStats(m)})),"月份"):empty("尚無月度資料");
}
function haUndated(){
 return {orders:data.orders.filter(o=>orderQty(o)>0&&!haDate(o.date)).length,payments:data.payments.filter(p=>haMerchPayment(p)&&!haDate(p.date)).length,expenses:data.expenses.filter(e=>haOperatingExpense(e)&&!haDate(e.date)).length};
}
// Compact view: four recent/selected periods, with complete detail retained below.
function haCompact(year,month,years){
 const all=year==="all"?years.slice().reverse().map(y=>({key:y,label:y+" 年",stats:haStats(y)})):haMonths.map(m=>({key:m,label:Number(m)+" 月",stats:haStats(year+"-"+m)}));
 let index=year==="all"?all.length-1:month!=="all"?all.findIndex(r=>r.key===month):all.findLastIndex(r=>r.stats.orders||r.stats.expenseCount||r.stats.receipts||r.stats.shipped);
 if(index<0)index=Math.min(3,all.length-1);
 const start=Math.max(0,Math.min(index-3,all.length-4)),visible=all.slice(start,start+4);
 const max=Math.max(1,...visible.map(r=>Math.abs(r.stats.profit??0)));
 const numCell=v=>v===null?"—":Math.round(v).toLocaleString("zh-TW");
 const body=visible.map(({key,label,stats:t})=>{const selected=year!=="all"&&month===key,bar=t.profit===null?"":'<span class="home-profit-bar '+(t.profit<0?"loss":"")+'" style="width:'+100*Math.abs(t.profit)/max+'%"></span>';
  return '<tr class="'+(selected?"selected":"")+'"><th scope="row">'+esc(label)+'</th><td>'+numCell(t.purchaseGross)+'</td><td>'+numCell(t.serviceRevenue+t.reinforceRevenue)+'</td><td class="home-profit-number '+haTone(t.profit)+'">'+numCell(t.profit)+'</td><td><div class="home-profit-track">'+bar+'</div></td></tr>'}).join("");
 return '<section class="card home-monthly"><div class="panel-head"><h2>'+(year==="all"?"年度利潤比較":"月份利潤比較")+'</h2><small>'+(year==="all"?"所有年份":year+" 年")+'</small></div><div class="home-month-scroll"><table class="home-month-table"><thead><tr><th scope="col">'+(year==="all"?"年度":"月份")+'</th><th scope="col">代購毛利</th><th scope="col">代收收入</th><th scope="col">營運利潤</th><th scope="col">利潤趨勢</th></tr></thead><tbody>'+body+'</tbody></table></div><small>金額為 NT$；運費代收代付不列入利潤。</small></section>';
}
function haPage(todoPanel=""){
 const years=haYears();
 const year=filters.hy==="all"||years.includes(filters.hy)?filters.hy:haDefaultYear();
 const month=year!=="all"&&haMonths.includes(filters.hm)?filters.hm:"all";
 const prefix=year==="all"?"":year+(month==="all"?"":"-"+month);
 const t=haStats(prefix);
 const period=year==="all"?"所有年份":year+" 年"+(month==="all"?" 全年":" "+Number(month)+" 月");
 const u=haUndated();
 const placeholder=(!t.orders&&!t.receipts&&!t.shipped&&!t.expenseCount)?'<div class="notice ha-empty">此期間尚無有效訂單、商品款收款、支出或出貨紀錄，可切換其他期間。</div>':"";
 return '<section class="ha-section"><div class="ha-head"><div class="ha-period-title"><h2>營運分析</h2><p class="muted">'+esc(period)+'</p></div><div class="ha-controls">'+haSelect("hy","年份",year,[["all","所有年份"],...years.map(y=>[y,y+" 年"])])+haSelect("hm","月份",month,[["all","全年"],...haMonths.map(m=>[m,Number(m)+" 月"])],year==="all")+'</div></div>'+
 haProfitCards(t,true)+
 '<div class="metrics ha-metrics">'+
 metric("商品款實收",money(t.receipts),"依實際收款日期，扣除退款")+
 metric("已開帳二補",money(t.secondary),"含賣家運費、代收費、加強包裝費、運回費及另下包材；非實收")+
 metric("有效訂單品項",t.orders.toLocaleString("zh-TW")+" 筆",t.qty.toLocaleString("zh-TW")+" 件・"+t.groups+" 個代購團務・"+t.receivingCount+" 個代收包裹")+
 '</div>'+placeholder+
 '<div class="home-insight-grid">'+haCompact(year,month,years)+todoPanel+'</div>'+
 ((u.orders||u.payments||u.expenses)?'<div class="notice ha-empty">未納入期間統計：'+u.orders+' 筆訂單、'+u.payments+' 筆商品款收款／退款、'+u.expenses+' 筆營運／包材支出缺少正確日期。</div>':"")+
 '<p class="ha-basis">收入、採購成本及已開帳代收／加強包裝／包材依原收單月份歸屬；包材採購及營運支出依登記日期，代墊結清不是支出。商品款實收依收款日期，寄件張數依實際寄件日期。利潤不包含運費代收代付；已開帳二補含代收、加強包裝及包材，不能再加進利潤。未扣除未登記的費用，並非實際平台撥款。</p>'+
 '<details class="card home-detail"><summary>完整'+(year==="all"?"年度":"月份")+'比較與統計</summary>'+haBreakdown(year,month,years)+'</details></section>';
}
