"use strict";
// One form response = one claimed transfer. Claims are not receipts until checked.
const rcInFlight=new Set();
const rcText=v=>String(v??"").trim();
function rcLegacyInfo(o){
 const read=label=>{const m=String(o.note||"").split(/\r?\n/).find(s=>s.startsWith(label));return m?m.slice(label.length).replace(/（未對帳）$/,"").trim():""};
 return {amountRaw:read("填單自述匯款金額："),last5:read("填單匯款末五碼："),stamp:read("表單回覆時間："),transferDate:"",bank:"",payerName:""};
}
function rcInfo(o){return o.formPayment?{...rcLegacyInfo(o),...o.formPayment}:rcLegacyInfo(o)}
function rcLegacyKey(o,info){
 // Older imports have no response ID. Use row + timestamp + buyer within the group.
 return "legacy:"+JSON.stringify([o.groupId,norm(o.nick),norm(o.lineName),o.sourceRow??"",info.stamp||"",o.sourceRow==null&&!info.stamp?o.id:""]);
}
function rcAmount(raw){
 try{const v=fiAmount(rcText(raw),"匯款金額");return Number.isSafeInteger(v)&&v>0?v:null}catch{return null}
}
function rcTransferDate(raw){
 if(!rcText(raw))return "";
 try{return fiDateValue(raw)}catch{return ""}
}
function rcClaims(orders=data.orders,payments=data.payments){
 const imports=orders.filter(o=>o.sourceType==="form-response"||o.sourceResponseKey);
 const legacy=new Set(imports.filter(o=>!o.sourceResponseKey).map(o=>rcLegacyKey(o,rcInfo(o))));
 const map=new Map();
 for(const o of imports){
  const info=rcInfo(o),oldKey=rcLegacyKey(o,info);
  // Bridge old imports when an extra product is imported from the same response later.
  const key=!o.sourceResponseKey||legacy.has(oldKey)?oldKey:"response:"+o.sourceResponseKey;
  if(!map.has(key))map.set(key,{key,items:[],info:{},conflict:false});
  const c=map.get(key);c.items.push(o);
  for(const k of ["amountRaw","last5","stamp","transferDate","bank","payerName"]){
   const v=rcText(info[k]);if(!v)continue;
   if(c.info[k]&&c.info[k]!==v&&(k!=="amountRaw"||rcAmount(c.info[k])!==rcAmount(v)))c.conflict=true;
   else c.info[k]=v;
  }
 }
 return [...map.values()].map(c=>{
  c.items.sort((a,b)=>num(a.sourceProductOrder)-num(b.sourceProductOrder)||a.id.localeCompare(b.id));
  const ids=new Set(c.items.map(o=>o.id));
  c.amount=rcAmount(c.info.amountRaw);
  c.expected=sum(c.items,first);
  c.linked=payments.filter(p=>p.formClaimKey===c.key);
  c.other=payments.filter(p=>ids.has(p.orderId)&&p.stage==="一補"&&p.formClaimKey!==c.key);
  c.recorded=sum(c.linked,p=>p.amount);
  c.confirmed=c.linked.length>0&&c.linked.every(p=>ids.has(p.orderId)&&p.stage==="一補"&&p.kind==="收款")&&c.recorded===c.amount;
  c.canUndo=c.linked.length>0&&c.linked.every(p=>ids.has(p.orderId)&&p.stage==="一補"&&p.kind==="收款")&&!c.other.some(p=>p.kind==="退款");
  c.block=c.conflict?"表單匯款資訊不一致":c.amount===null?"缺少有效匯款金額":c.linked.length?"收款紀錄不完整":c.other.length?"已有一補收款／退款，請人工核對":"";
  return c;
 }).sort((a,b)=>num(a.items[0].sourceRow)-num(b.items[0].sourceRow)||String(a.info.stamp||"").localeCompare(String(b.info.stamp||""))||a.items[0].nick.localeCompare(b.items[0].nick,"zh-Hant"));
}
function rcAllocate(c){
 let left=c.amount;const records=[];
 for(const o of c.items){
  const amount=Math.min(left,first(o));
  if(amount>0){records.push({orderId:o.id,amount});left-=amount}
 }
 if(left>0){
  // Keep overpayment visible as an over-receipt rather than dropping the excess.
  if(records.length)records[records.length-1].amount+=left;
  else records.push({orderId:c.items[0].id,amount:left});
 }
 return records;
}
function rcSyncReady(){return mode!=="cloud"||$("#syncLabel")?.textContent==="已同步"}
function rcRender(){
 const all=rcClaims();
 const cs=all.filter(c=>{
  const o=c.items[0];
  return (!filters.pg||o.groupId===filters.pg)&&matches(filters.pq,o.nick,o.lineName,groupName(o),...Object.values(c.info),...c.items.map(x=>x.title))&&(!filters.pc||filters.pc==="done"&&c.confirmed||filters.pc==="pending"&&!c.confirmed&&!c.block||filters.pc==="review"&&!c.confirmed&&!!c.block)
 });
 const groups=new Map();for(const c of cs){const id=c.items[0].groupId;if(!groups.has(id))groups.set(id,[]);groups.get(id).push(c)}
 const table=[...groups.values()].map(list=>{
  const g=list[0].items[0];
  return `<section class="ot-card rc-card"><div class="ot-group-head"><div><h3>${esc(groupName(g))}</h3><small>${list.length} 筆表單匯款 · ${list.filter(c=>c.confirmed).length} 筆已勾選</small></div></div><div class="ot-scroll" tabindex="0" aria-label="表單匯款對帳"><table class="ot-table rc-table"><thead><tr><th class="ot-frozen rc-check">已入帳</th><th class="ot-name">買家／LINE</th><th class="ot-amount ot-num">一補應收</th><th class="ot-amount ot-num">填單匯款</th><th>末五碼</th><th>匯款日期／時間</th><th>銀行／戶名</th><th>差額</th><th>對帳狀態</th></tr></thead><tbody>
  <tr class="ot-sum-row"><th class="ot-frozen" colspan="2">合計</th><td class="ot-num">${money(sum(list,c=>c.expected))}</td><td class="ot-num">${money(sum(list,c=>c.amount))}</td><td colspan="5">已勾選實收 ${money(sum(list.filter(c=>c.confirmed),c=>c.recorded))}</td></tr>
  ${list.map(c=>{
   const o=c.items[0],enabled=rcSyncReady()&&!rcInFlight.has(c.key)&&(c.confirmed?c.canUndo:!c.block);
   const diff=c.amount===null?null:c.amount-c.expected;
   const state=c.confirmed?badge("已確認","good"):c.block?badge(c.block,"warn"):badge("待對帳","neutral");
   return `<tr><td class="ot-frozen rc-check"><input type="checkbox" data-form-claim="${esc(c.key)}" aria-label="${esc(o.nick)} 確認入帳" ${c.confirmed?"checked":""} ${enabled?"":"disabled"}>${!c.confirmed&&c.linked.length&&c.canUndo?btn("撤銷","undo-form-claim",c.key):""}</td><td><strong>${esc(o.nick)}</strong>${o.lineName?`<small class="ot-line">${esc(o.lineName)}</small>`:""}<small class="ot-line">${c.items.length} 筆品項 · ${esc(c.info.stamp||("第 "+(o.sourceRow??"—")+" 列"))}</small>${btn("明細","buyer-lines",o.id)}</td><td class="ot-num">${money(c.expected)}</td><td class="ot-num">${c.amount===null?esc(c.info.amountRaw||"—"):money(c.amount)}</td><td class="rc-last5">${esc(c.info.last5||"—")}</td><td>${esc(c.info.transferDate||"—")}</td><td>${esc(c.info.bank||"—")}${c.info.payerName?`<small class="ot-line">${esc(c.info.payerName)}</small>`:""}</td><td class="ot-num ${diff!==null&&diff!==0?"negative":""}">${diff===null?"—":diff===0?"相符":(diff>0?"多 ":"少 ")+money(Math.abs(diff))}</td><td>${state}${c.confirmed&&c.linked[0]?.date?`<small class="ot-line">入帳日 ${esc(c.linked[0].date)}</small>`:""}${c.other.length?`<small class="ot-line">另有一補紀錄，請查看下方逐筆明細</small>`:""}</td></tr>`;
  }).join("")}</tbody></table></div></section>`;
 }).join("");
 return `<div class="overview-heading"><h2>表單匯款對帳</h2><span class="muted">${all.filter(c=>c.confirmed).length}／${all.length} 筆確認</span></div><p class="small-print ot-hint">核對銀行確實收到款項後，勾選「已入帳」。每筆表單回覆只計一次匯款金額；未勾選不會認列實收。缺少匯款日期時以勾選日記錄。</p><div class="ot-stack">${table||empty(all.length?"沒有符合條件的表單匯款":"尚無表單匯款。匯入時配對匯款金額及末五碼即可帶入。")}</div>`;
}
async function rcSet(key,checked){
 if(rcInFlight.has(key))return;
 const c=rcClaims().find(x=>x.key===key);
 if(!c)throw Error("找不到表單匯款，請重新整理");
 if(!rcSyncReady())throw Error("資料仍在同步，請稍後再試");
 if(checked&&c.confirmed)return;
 if(!checked&&!c.linked.length)return;
 if(checked&&c.block)throw Error(c.block);
 if(!checked&&!c.canUndo)throw Error("已有退款或收款紀錄異常，請先人工核對，避免帳目錯誤");
 if(!checked&&!confirm("確定取消這筆表單的對帳？只會移除這次勾選建立的收款紀錄。"))return;
 if(checked&&c.expected!==c.amount&&!confirm("填單金額 "+money(c.amount)+" 與一補應收 "+money(c.expected)+" 不同。確定銀行實際收到填單金額，並保留差額？"))return;
 if(checked&&c.items.length>400)throw Error("此筆包含過多品項，請使用人工收款。");
 rcInFlight.add(key);render();
 try{
  const now=new Date().toISOString();
  const allocations=checked?rcAllocate(c):[];
  const records=await Promise.all(allocations.map(async p=>{
   const id="formpay_"+await fiDigest(JSON.stringify([key,p.orderId]));
   return {id,orderId:p.orderId,amount:p.amount,stage:"一補",kind:"收款",date:rcTransferDate(c.info.transferDate)||today(),method:"銀行匯款",last5:c.info.last5||"",note:"表單匯款對帳"+(c.info.bank?"｜"+c.info.bank:"")+(c.info.payerName?"｜"+c.info.payerName:""),formClaimKey:key,createdAt:now,updatedAt:now};
  }));
  if(mode==="demo"){
   if(checked){const fresh=rcClaims().find(x=>x.key===key);if(!fresh||fresh.block||fresh.confirmed)throw Error("匯款狀態已變更，請重新確認");data.payments.push(...records)}
   else data.payments=data.payments.filter(p=>p.formClaimKey!==key);
   commitLocal();
  }else{
   if(mode!=="cloud"||!user)throw Error("尚未登入");
   await api.runTransaction(db,async tx=>{
    if(checked){
     // Read every candidate receipt document so repeated clicks cannot duplicate the transfer.
     const refs=await Promise.all(c.items.map(async o=>api.doc(db,"depot_payments","formpay_"+await fiDigest(JSON.stringify([key,o.id])))));
     const osRefs=c.items.map(o=>api.doc(db,"depot_orders",o.id));
     const snapshots=await Promise.all([...refs,...osRefs].map(r=>tx.get(r)));
     if(snapshots.slice(0,refs.length).some(d=>d.exists()))throw Error("此筆已存在表單收款紀錄，請重新整理");
     if(snapshots.slice(refs.length).some((d,i)=>!d.exists()||first(normalizeOrder(d.data()))!==first(c.items[i])))throw Error("訂單已變更，請重新核對");
     for(const p of records)tx.set(api.doc(db,"depot_payments",p.id),p);
    }else{
     const refs=c.linked.map(p=>api.doc(db,"depot_payments",p.id));
     const ds=await Promise.all(refs.map(r=>tx.get(r)));
     if(ds.some((d,i)=>!d.exists()||d.data().formClaimKey!==key||num(d.data().amount)!==num(c.linked[i].amount)))throw Error("收款紀錄已變更，請重新核對");
     for(const ref of refs)tx.delete(ref);
    }
   });
  }
  toast(checked?"已確認入帳 "+money(c.amount):"已取消此筆表單對帳");
 }finally{rcInFlight.delete(key);render()}
}
document.addEventListener("change",e=>{
 const el=e.target;if(!el.matches("[data-form-claim]"))return;
 const desired=el.checked;el.disabled=true;
 rcSet(el.dataset.formClaim,desired).catch(err=>toast(err.message,true)).finally(()=>render());
});
