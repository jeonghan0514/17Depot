"use strict";
// Compact spreadsheet views. Orders remain stored as individual line items.
const orderBuyerKey=o=>JSON.stringify([o.groupId||"",norm(o.nick),norm(o.lineName)]);
const otQty=os=>({requested:sum(os,o=>o.qty),fulfilled:sum(os,orderQty)});
const otNumber=x=>Math.round(num(x)).toLocaleString("zh-TW");
const otQtyCell=q=>q.requested===q.fulfilled?otNumber(q.requested):`<span class="ot-qty-changed" title="成功購入／原訂數量">${otNumber(q.fulfilled)} / ${otNumber(q.requested)}</span>`;
const otAmt=x=>otNumber(x);
const otFirst=os=>sum(os,first);
const otSecond=os=>sum(os,o=>second(o));
const otPaid=(os,stage)=>sum(os,o=>paid(o,stage));
const otStageOpen=os=>os.some(o=>o.secondReady);
const otDate=o=>o.date||"";
function showBuyerLines(id){
 const o=val(id,"orders");if(!o)return;
 const items=data.orders.filter(x=>orderBuyerKey(x)===orderBuyerKey(o));
 showModal(o.nick+"｜商品明細",`<p class="muted">${esc(groupName(o))} · ${items.length} 筆品項</p><div class="button-row" style="margin-top:8px">${btn("登記買家總額收款","buyer-payment",o.id,"primary")}</div><div class="stack-list" style="margin-top:12px">${items.map(x=>`<article class="item-card"><strong>${esc(x.title)} × ${orderQty(x)}</strong><div class="item-meta"><span>商品金額 ${money(first(x))}</span><span>${esc(x.status)}</span></div><div class="button-row">${btn("編輯","buyer-edit",x.id)}${btn("刪除","buyer-delete",x.id)}</div></article>`).join("")}</div>`,()=>{});
 $("#saveModal").hidden=true;
}
function otGrouped(os){
 const groups=new Map();for(const o of os){const k=o.groupId||"";if(!groups.has(k))groups.set(k,[]);groups.get(k).push(o)}
 return [...groups.entries()].map(([id,items])=>({id,name:groupName(items[0]),region:orderCountry(items[0]),items})).sort((a,b)=>a.name.localeCompare(b.name,"zh-Hant"));
}
function otBuyers(os){
 const m=new Map();for(const o of os){const key=orderBuyerKey(o);if(!m.has(key))m.set(key,{key,nick:o.nick||"未填暱稱",line:o.lineName||"",items:[]});m.get(key).items.push(o)}
 const list=[...m.values()];
 const range=b=>{let a=b.items.map(o=>otDate(o)).filter(Boolean).sort();return {first:a[0]||"",last:a.at(-1)||""}};
 const firstSource=b=>Math.min(...b.items.filter(o=>o.sourceRow!==undefined&&o.sourceRow!==null&&Number.isFinite(+o.sourceRow)).map(o=>+o.sourceRow),Infinity);
 const sort=filters.osort||"form";
 list.sort((a,b)=>{
  if(sort==="name")return a.nick.localeCompare(b.nick,"zh-Hant")||a.line.localeCompare(b.line,"zh-Hant");
  if(sort==="newest")return range(b).last.localeCompare(range(a).last)||a.nick.localeCompare(b.nick,"zh-Hant");
  if(sort==="oldest")return range(a).first.localeCompare(range(b).first)||a.nick.localeCompare(b.nick,"zh-Hant");
  return firstSource(a)-firstSource(b)||range(a).first.localeCompare(range(b).first)||a.nick.localeCompare(b.nick,"zh-Hant");
 });
 for(const b of list)b.items.sort((a,c)=>(a.date||"").localeCompare(c.date||"")||String(a.title||"").localeCompare(String(c.title||""),"zh-Hant"));
 return list;
}
function otProducts(os){
 // Preserve the first observed product order as much as possible for imported form rows.
 const pos=o=>o.sourceProductOrder!==undefined&&o.sourceProductOrder!==null&&Number.isFinite(+o.sourceProductOrder)?+o.sourceProductOrder:Infinity;
 const ordered=[...os].sort((a,b)=>pos(a)-pos(b)||(num(a.sourceRow)||Infinity)-(num(b.sourceRow)||Infinity)||(a.createdAt||"").localeCompare(b.createdAt||"")||String(a.title||"").localeCompare(String(b.title||""),"zh-Hant"));
 const titles=new Map();
 for(const o of ordered){const t=String(o.title||"未命名商品").trim();if(!titles.has(t))titles.set(t,{key:t,label:t});}
 return [...titles.values()];
}
const otTitle=o=>String(o.title||"未命名商品").trim();
function otBuyerName(b){return `<div class="ot-buyer-name">${esc(b.nick)}</div>${b.line?`<small class="ot-line">${esc(b.line)}</small>`:""}`;}
function otStatus(items){
 const states=[...new Set(items.map(o=>o.status||"未設定"))];
 if(states.length===1)return badge(states[0],orderState(items[0]));
 return `<span class="badge neutral" title="${esc(states.join("、"))}">多種進度</span>`;
}
function otCell(value,cls=""){return `<td class="${cls}">${value}</td>`;}
function orderTableTools(os){
 const buyerCount=new Set(os.map(orderBuyerKey)).size;
 return `<div class="ot-toolbar"><strong class="ot-view-label">買家總表</strong><div class="ot-sort"><label for="ot-sort">排序</label><select id="ot-sort" data-filter="osort">${[["form","表單列序"],["newest","收單日（新 → 舊）"],["oldest","收單日（舊 → 新）"],["name","買家名稱"]].map(([v,l])=>`<option value="${v}" ${(filters.osort||"form")===v?"selected":""}>${esc(l)}</option>`).join("")}</select></div></div>
 <div class="overview-heading ot-overview"><h2>${buyerCount} 位買家 · ${os.length} 筆品項</h2><span class="muted">商品金額 ${money(sum(os,first))}</span></div>
 ${filters.buyerKey?`<div class="ot-filter-note">目前僅顯示此買家訂單 ${btn("查看全部買家","clear-buyer")}</div>`:""}${filters.batch?btn("取消批次篩選","clear-batch"):""}
 <p class="small-print ot-hint">每個團務分開顯示。金額皆為 NT$；數量若顯示「成功／原訂」代表已有部分缺貨或取消。合計依目前篩選條件計算。</p>`;
}
function renderOrderTables(os){
 if(!os.length)return empty("尚無符合條件的訂單");
 return `<div class="ot-stack">${otGrouped(os).map(g=>otPivot(g)).join("")}</div>`;
}
function otGroupHeading(g,buyers){
 return `<div class="ot-group-head"><div><h3>${esc(g.name)}</h3><small>${esc(g.region)} · ${buyers.length} 位買家 · ${g.items.length} 筆品項</small></div><strong>${money(otFirst(g.items))}</strong></div>`;
}
function otPivot(g){
 const buyers=otBuyers(g.items),products=otProducts(g.items);
 const header=`<tr><th class="ot-frozen ot-name">買家／LINE</th>${products.map(p=>`<th class="ot-product-head">${esc(p.label)}</th>`).join("")}<th class="ot-num">原訂合計</th><th class="ot-num ot-amount">商品金額</th><th class="ot-num ot-amount">商品款實收</th><th class="ot-num ot-amount">尾差併二補</th><th class="ot-num ot-amount">商品款待收</th><th class="ot-num ot-amount">二補應收</th><th class="ot-num ot-amount">二補實收</th><th class="ot-status">進度</th><th class="ot-action">操作</th></tr>`;
 const body=buyers.map(b=>`<tr><th scope="row" class="ot-frozen ot-name">${otBuyerName(b)}</th>${products.map(p=>{const q=otQty(b.items.filter(x=>otTitle(x)===p.key));return otCell(q.requested?otQtyCell(q):'<span class="ot-empty">—</span>',"ot-num ot-product")}).join("")}${otCell(otNumber(otQty(b.items).requested),"ot-num ot-total")}${otCell(otAmt(otFirst(b.items)),"ot-num ot-amount")}${otCell(otAmt(otPaid(b.items,"商品金額")),"ot-num ot-amount")}${otCell(otAmt(sum(b.items,o=>carried(o))),"ot-num ot-amount")}${otCell(otAmt(Math.max(0,sum(b.items,o=>gap(o,"商品金額")))),"ot-num ot-amount")}${otCell(otStageOpen(b.items)?otAmt(otSecond(b.items)):'<span class="ot-empty">未開帳</span>',"ot-num ot-amount")}${otCell(otAmt(otPaid(b.items,"二補")),"ot-num ot-amount")}${otCell(otStatus(b.items),"ot-status")}${otCell(btn("明細","buyer-lines",b.items[0].id),"ot-action")}</tr>`).join("");
 const foot=`<tr class="ot-sum-row"><th scope="row" class="ot-frozen ot-name">商品合計</th>${products.map(p=>otCell(otQtyCell(otQty(g.items.filter(o=>otTitle(o)===p.key))),"ot-num ot-product")).join("")}${otCell(otNumber(otQty(g.items).requested),"ot-num ot-total")}${otCell(otAmt(otFirst(g.items)),"ot-num ot-amount")}${otCell(otAmt(otPaid(g.items,"商品金額")),"ot-num ot-amount")}${otCell(otAmt(sum(g.items,o=>carried(o))),"ot-num ot-amount")}${otCell(otAmt(sum(buyers,b=>Math.max(0,sum(b.items,o=>gap(o,"商品金額"))))),"ot-num ot-amount")}${otCell(otStageOpen(g.items)?otAmt(otSecond(g.items)):"—","ot-num ot-amount")}${otCell(otAmt(otPaid(g.items,"二補")),"ot-num ot-amount")}<td colspan="2"></td></tr>`;
 return `<section class="ot-card">${otGroupHeading(g,buyers)}<div class="ot-scroll" tabindex="0" aria-label="${esc(g.name)} 買家總表"><table class="ot-table ot-pivot"><thead>${header}</thead><tbody>${foot}${body}</tbody></table></div></section>`;
}
// Preview matches the familiar form response layout, with no edit actions or side effects.
function formImportPreviewTable(os){
 if(!os.length)return empty("沒有可新增的訂單");
 const buyers=otBuyers(os),products=otProducts(os);
 const visible=buyers.slice(0,20);
 return `<p class="muted" style="margin-top:8px">以下顯示前 ${visible.length} 位買家；全批共 ${buyers.length} 位。</p><div class="ot-scroll ot-preview" tabindex="0"><table class="ot-table"><thead><tr><th class="ot-frozen ot-name">買家／LINE</th>${products.map(p=>`<th class="ot-product-head">${esc(p.label)}</th>`).join("")}<th class="ot-num ot-amount">商品金額合計</th></tr></thead><tbody><tr class="ot-sum-row"><th class="ot-frozen ot-name">全批合計</th>${products.map(p=>otCell(otQtyCell(otQty(os.filter(o=>otTitle(o)===p.key))),"ot-num")).join("")}<td class="ot-num">${otAmt(otFirst(os))}</td></tr>${visible.map(b=>`<tr><th class="ot-frozen ot-name" scope="row">${otBuyerName(b)}</th>${products.map(p=>{const q=otQty(b.items.filter(x=>otTitle(x)===p.key));return otCell(q.requested?otQtyCell(q):'<span class="ot-empty">—</span>',"ot-num")}).join("")}<td class="ot-num ot-amount">${otAmt(otFirst(b.items))}</td></tr>`).join("")}</tbody></table></div>`;
}
