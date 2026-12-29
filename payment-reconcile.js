"use strict";
// The ledger holds one record per real bank transfer / receipt, never one per product.
const rcInFlight=new Set(),rcDrafts=new Map();
const rpMethods=["銀行匯款","無卡匯款","賣貨便貨到付款","現金／面交","其他"];
const rcText=v=>String(v??"").trim();
const rpAmount=v=>{if(rcText(v)==="")return null;try{const n=fiAmount(rcText(v),"匯款金額");return Number.isSafeInteger(n)&&n>0?n:null}catch{return null}};
const rpMethod=v=>/無卡|無摺/.test(rcText(v))?"無卡匯款":rpMethods.includes(rcText(v))?rcText(v):"銀行匯款";
const rpBuyer=o=>data.orders.filter(x=>orderBuyerKey(x)===orderBuyerKey(o));
const rpPayFor=(items,ps=data.payments)=>{const ids=new Set(items.map(o=>o.id));return ps.filter(p=>paymentOrderIds(p).some(id=>ids.has(id)))};
const rpGap=(items,stage,ps=data.payments)=>sum(items,o=>gap(o,stage,ps));
const rpCarry=items=>sum(items,o=>carried(o));
const rpPaid=(items,stage,ps=data.payments)=>sum(items,o=>paid(o,stage,ps));
function rcLegacyInfo(o){
 const read=label=>{const m=String(o.note||"").split(/\r?\n/).find(s=>s.startsWith(label));return m?m.slice(label.length).replace(/（未對帳）$/,"").trim():""};
 return {amountRaw:read("填單自述匯款金額："),last5:read("填單匯款末五碼："),stamp:read("表單回覆時間："),transferDate:"",bank:"",payerName:"",method:""};
}
function rcInfo(o){return o.formPayment?{...rcLegacyInfo(o),...o.formPayment}:rcLegacyInfo(o)}
const rcLegacyKey=(o,info)=>"legacy:"+JSON.stringify([o.groupId,norm(o.nick),norm(o.lineName),o.sourceRow??"",info.stamp||"",o.sourceRow==null&&!info.stamp?o.id:""]);
function rcTransferDate(raw){if(!rcText(raw))return "";try{return fiDateValue(raw)}catch{return ""}}
function rcSyncReady(){return mode!=="cloud"||$("#syncLabel")?.textContent==="已同步"}
function rcClaims(orders=data.orders,payments=data.payments){
 const imports=orders.filter(o=>o.sourceType==="form-response"||o.sourceResponseKey);
 const legacy=new Set(imports.filter(o=>!o.sourceResponseKey).map(o=>rcLegacyKey(o,rcInfo(o))));
 const map=new Map();
 for(const o of imports){
  const info=rcInfo(o),oldKey=rcLegacyKey(o,info);
  const key=!o.sourceResponseKey||legacy.has(oldKey)?oldKey:"response:"+o.sourceResponseKey;
  if(!map.has(key))map.set(key,{key,items:[],info:{},conflict:false});
  const c=map.get(key);c.items.push(o);
  for(const k of ["amountRaw","last5","stamp","transferDate","bank","payerName","method"]){
   const v=rcText(info[k]);if(!v)continue;
   if(c.info[k]&&c.info[k]!==v&&(k!=="amountRaw"||rpAmount(c.info[k])!==rpAmount(v)))c.conflict=true;
   else c.info[k]=v;
  }
 }
 return [...map.values()].map(c=>{
  c.items.sort((a,b)=>num(a.sourceProductOrder)-num(b.sourceProductOrder)||a.id.localeCompare(b.id));
  const ids=new Set(c.items.map(o=>o.id));
  c.amount=rpAmount(c.info.amountRaw);
  c.expected=sum(c.items,first);
  c.linked=payments.filter(p=>p.formClaimKey===c.key);
  c.other=payments.filter(p=>paymentOrderIds(p).some(id=>ids.has(id))&&paymentStage(p)==="商品金額"&&p.formClaimKey!==c.key);
  c.recorded=sum(c.linked,p=>p.amount);
  c.carry=sum(c.linked,p=>p.carryAmount);
  const valid=c.linked.length>0&&c.linked.every(p=>paymentOrderIds(p).length&&paymentOrderIds(p).every(id=>ids.has(id))&&paymentStage(p)==="商品金額"&&p.kind==="收款");
  c.confirmed=valid&&(c.linked.length===1&&c.linked[0].scope==="buyer"||c.recorded===c.amount);
  c.canUndo=valid&&!c.other.some(p=>p.kind==="退款")&&!c.linked.some(p=>rpChangeReason(p));
  c.block=c.conflict?"表單匯款資訊不一致":c.linked.length?"收款紀錄不完整":c.other.length?"已有商品款收款／退款，請人工核對":"";
  return c;
 }).sort((a,b)=>num(a.items[0].sourceRow)-num(b.items[0].sourceRow)||String(a.info.stamp||"").localeCompare(String(b.info.stamp||""))||String(a.items[0].nick).localeCompare(String(b.items[0].nick),"zh-Hant"));
}
// Carry is kept on the real receipt document as a separate adjustment; internal attribution is not individual cash collection.
function rpAllocate(items,stage,kind,amount,method,ps=data.payments){
 const ordered=[...items].sort((a,b)=>num(a.sourceProductOrder)-num(b.sourceProductOrder)||a.id.localeCompare(b.id));
 if(!ordered.length)throw Error("找不到可對帳的訂單");
 const available=kind==="退款"?Math.max(0,rpPaid(ordered,stage,ps)):Math.max(0,rpGap(ordered,stage,ps));
 if(kind==="退款"&&amount>available)throw Error("退款不可超過此買家該階段實收餘額");
 const caps=ordered.map(o=>Math.max(0,kind==="退款"?paid(o,stage,ps):gap(o,stage,ps)));
 const allocation=Object.create(null),carryAllocation=Object.create(null);
 let remaining=amount;
 ordered.forEach((o,i)=>{const v=Math.min(remaining,caps[i]);if(v>0){allocation[o.id]=v;remaining-=v}});
 if(remaining>0){if(kind==="退款")throw Error("退款分配異常，請重新核對");const o=ordered.at(-1);allocation[o.id]=num(allocation[o.id])+remaining;}
 let carryAmount=stage==="商品金額"&&kind==="收款"&&method==="無卡匯款"?Math.max(0,available-amount):0;
 let tail=carryAmount;
 ordered.forEach((o,i)=>{const v=Math.min(tail,Math.max(0,caps[i]-num(allocation[o.id])));if(v>0){carryAllocation[o.id]=v;tail-=v}});
 if(tail>0)throw Error("尾款計算異常，請重新核對");
 return {available,allocation:{...allocation},carryAllocation:{...carryAllocation},carryAmount};
}
function rpChangeReason(p){
 if(!p||p.kind!=="收款")return "";
 const items=paymentOrderIds(p).map(id=>val(id,"orders")).filter(Boolean),related=rpPayFor(items).filter(x=>x.id!==p.id);
 if(related.some(x=>x.kind==="退款"&&paymentStage(x)===paymentStage(p)))return "已有相關退款，請先核對退款紀錄";
 if(num(p.carryAmount)>0&&items.some(o=>num(p.carryAllocation?.[o.id])>0&&(o.secondReady||paid(o,"二補")!==0)))return "尾款已併入正式二補，請先解除二補開帳並確認收款";
 return "";
}
function rpGuardChange(p){const reason=rpChangeReason(p);if(reason)throw Error(reason)}
function rcDraft(c){if(!rcDrafts.has(c.key))rcDrafts.set(c.key,{amount:c.amount??"",method:rpMethod(c.info.method)});return rcDrafts.get(c.key)}
function rpTailText(expected,amount,method){
 if(amount===null)return "請填實際匯款";
 const diff=expected-amount;
 if(diff===0)return "相符";
 return diff>0?(method==="無卡匯款"?"併二補 ":"商品款待收 ")+money(diff):"多收 "+money(-diff);
}
function rcRender(){
 const all=rcClaims(),cs=all.filter(c=>{
  const o=c.items[0];return (!filters.pg||o.groupId===filters.pg)&&matches(filters.pq,o.nick,o.lineName,groupName(o),...Object.values(c.info),...c.items.map(x=>x.title))&&(!filters.pc||filters.pc==="done"&&c.confirmed||filters.pc==="pending"&&!c.confirmed&&!c.block||filters.pc==="review"&&!c.confirmed&&!!c.block)
 });
 const groups=new Map();for(const c of cs){const id=c.items[0].groupId;if(!groups.has(id))groups.set(id,[]);groups.get(id).push(c)}
 const table=[...groups.values()].map(list=>{
  const g=list[0].items[0];
  return `<section class="ot-card rc-card"><div class="ot-group-head"><div><h3>${esc(groupName(g))}</h3><small>${list.length} 筆表單匯款 · ${list.filter(c=>c.confirmed).length} 筆已勾選</small></div><strong>已入帳 ${money(sum(list.filter(c=>c.confirmed),c=>c.recorded))}</strong></div><div class="ot-scroll" tabindex="0" aria-label="表單匯款對帳"><table class="ot-table rc-table"><thead><tr><th class="ot-frozen rc-check">已入帳</th><th class="ot-name">社群暱稱</th><th class="ot-num">商品金額</th><th class="ot-num">填單匯款</th><th class="ot-num">實收總額</th><th class="ot-name">付款方式</th><th>尾款併二補／差額</th><th>末五碼</th><th>匯款日期／戶名</th><th>對帳狀態</th></tr></thead><tbody>
  <tr class="ot-sum-row"><th class="ot-frozen" colspan="2">合計</th><td class="ot-num">${money(sum(list,c=>c.expected))}</td><td class="ot-num">${money(sum(list,c=>c.amount))}</td><td class="ot-num">${money(sum(list,c=>c.recorded))}</td><td></td><td>${money(sum(list,c=>c.carry))} 原併二補</td><td colspan="3"></td></tr>
  ${list.map(c=>{
   const o=c.items[0],d=rcDraft(c),editable=!c.confirmed&&!c.block&&!rcInFlight.has(c.key)&&rcSyncReady();
   const enabled=rcSyncReady()&&!rcInFlight.has(c.key)&&(c.confirmed?c.canUndo:!c.block);
   const state=c.confirmed?badge("已確認","good"):c.block?badge(c.block,"warn"):badge("待對帳","neutral");
   const method=c.confirmed?(c.linked[0]?.method||"銀行匯款"):d.method;
   const tail=c.confirmed?(c.carry>0?"原併二補 "+money(c.carry):rpTailText(c.expected,c.recorded,"銀行匯款")):rpTailText(c.expected,rpAmount(d.amount),method);
   return `<tr data-rc-row="${esc(c.key)}" data-expected="${c.expected}"><td class="ot-frozen rc-check"><input type="checkbox" data-form-claim="${esc(c.key)}" aria-label="${esc(o.nick)} 確認入帳" ${c.confirmed?"checked":""} ${enabled?"":"disabled"}>${!c.confirmed&&c.linked.length&&c.canUndo?btn("撤銷","undo-form-claim",c.key):""}</td><td><strong>${esc(o.nick)}</strong><small class="ot-line">${esc(c.info.stamp||("第 "+(o.sourceRow??"—")+" 列"))}</small></td><td class="ot-num">${money(c.expected)}</td><td class="ot-num">${c.amount===null?esc(c.info.amountRaw||"—"):money(c.amount)}</td><td class="ot-num">${c.confirmed?money(c.recorded):`<input class="rc-amount" type="number" min="1" step="1" inputmode="numeric" data-rc-amount aria-label="實際匯款總額" value="${esc(d.amount)}" ${editable?"":"disabled"}>`}</td><td>${c.confirmed?esc(method):`<select class="rc-method" data-rc-method aria-label="付款方式" ${editable?"":"disabled"}>${rpMethods.map(v=>`<option value="${esc(v)}" ${method===v?"selected":""}>${esc(v==="無卡匯款"?"無卡匯款（尾款併二補）":v)}</option>`).join("")}</select>`}</td><td data-rc-tail class="rc-tail">${esc(tail)}</td><td class="rc-last5">${esc(c.info.last5||"—")}</td><td>${esc(c.info.transferDate||"—")}${c.info.bank||c.info.payerName?`<small class="ot-line">${esc([c.info.bank,c.info.payerName].filter(Boolean).join("／"))}</small>`:""}</td><td>${state}${c.confirmed&&c.linked[0]?.date?`<small class="ot-line">入帳日 ${esc(c.linked[0].date)}</small>`:""}${c.confirmed&&!c.canUndo?`<small class="ot-line">請先核對退款／二補開帳</small>`:""}</td></tr>`;
  }).join("")}</tbody></table></div></section>`;
 }).join("");
 return `<div class="overview-heading"><h2>表單匯款對帳</h2><span class="muted">${all.filter(c=>c.confirmed).length}／${all.length} 筆確認</span></div><p class="small-print ot-hint">實收總額預填表單匯款金額，可直接調整。確認銀行入帳後勾選；無卡匯款不足的金額將併入二補。未勾選不計入實收。</p><div class="ot-stack">${table||empty(all.length?"沒有符合條件的表單匯款":"尚無表單匯款。可在下方買家總額手動收款。")}</div>`;
}
async function rcSet(key,checked){
 if(rcInFlight.has(key))return;
 const c=rcClaims().find(x=>x.key===key);
 if(!c)throw Error("找不到表單匯款，請重新整理");
 if(!rcSyncReady())throw Error("資料仍在同步，請稍後再試");
 if(checked&&c.confirmed||!checked&&!c.linked.length)return;
 if(checked&&c.block)throw Error(c.block);
 if(!checked&&!c.canUndo)throw Error("已有退款、正式二補或收款異常，請先人工核對");
 const d=rcDraft(c),amount=rpAmount(d.amount),method=d.method;
 if(checked&&amount===null)throw Error("請輸入正確的實收總額");
 if(!checked&&!confirm("確定取消這筆對帳？將移除該筆實收與相關尾款。"))return;
 const plan=checked?rpAllocate(c.items,"商品金額","收款",amount,method):null;
 if(checked&&(amount!==c.expected||amount!==c.amount)&&!confirm("確認實收 "+money(amount)+"；"+rpTailText(c.expected,amount,method)+"？"))return;
 if(checked&&c.items.length>400)throw Error("此筆包含過多品項，請使用人工收款。");
 rcInFlight.add(key);render();
 try{
  const now=new Date().toISOString(),id="formreceipt_"+await fiDigest(key);
  const record=checked?{id,scope:"buyer",orderIds:c.items.map(o=>o.id),groupId:c.items[0].groupId,buyerNick:c.items[0].nick,buyerLine:c.items[0].lineName||"",amount,stage:"商品金額",kind:"收款",date:rcTransferDate(c.info.transferDate)||today(),method,last5:c.info.last5||"",note:"表單匯款對帳"+(c.info.bank?"｜"+c.info.bank:"")+(c.info.payerName?"｜"+c.info.payerName:""),formClaimKey:key,declaredAmount:c.amount,allocation:plan.allocation,carryAllocation:plan.carryAllocation,carryAmount:plan.carryAmount,createdAt:now,updatedAt:now}:null;
  if(mode==="demo"){
   if(checked){const fresh=rcClaims().find(x=>x.key===key);if(!fresh||fresh.block||fresh.confirmed)throw Error("匯款狀態已變更，請重新確認");data.payments.push(record)}
   else data.payments=data.payments.filter(p=>p.formClaimKey!==key);
   commitLocal();
  }else{
   if(mode!=="cloud"||!user)throw Error("尚未登入");
   await api.runTransaction(db,async tx=>{
    if(checked){
     const ref=api.doc(db,"depot_payments",id);
     // Check both the new single-transfer ID and deterministic legacy per-item IDs.
     const legacyRefs=await Promise.all(c.items.map(async o=>api.doc(db,"depot_payments","formpay_"+await fiDigest(JSON.stringify([key,o.id])))));
     const refs=[ref,...legacyRefs],osRefs=c.items.map(o=>api.doc(db,"depot_orders",o.id));
     const snapshots=await Promise.all([...refs,...osRefs].map(r=>tx.get(r)));
     if(snapshots.slice(0,refs.length).some(d=>d.exists()))throw Error("此筆已存在表單收款紀錄，請重新整理");
     if(snapshots.slice(refs.length).some((d,i)=>!d.exists()||first(normalizeOrder(d.data()))!==first(c.items[i])||orderBuyerKey(normalizeOrder(d.data()))!==orderBuyerKey(c.items[i])))throw Error("訂單已變更，請重新核對");
     tx.set(ref,record);
    }else{
     const refs=c.linked.map(p=>api.doc(db,"depot_payments",p.id)),ds=await Promise.all(refs.map(r=>tx.get(r)));
     if(ds.some((d,i)=>!d.exists()||d.data().formClaimKey!==key||num(d.data().amount)!==num(c.linked[i].amount)))throw Error("收款紀錄已變更，請重新核對");
     for(const ref of refs)tx.delete(ref);
    }
   });
  }
  if(!checked)rcDrafts.delete(key);
  toast(checked?"已確認實收 "+money(amount)+(plan.carryAmount?"，尾款 "+money(plan.carryAmount)+" 併二補":""):"已取消對帳");
 }finally{rcInFlight.delete(key);render()}
}
document.addEventListener("input",e=>{
 const el=e.target;if(!el.matches("[data-rc-amount],[data-rc-method]"))return;
 const row=el.closest("[data-rc-row]"),d=rcDrafts.get(row.dataset.rcRow);if(!d)return;
 if(el.matches("[data-rc-amount]"))d.amount=el.value;else d.method=el.value;
 row.querySelector("[data-rc-tail]").textContent=rpTailText(num(row.dataset.expected),rpAmount(d.amount),d.method);
});
document.addEventListener("change",e=>{
 const el=e.target;
 if(el.matches("[data-rc-method]")){const row=el.closest("[data-rc-row]"),d=rcDrafts.get(row.dataset.rcRow);if(d){d.method=el.value;row.querySelector("[data-rc-tail]").textContent=rpTailText(num(row.dataset.expected),rpAmount(d.amount),d.method)}return}
 if(!el.matches("[data-form-claim]"))return;
 const desired=el.checked;el.disabled=true;
 rcSet(el.dataset.formClaim,desired).catch(err=>toast(err.message,true)).finally(()=>render());
});
// Buyer-level manual ledger, including legacy receipts. Existing real receipts are never rewritten on deployment.
function rpPaymentRows(items){
 const rows=new Map();
 for(const p of rpPayFor(items)){
  const key=p.formClaimKey?"claim:"+p.formClaimKey:"payment:"+p.id;
  if(!rows.has(key))rows.set(key,{p,records:[]});rows.get(key).records.push(p);
 }
 return [...rows.values()].sort((a,b)=>String(b.p.date||"").localeCompare(String(a.p.date||""))||String(b.p.createdAt||"").localeCompare(String(a.p.createdAt||"")));
}
function rpPaymentsPage(){
 const os=data.orders.filter(o=>(!filters.pg||o.groupId===filters.pg));
 const buyers=otBuyers(os).filter(b=>{
  const list=b.items,o=list[0],ps=rpPayFor(list);
  return matches(filters.pq,o.nick,o.lineName,groupName(o),...list.map(x=>x.title),...ps.map(x=>x.last5))&&(!filters.pstage||filters.pstage==="first"&&rpGap(list,"商品金額")>0||filters.pstage==="second"&&(rpGap(list,"二補")>0||list.some(x=>!x.secondReady&&carried(x)>0))||filters.pstage==="refund"&&(rpGap(list,"商品金額")<0||rpGap(list,"二補")<0)||filters.pstage==="paid"&&rpGap(list,"商品金額")===0&&rpGap(list,"二補")===0&&!list.some(x=>!x.secondReady&&carried(x)>0));
 });
 const groups=new Map();for(const b of buyers){const k=b.items[0].groupId;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(b)}
 const h=head("收款對帳","對帳商品款；賣貨便二補在出貨管理登記平台實際入帳，不影響寄件進度。",btn("＋ 新增收款／退款","payment","","primary"));
 const summary=`<div class="metrics">${metric("商品金額",money(sum(os,first)))}${metric("商品款實收",money(sum(os,o=>paid(o,"商品金額"))))}${metric("尾款併二補",money(sum(os,o=>carried(o))),"尚未開帳 "+money(sum(os.filter(o=>!o.secondReady),o=>carried(o))))}${metric("二補已開帳／實收",money(sum(os,o=>second(o))),"實收 "+money(sum(os,o=>paid(o,"二補"))))}${metric("實收淨額",money(sum(os,o=>paid(o,"商品金額")+paid(o,"二補"))),"扣除退款","positive")}</div>`;
 const f=`<div class="card filters">${filterInput("pq","搜尋","買家／品項／末五碼")}${filterSelect("pg","團務",listGroups())}${filterSelect("pc","表單對帳狀態",[["pending","待勾選"],["done","已確認"],["review","需人工核對"]])}</div>`;
 const ledgers=[...groups.values()].map(bs=>`<section class="ot-card"><div class="ot-group-head"><h3>${esc(groupName(bs[0].items[0]))}</h3><small>${bs.length} 位買家</small></div><div class="ot-scroll" tabindex="0"><table class="ot-table rp-table"><thead><tr><th class="ot-frozen ot-name">社群暱稱</th><th class="ot-num">商品金額</th><th class="ot-num">商品款實收</th><th class="ot-num">尾款併二補</th><th class="ot-num">二補金額</th><th>操作</th></tr></thead><tbody>${bs.map(b=>{
  const os=b.items,o=os[0],secondGap=rpGap(os,"二補");
  return `<tr><th class="ot-frozen ot-name">${otBuyerName(b)}</th><td class="ot-num">${money(sum(os,first))}</td><td class="ot-num">${money(rpPaid(os,"商品金額"))}</td><td class="ot-num">${money(rpCarry(os))}</td><td class="ot-num">${os.some(x=>x.secondReady)?money(sum(os,x=>second(x))):"未開帳"}${secondGap<0?`<small class="ot-line">待退 ${money(-secondGap)}</small>`:""}${sum(os.filter(x=>!x.secondReady),x=>carried(x))>0?`<small class="ot-line">待開帳尾款 ${money(sum(os.filter(x=>!x.secondReady),x=>carried(x)))}</small>`:""}</td><td><div class="ot-actions">${btn("收款","payment-for",o.id,"primary")}${btn("紀錄","buyer-receipts",o.id)}${btn("對帳單","statement",o.id)}</div></td></tr>`;
 }).join("")}</tbody></table></div></section>`).join("");
 return h+summary+f+rcRender()+`<div class="overview-heading" style="margin-top:22px"><h2>買家收款總表</h2></div><div class="card filters">${filterSelect("pstage","帳款狀態",[["first","商品款待收"],["second","賣貨便待入帳／尾款待併"],["refund","待退款"],["paid","已開帳款項付清"]])}</div><p class="small-print ot-hint">每人每個團務一列。新增收款直接輸入整筆實收總額，所有紀錄集中於「紀錄」。</p><div class="ot-stack">${ledgers||empty("沒有符合條件的買家")}</div>`;
}
function rpShowReceipts(id){
 const o=val(id,"orders");if(!o)return;const items=rpBuyer(o),rows=rpPaymentRows(items);
 showModal("收款紀錄｜"+o.nick,`<div class="notice">${esc(groupName(o))} · 商品款實收 ${money(rpPaid(items,"商品金額"))} · 二補實收 ${money(rpPaid(items,"二補"))}</div><div class="button-row" style="margin-bottom:10px">${btn("＋ 新增整筆收款","buyer-payment",o.id,"primary")}</div><div class="stack-list">${rows.map(({p,records})=>`<article class="item-card"><div class="item-title"><div><strong>${money(sum(records,x=>x.amount))}</strong><p class="muted">${esc(paymentStage(p))} · ${esc(p.kind)} · ${esc(p.date||"—")} · ${esc(p.method||"—")}${p.last5?" · "+esc(p.last5):""}</p></div>${p.formClaimKey?badge("表單對帳","good"):""}</div>${sum(records,x=>x.carryAmount)>0?`<div class="info-line"><span>原登記尾款併二補</span><strong>${money(sum(records,x=>x.carryAmount))}</strong></div>`:""}${p.note?`<p class="muted">${esc(p.note)}</p>`:""}<div class="item-actions">${p.formClaimKey?"請回表單收款總表取消勾選修正":btn("編輯","receipt-edit",p.id)+btn("刪除","receipt-delete",p.id)}</div></article>`).join("")||empty("尚無收款紀錄")}</div>`,()=>{});$("#saveModal").hidden=true;
}
function rpEditPayment(id,orderId=""){
 if(!data.orders.length){toast("請先建立訂單",true);return}
 if(!rcSyncReady()){toast("資料仍在同步，請稍後再試",true);return}
 const p=val(id,"payments")||{};
 if(p.formClaimKey){toast("表單收款請從表單對帳取消勾選修正",true);return}
 if(id)rpGuardChange(p);
 const reps=otBuyers(data.orders).map(b=>b.items[0]),origin=val(paymentOrderIds(p)[0]||orderId,"orders")||reps[0];
 const initial=reps.find(o=>orderBuyerKey(o)===orderBuyerKey(origin))||origin;
 const ps=data.payments.filter(x=>x.id!==p.id);
 const itemsOf=buyer=>id?paymentOrderIds(p).map(x=>val(x,"orders")).filter(Boolean):rpBuyer(buyer);
 const stage=id?paymentStage(p):"商品金額";
 const methods=rpMethods.map(v=>[v,v==="無卡匯款"?"無卡匯款（尾款併二補）":v]);
 showModal(id?"編輯整筆收款／退款":"新增整筆收款／退款",
  (id?`<div class="notice">${esc(initial.nick)} · ${esc(groupName(initial))}</div>`:select("buyer","買家／團務",initial.id,reps.map(o=>[o.id,o.nick+"｜"+groupName(o)+(reps.filter(x=>x.groupId===o.groupId&&norm(x.nick)===norm(o.nick)).length>1?"（"+(o.sourceRow?"表單列 "+o.sourceRow:"同名 "+(reps.indexOf(o)+1))+"）":"")])))+
  columns(select("stage","款項類型",stage,p.sfId?["二補"]:["商品金額","二補"]),select("kind","紀錄類型",p.kind||"收款",p.sfId?[p.kind||"收款"]:["收款","退款"]))+
  `<div id="rpBalance" class="notice"></div>`+
  columns(field("amount","實際收款總額（NT$）",p.amount??Math.max(0,rpGap(itemsOf(initial),stage,ps)),"number",{min:1,step:1,required:true}),field("date","入帳／退款日期",p.date||today(),"date",{required:true}))+
  columns(select("method","付款方式",p.method||"銀行匯款",p.sfId?["賣貨便貨到付款"]:methods),field("last5","末五碼／交易識別",p.last5||""))+area("note","對帳備註",p.note||""),
  async f=>{
   if(!rcSyncReady())throw Error("資料仍在同步");
   const buyer=id?initial:val(f.buyer,"orders");if(!buyer)throw Error("請選擇買家");
   const amount=rpAmount(f.amount);if(amount===null)throw Error("請輸入大於 0 的整數金額");
   if(id)rpGuardChange(p);
   if(p.sfId&&(f.stage!=="二補"||f.method!=="賣貨便貨到付款"||f.kind!==p.kind))throw Error("賣貨便入帳紀錄只能修正實際金額及日期。");
   const freshPs=data.payments.filter(x=>x.id!==p.id);
   let items=itemsOf(buyer);
   if(f.stage==="二補"&&f.kind==="收款"){items=items.filter(o=>o.secondReady);if(!id&&items.some(o=>o.sfId))throw Error("新版賣貨便二補請至出貨管理，對應寄件單登記實際入帳。");}
   if(!items.length)throw Error("此買家尚無可對帳的二補帳款");
   if(id&&p.scope!=="buyer"&&items.length!==1)throw Error("舊收款關聯異常");
   const plan=rpAllocate(items,f.stage,f.kind,amount,f.method,freshPs);
   if(f.kind==="收款"&&amount!==plan.available&&!confirm("確認實收 "+money(amount)+"；"+rpTailText(plan.available,amount,f.stage==="商品金額"?f.method:"銀行匯款")+"？"))throw Error("已取消");
   if(rpPayFor(items,freshPs).some(x=>paymentStage(x)===f.stage&&x.kind===f.kind&&num(x.amount)===amount&&x.date===f.date&&x.last5===f.last5)&&!confirm("已有相同金額、日期及末五碼紀錄，確定不是重複登記？"))throw Error("已取消重複登記");
   const record={...p,scope:"buyer",orderIds:items.map(o=>o.id),groupId:buyer.groupId,buyerNick:buyer.nick,buyerLine:buyer.lineName||"",stage:f.stage,kind:f.kind,amount,date:f.date,method:f.method,last5:f.last5||"",note:f.note||"",allocation:plan.allocation,carryAllocation:plan.carryAllocation,carryAmount:plan.carryAmount};
   delete record.orderId;await save("payments",record);toast("整筆收款紀錄已儲存"+(plan.carryAmount?"，尾款 "+money(plan.carryAmount)+" 併二補":""));
  });
 const amountEl=$("#f_amount"),stageEl=$("#f_stage"),kindEl=$("#f_kind"),methodEl=$("#f_method"),buyerEl=$("#f_buyer");
 const refresh=(reset=false)=>{
  const o=buyerEl?val(buyerEl.value,"orders")||initial:initial,ss=stageEl.value,k=kindEl.value;
  const items=ss==="二補"&&k==="收款"?itemsOf(o).filter(x=>x.secondReady):itemsOf(o);
  const outstanding=k==="退款"?Math.max(0,rpPaid(items,ss,ps)):Math.max(0,rpGap(items,ss,ps));
  if(reset&&!id)amountEl.value=outstanding||"";
  const n=rpAmount(amountEl.value);
  $("#rpBalance").textContent=(k==="退款"?"可退餘額 ":"目前待收 ")+money(outstanding)+(k==="收款"&&n!==null?"｜"+rpTailText(outstanding,n,ss==="商品金額"?methodEl.value:"銀行匯款"):"");
 };
 buyerEl?.addEventListener("change",()=>refresh(true));stageEl.addEventListener("change",()=>refresh(true));kindEl.addEventListener("change",()=>refresh(true));methodEl.addEventListener("change",()=>refresh());amountEl.addEventListener("input",()=>refresh());refresh();
}
