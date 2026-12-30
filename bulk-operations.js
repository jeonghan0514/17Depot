"use strict";
// Sales releases and transport batches are different concepts: one group may ship in multiple releases.
const boRound=o=>String(o.saleRound||"").trim();
const boShipDate=o=>String(o.sellerShipDate||"").trim();
const boRoundOptions=os=>[["__none","未設定販售批次"],...[...new Set(os.map(boRound).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"zh-Hant")).map(x=>[x,x])];
const boRoundMatch=(o,v)=>!v||(v==="__none"?!boRound(o):boRound(o)===v);
const boReleaseLabel=o=>[boRound(o),boShipDate(o)].filter(Boolean).join(" · ")||"未設定";
const boReleaseSummary=os=>[...new Set(os.filter(o=>boRound(o)||boShipDate(o)).map(boReleaseLabel))].join("／");
const boDateValid=v=>!v||/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(new Date(v+"T00:00:00Z").getTime());
const boOption=(v,l,selected="")=>`<option value="${esc(v)}" ${String(v)===String(selected)?"selected":""}>${esc(l)}</option>`;
const boSelect=(id,label,options,selected="")=>`<div class="form-group"><label for="${id}">${esc(label)}</label><select id="${id}">${options.map(([v,l])=>boOption(v,l,selected)).join("")}</select></div>`;
function boBatchReason(o,b){
 if(!b||b.status==="已確認")return "運回批次已確認";
 if(o.secondReady||paid(o,"二補")!==0)return "已開立或已有二補紀錄";
 if(o.batchId&&o.batchId!==b.id)return "已在其他運回批次";
 if(o.batchId===b.id)return ""; // Allow removing an inactive item from a draft.
 if(orderQty(o)<=0)return "取消／缺貨";
 if(orderCountry(o)!==countryOf(b))return "代購地區不同";
 if(["已寄件","已取貨／完成"].includes(o.status))return "已完成出貨";
 return "";
}
function boSame(a,b,k){return String(a[k]??"")===String(b[k]??"")}
function boValidateChange(change,latest,b){
 const old=change.original,p=change.patch;
 if(!latest||latest.groupId!==old.groupId)throw Error("訂單或所屬團務已變更，請重新開啟清單");
 if(b){
  if(!boSame(old,latest,"batchId")||!boSame(old,latest,"weight"))throw Error("運回分配或重量已變更，請重新核對");
  const reason=boBatchReason(latest,b);if(reason)throw Error("無法修改「"+latest.nick+"／"+latest.title+"」："+reason);
  if(p.batchId!==undefined&&p.batchId!==""&&p.batchId!==b.id)throw Error("運回批次不符");
 }else{
  for(const k of Object.keys(p))if(!boSame(old,latest,k))throw Error("販售資料已變更，請重新開啟清單");
 }
}
async function boCommitChanges(changes,batchId=""){
 if(!changes.length)return 0;
 if(!rcSyncReady())throw Error("資料同步中，請稍後再試");
 const batch=batchId?val(batchId,"batches"):null;
 if(batchId&&(!batch||batch.status==="已確認"))throw Error("此運回批次不存在或已確認");
 // Validate every item against the current snapshot before writing.
 for(const c of changes)boValidateChange(c,val(c.id,"orders"),batch);
 const now=new Date().toISOString();
 if(mode==="demo"){
  const map=new Map(changes.map(c=>[c.id,c.patch]));
  data.orders=data.orders.map(o=>map.has(o.id)?{...o,...map.get(o.id),updatedAt:now}:o);
  commitLocal();render();return changes.length;
 }
 if(mode!=="cloud"||!user)throw Error("尚未登入");
 // Up to 350 writes per transaction. Each chunk preserves unrelated fields and checks current batch lock.
 let done=0;
 for(let i=0;i<changes.length;i+=350){
  const chunk=changes.slice(i,i+350);
  try{
   await api.runTransaction(db,async tx=>{
    const refs=chunk.map(c=>api.doc(db,"depot_orders",c.id));
    const br=batchId?api.doc(db,"depot_batches",batchId):null;
    const snaps=await Promise.all([...refs,...(br?[br]:[])].map(r=>tx.get(r)));
    const b=br&&snaps.at(-1).exists()?{...snaps.at(-1).data(),id:batchId}:null;
    if(br&&(!b||b.status==="已確認"))throw Error("運回批次已確認或不存在");
    for(let j=0;j<chunk.length;j++){
     const latest=snaps[j].exists()?normalizeOrder({...snaps[j].data(),id:chunk[j].id}):null;
     boValidateChange(chunk[j],latest,b);
    }
    for(let j=0;j<chunk.length;j++)tx.update(refs[j],{...chunk[j].patch,updatedAt:now});
   });
   done+=chunk.length;
  }catch(e){throw Error((done?`已儲存 ${done}／${changes.length} 筆；請關閉視窗重新核對剩餘訂單。\n`:"")+(e.message||"更新失敗"))}
 }
 return done;
}
function boRowInfo(o){
 return `<td><strong>${esc(o.nick||"未填暱稱")}</strong></td><td>${esc(o.title||"未命名商品")}</td><td class="ot-num">${orderQty(o)}</td><td>${esc(boRound(o)||"—")}</td><td>${esc(boShipDate(o)||val(o.groupId,"groups")?.eta||"—")}${!boShipDate(o)&&val(o.groupId,"groups")?.eta?`<small class="ot-line">團務預設</small>`:""}</td>`;
}
function boTableHeader(extra=""){
 return `<thead><tr><th class="ot-frozen">勾選</th><th>社群暱稱</th><th>商品</th><th class="ot-num">數量</th><th>販售批次</th><th>預計出貨日期</th>${extra}</tr></thead>`;
}
function showBatchManager(batchId="",groupId="",preselected=[]){
 if(!rcSyncReady())throw Error("資料同步中，請稍後再試");
 const group=val(groupId,"groups");
 const drafts=byNewest(data.batches.filter(b=>b.status!=="已確認"&&(!group||countryOf(b)===countryOf(group))));
 if(batchId&&!drafts.some(b=>b.id===batchId))throw Error("已確認批次不可修改分配，請先解除確認");
 if(!drafts.length){
  showModal("加入運回",`<div class="notice">目前沒有可加入的草稿運回批次。請先建立運回批次，再整團勾選訂單。</div><button class="btn primary" type="button" id="boNewBatch">＋ 新增運回</button>`,null);
  $("#saveModal").hidden=true;$("#boNewBatch").onclick=()=>{closeModal();editBatch("",groupId)};return;
 }
 const snapshot=data.orders.map(o=>({...o}));
 let target=batchId||drafts[0].id,selected=new Set(),weights=new Map(),initial=new Set(),list=[];
 const reset=()=>{initial=new Set(snapshot.filter(o=>o.batchId===target).map(o=>o.id));selected=new Set(initial);weights.clear()};
 reset();
 for(const id of preselected){const o=snapshot.find(o=>o.id===id);if(o&&!boBatchReason(o,val(target,"batches")))selected.add(id)}
 const groupOptions=[["","全部團務"],...listGroups()];
 const releaseOptions=[["","全部販售批次"],...boRoundOptions(snapshot)];
 showModal("批次加入／移出運回",
 `<div class="notice">選擇團務與販售批次後，可一鍵全選。已在其他運回批次、已正式開立二補或已確認的批次不會被覆蓋。代購整箱分攤不需秤個別商品；代收包裹請切換逐筆訂單並填實際重量。</div>
 <div class="form-row">${boSelect("boTarget","運回批次",drafts.map(b=>[b.id,countryOf(b)+"｜"+b.name]),target)}${boSelect("boGroup","團務",groupOptions,groupId)}</div>
 <div class="form-row">${boSelect("boRound","販售批次",releaseOptions)}${boSelect("boView","顯示", [["eligible","可加入／已在本批"],["assigned","僅顯示已勾選"],["all","全部訂單"]],"eligible")}</div>
 <div class="form-row">${boSelect("boPickMode","勾選方式",[["products","按商品整批選擇"],["orders","逐筆訂單調整"]],(val(target,"batches")?.method==="weight"||val(groupId,"groups")?.receivingGroup)?"orders":"products")}<div class="form-group"><label for="boSearch">搜尋買家／商品</label><input type="search" id="boSearch" placeholder="可留空，整團勾選"></div></div>
 <div class="bo-controls"><button type="button" class="btn primary" id="boSelectAll">全選目前篩選</button><button type="button" class="btn secondary" id="boUnselectAll">取消目前篩選</button><span id="boCount" class="muted" role="status"></span></div><div id="boContents" class="notice bo-contents" aria-live="polite"></div>
 <div class="ot-scroll bo-table-wrap" id="boTable"></div><p class="small-print">取消已在本批的勾選，儲存時會移出；其他團務的既有分配會保留。</p>`,
 async()=>{
  const b=val(target,"batches");if(!b||b.status==="已確認")throw Error("此批次已確認或不存在");
  const changes=[];
  for(const o of snapshot){
   const was=initial.has(o.id),now=selected.has(o.id),p={};
   if(was!==now)p.batchId=now?target:"";
   if((b.method==="weight"||prIs(o)||prUnopened(o)&&num(b.volumetricFee)>0)&&now&&weights.has(o.id)&&String(weights.get(o.id))!==String(o.weight??"")){
    const w=weights.get(o.id);if(w!==""&&(!Number.isFinite(Number(w))||Number(w)<0))throw Error("重量不可為負數或無效數值");
    p.weight=w===""?"":Number(w);
   }
   if(Object.keys(p).length)changes.push({id:o.id,original:o,patch:p});
  }
  if(!changes.length){toast("沒有分配變更");return}
  const add=changes.filter(c=>c.patch.batchId===target).length,remove=changes.filter(c=>c.patch.batchId==="").length;
  if(!confirm(`確認更新「${b.name}」？新增 ${add} 筆、移出 ${remove} 筆，共更新 ${changes.length} 筆訂單。`))throw Error("已取消");
  const n=await boCommitChanges(changes,target);toast("已更新 "+n+" 筆運回分配");
 });
 $("#saveModal").textContent="儲存分配";
 const count=()=>{
  const add=[...selected].filter(id=>!initial.has(id)).length,rm=[...initial].filter(id=>!selected.has(id)).length;
  $("#boCount").textContent=`本批 ${selected.size} 筆｜新增 ${add}・移出 ${rm}`;const ps=bsProducts(snapshot.filter(o=>selected.has(o.id)),val(target,"batches")||{});$("#boContents").textContent=ps.length?`運回內容物：${ps.length} 種、${sum(ps,p=>p.qty)} 件｜${ps.map(p=>p.title+" × "+p.qty).join("；")}`:"尚未勾選運回內容物";
 };
 const draw=()=>{
  const b=val(target,"batches"),g=$("#boGroup").value,r=$("#boRound").value,q=$("#boSearch").value,v=$("#boView").value;
  list=snapshot.filter(o=>(!g||o.groupId===g)&&boRoundMatch(o,r)&&matches(q,o.nick,o.title,groupName(o),boRound(o))&&(v==="all"||v==="assigned"&&selected.has(o.id)||v==="eligible"&&(!boBatchReason(o,b)||initial.has(o.id))));
  const root=$("#boTable");
  if($("#boPickMode").value==="products"){
   const products=bsProducts(list,b);
   root.innerHTML=products.length?`<table class="ot-table bo-table"><thead><tr><th class="ot-frozen">勾選</th><th>團務</th><th>運回商品</th><th class="ot-num">可選份數</th><th class="ot-num">目前勾選</th><th class="ot-num">買家品項</th></tr></thead><tbody>${products.map((p,i)=>{
    const eligible=p.items.filter(o=>!boBatchReason(o,b)),chosen=p.items.filter(o=>selected.has(o.id)),checked=eligible.length>0&&eligible.every(o=>selected.has(o.id));
    return `<tr><td class="ot-frozen bo-check"><input type="checkbox" data-bo-product="${i}" aria-label="整批選擇 ${esc(p.title)}" ${checked?"checked":""} ${eligible.length?"":"disabled"}></td><td>${esc(p.group)}</td><td><strong>${esc(p.title)}</strong></td><td class="ot-num">${sum(eligible,orderQty)}</td><td class="ot-num">${sum(chosen,orderQty)}</td><td class="ot-num">${eligible.length}${eligible.length<p.items.length?` <small class="ot-line">另 ${p.items.length-eligible.length} 筆不可修改</small>`:""}</td></tr>`;
   }).join("")}</tbody></table>`:empty("沒有符合條件的運回商品");
   root.querySelectorAll("[data-bo-product]").forEach(el=>{
    const p=products[Number(el.dataset.boProduct)],eligible=p.items.filter(o=>!boBatchReason(o,b));
    el.indeterminate=eligible.some(o=>selected.has(o.id))&&!eligible.every(o=>selected.has(o.id));
    el.onchange=()=>{for(const o of eligible)if(el.checked)selected.add(o.id);else selected.delete(o.id);draw()};
   });
   count();return;
  }
  root.innerHTML=list.length?`<table class="ot-table bo-table">${boTableHeader("<th>團務</th>"+((b?.method==="weight"||list.some(o=>prIs(o)||prUnopened(o)&&num(b.volumetricFee)>0))?"<th>原包裹實重 kg</th>":"")+"<th>目前運回</th>")}<tbody>${list.map(o=>{
   const blocked=boBatchReason(o,b),checked=selected.has(o.id),w=weights.has(o.id)?weights.get(o.id):o.weight??"";
   return `<tr><td class="ot-frozen bo-check"><input type="checkbox" data-bo-id="${esc(o.id)}" aria-label="選擇 ${esc(o.nick)} ${esc(o.title)}" ${checked?"checked":""} ${blocked?"disabled":""}></td>${boRowInfo(o)}<td>${esc(groupName(o))}</td>${(b?.method==="weight"||prIs(o)||prUnopened(o)&&num(b.volumetricFee)>0)?`<td><input data-bo-weight="${esc(o.id)}" class="bo-weight" type="number" min="0" step="0.001" inputmode="decimal" aria-label="重量 kg" value="${esc(w)}" ${blocked||!checked?"disabled":""}></td>`:list.some(o=>prIs(o)||prUnopened(o)&&num(b.volumetricFee)>0)?"<td>—</td>":""}<td>${esc(blocked|| (o.batchId?batchName(o):"未分配"))}</td></tr>`;
  }).join("")}</tbody></table>`:empty("沒有符合篩選的訂單");
  root.querySelectorAll("[data-bo-id]").forEach(el=>el.onchange=()=>{if(el.checked)selected.add(el.dataset.boId);else selected.delete(el.dataset.boId);const row=el.closest("tr");const w=row.querySelector("[data-bo-weight]");if(w)w.disabled=!el.checked;count()});
  root.querySelectorAll("[data-bo-weight]").forEach(el=>el.oninput=()=>weights.set(el.dataset.boWeight,el.value));
  count();
 };
 $("#boTarget").onchange=()=>{const next=$("#boTarget").value;if(next===target)return;if((weights.size||[...selected].some(id=>!initial.has(id))||[...initial].some(id=>!selected.has(id)))&&!confirm("切換運回批次會放棄未儲存的分配變更，確定切換？")){$("#boTarget").value=target;return}target=next;reset();$("#boPickMode").value=(val(target,"batches")?.method==="weight"||val(groupId,"groups")?.receivingGroup)?"orders":"products";draw()};
 $("#boGroup").onchange=()=>{const g=$("#boGroup").value,opts=[["","全部販售批次"],...boRoundOptions(snapshot.filter(o=>!g||o.groupId===g))];$("#boRound").innerHTML=opts.map(([v,l])=>boOption(v,l)).join("");draw()};
 $("#boRound").onchange=draw;$("#boView").onchange=draw;$("#boPickMode").onchange=draw;$("#boSearch").oninput=draw;
 $("#boSelectAll").onclick=()=>{const b=val(target,"batches");for(const o of list)if(!boBatchReason(o,b))selected.add(o.id);draw()};
 $("#boUnselectAll").onclick=()=>{const b=val(target,"batches");for(const o of list)if(!boBatchReason(o,b))selected.delete(o.id);draw()};
 if(groupId){const opts=[["","全部販售批次"],...boRoundOptions(snapshot.filter(o=>o.groupId===groupId))];$("#boRound").innerHTML=opts.map(([v,l])=>boOption(v,l)).join("")}
 draw();
}
function showSaleRoundManager(groupId){
 const g=val(groupId,"groups");if(!g)throw Error("找不到團務");
 if(!rcSyncReady())throw Error("資料同步中，請稍後再試");
 const snapshot=data.orders.filter(o=>o.groupId===groupId).map(o=>({...o}));
 const selected=new Set();let list=[];
 const suggestions=[...new Set(["一販","二販","三販",...snapshot.map(boRound).filter(Boolean)])];
 showModal("販售批次／預計出貨｜"+g.name,
 `<div class="notice">不同販售批次可以有不同的賣家預計出貨日期。勾選整團或特定商品後，批次修改。留空的欄位不變更；若需清除既有設定，請選擇清除選項。</div>
 <div class="form-row">${boSelect("boSaleFilter","目前販售批次",[["","全部販售批次"],...boRoundOptions(snapshot)])}<div class="form-group"><label for="boSaleSearch">搜尋買家／商品</label><input id="boSaleSearch" type="search" placeholder="例：特典、小卡"></div></div>
 <div class="bo-controls"><button type="button" class="btn primary" id="boSaleAll">全選目前篩選</button><button type="button" class="btn secondary" id="boSaleNone">取消目前篩選</button><span id="boSaleCount" class="muted" role="status"></span></div>
 <div class="ot-scroll bo-table-wrap" id="boSaleTable"></div>
 <div class="field-section">套用到勾選訂單</div><div class="form-row">${field("saleRound","販售批次","","text",{list:"bo-rounds",placeholder:"例如：一販／二販／三販"})}${field("sellerShipDate","賣家預計出貨日期","","date")}</div>
 <datalist id="bo-rounds">${suggestions.map(s=>`<option value="${esc(s)}"></option>`).join("")}</datalist>
 <div class="button-row">${checkbox("clearRound","清除販售批次")}${checkbox("clearShipDate","清除個別出貨日期")}</div>
 <p class="small-print">未設定個別預計出貨日時，沿用團務預設日期；販售資料和實際運回批次分開管理。</p>`,
 async f=>{
  if(!selected.size)throw Error("請先勾選至少一筆訂單");
  const r=String(f.saleRound||"").trim(),d=String(f.sellerShipDate||"").trim();
  if(r.length>100)throw Error("販售批次名稱過長");
  if(!boDateValid(d))throw Error("出貨日期格式不正確");
  const patch={};if(f.clearRound==="on")patch.saleRound="";else if(r)patch.saleRound=r;
  if(f.clearShipDate==="on")patch.sellerShipDate="";else if(d)patch.sellerShipDate=d;
  if(!Object.keys(patch).length)throw Error("請填寫要修改的販售批次或日期");
  const changes=snapshot.filter(o=>selected.has(o.id)&&Object.keys(patch).some(k=>!boSame(o,patch,k))).map(o=>({id:o.id,original:o,patch:{...patch}}));
  if(!changes.length){toast("沒有販售資料變更");return}
  if(!confirm("將販售批次／預計出貨日期套用到 "+changes.length+" 筆訂單？"))throw Error("已取消");
  const n=await boCommitChanges(changes);toast("已更新 "+n+" 筆販售資料");
 });
 $("#saveModal").textContent="套用到勾選訂單";
 const count=()=>$("#boSaleCount").textContent="已勾選 "+selected.size+"／"+snapshot.length+" 筆";
 const draw=()=>{
  const q=$("#boSaleSearch").value,r=$("#boSaleFilter").value;list=snapshot.filter(o=>boRoundMatch(o,r)&&matches(q,o.nick,o.title,boRound(o)));
  const root=$("#boSaleTable");root.innerHTML=list.length?`<table class="ot-table bo-table">${boTableHeader("<th>運回批次</th>")}<tbody>${list.map(o=>`<tr><td class="ot-frozen bo-check"><input type="checkbox" data-bo-sale-id="${esc(o.id)}" aria-label="選擇 ${esc(o.nick)} ${esc(o.title)}" ${selected.has(o.id)?"checked":""}></td>${boRowInfo(o)}<td>${esc(o.batchId?batchName(o):"未分配")}</td></tr>`).join("")}</tbody></table>`:empty("沒有符合條件的訂單");
  root.querySelectorAll("[data-bo-sale-id]").forEach(el=>el.onchange=()=>{if(el.checked)selected.add(el.dataset.boSaleId);else selected.delete(el.dataset.boSaleId);count()});count();
 };
 $("#boSaleFilter").onchange=draw;$("#boSaleSearch").oninput=draw;$("#boSaleAll").onclick=()=>{for(const o of list)selected.add(o.id);draw()};$("#boSaleNone").onclick=()=>{for(const o of list)selected.delete(o.id);draw()};draw();
}

// Group purchase cost: calculate once, allocate exact whole TWD totals to the
// current fulfilled order lines, without touching sales, receipts or shipping.
const gcScope=(groupId,round="")=>poOrders().filter(o=>o.groupId===groupId&&orderQty(o)>0&&boRoundMatch(o,round));
// Seller-to-warehouse freight is passed through separately from merchandise cost.
const gcSellerShipping=o=>!prIs(o)&&orderQty(o)>0?Math.max(0,num(o.sellerShippingFee)):0;
const gcSellerShippingCost=o=>!prIs(o)&&orderQty(o)>0?Math.max(0,num(o.sellerShippingCost)):0;
const gcSellerShippingBooked=o=>!prIs(o)&&o.secondReady&&orderQty(o)>0?Math.max(0,num(o.sfSellerShipping??(!o.sfId?o.sellerShippingFee:0))):0;
const gcSellerShippingDisplay=o=>o.secondReady?gcSellerShippingBooked(o):gcSellerShipping(o);
const gcGroupKey=o=>JSON.stringify([String(o.title||"").trim(),boRound(o)]);
function gcProducts(os){
 const m=new Map();
 for(const o of os){const k=gcGroupKey(o);if(!m.has(k))m.set(k,{key:k,title:o.title||"未命名商品",round:boRound(o),rows:[]});m.get(k).rows.push(o)}
 return [...m.values()].sort((a,b)=>a.title.localeCompare(b.title,"zh-Hant")||a.round.localeCompare(b.round,"zh-Hant"));
}
function gcSummary(os){
 const active=os.filter(o=>orderQty(o)>0),known=active.filter(haCostKnown);
 return {cost:sum(known,purchaseCost),missing:active.length-known.length,qty:sum(active,orderQty),count:active.length,sales:sum(active,first),shippingCost:sum(active,gcSellerShippingCost),shippingCharge:sum(active,gcSellerShippingDisplay)};
}
function gcMoneyLabel(os){
 const s=gcSummary(os);
 return s.count?money(s.cost)+(s.missing?"（尚缺 "+s.missing+" 筆）":"（已登記）"):"尚無訂單";
}
function gcNonnegative(value,label){
 if(value===""||value===null||value===undefined||!Number.isFinite(Number(value))||Number(value)<0)throw Error("請輸入有效的"+label);
 return Number(value);
}
function gcRate(currency,raw){
 if(!validCurrency(currency))throw Error("請選擇採購幣別");
 const r=currency==="TWD"?1:gcNonnegative(raw,"採購匯率");
 if(!(r>0))throw Error("採購匯率必須大於 0");
 return r;
}
function gcAllocate(os,total,basis="value"){
 if(!os.length)throw Error("目前沒有可登記成本的訂單");
 if(!Number.isSafeInteger(total)||total<0||total>1e12)throw Error("採購成本須為合理的非負整元金額");
 if(os.some(o=>!Number.isSafeInteger(orderQty(o))||orderQty(o)<=0))throw Error("訂單有效數量有誤，請先核對");
 const weights=os.map(o=>basis==="qty"?orderQty(o):Math.max(0,num(o.firstPrice)*orderQty(o)));
 if(!weights.some(w=>w>0))weights.splice(0,weights.length,...os.map(orderQty));
 const denom=sum(weights,w=>w);
 if(!Number.isFinite(denom)||denom<=0)throw Error("商品分攤基礎不正確");
 const items=os.map((o,i)=>{const raw=total*weights[i]/denom,n=Math.floor(raw);return {id:o.id,n,frac:raw-n}});
 let left=total-sum(items,i=>i.n);
 if(left<0||left>items.length)throw Error("分攤精度異常，請核對成本金額");
 items.sort((a,b)=>b.frac-a.frac||String(a.id).localeCompare(String(b.id)));
 for(let i=0;i<left;i++)items[i].n++;
 return new Map(items.map(i=>[i.id,i.n]));
}
function gcPlan(os,config){
 if(!os.length)throw Error("目前沒有可登記成本的訂單");
 const currency=config.currency,rate=gcRate(currency,config.rate),patches=new Map();
 const payer=String(config.payer||"").trim();
 const merge=(o,patch)=>patches.set(o.id,{...patches.get(o.id),...patch,...(payer?{payer}:{})});
 const set=(o,amount,extra={})=>merge(o,{costTwd:amount,...extra});
 let shippingCost=null,shippingCharge=null,shippingUnit=null;
 if(config.method==="total"){
  if(config.total!==""&&config.total!=null){const raw=gcNonnegative(config.total,"團務總成本"),total=Math.round(raw*rate);
  const a=gcAllocate(os,total,config.basis==="qty"?"qty":"value");
  for(const o of os)set(o,a.get(o.id));}
 }else if(config.method==="unit"){
  for(const p of gcProducts(os)){
   const raw=config.units.get(p.key);
   if(raw===undefined||raw==="")continue;
   const unit=gcNonnegative(raw,p.title+"採購單價"),total=Math.round(unit*rate*sum(p.rows,orderQty)),a=gcAllocate(p.rows,total,"qty");
   for(const o of p.rows)set(o,a.get(o.id),{currency,krwUnit:unit,rate});
  }
 }else throw Error("請選擇登記方式");
 if(config.shipping!==""&&config.shipping!=null){
  shippingCost=Math.round(gcNonnegative(config.shipping,"賣家運費")*rate);
  const actual=gcAllocate(os,shippingCost,"qty"),qty=sum(os,orderQty);
  shippingUnit=Math.ceil(shippingCost/qty);shippingCharge=shippingUnit*qty;
  for(const o of os){const fee=shippingUnit*orderQty(o);
   if((o.secondReady||sfClosed(o)||sfHasReceipt(o))&&fee!==gcSellerShippingBooked(o))throw Error("有訂單已開帳或出貨，不能直接更改賣家運費；未通知的出貨單可先撤回，或依販售批次分開登記。商品成本仍可單獨修改。");
   merge(o,{sellerShippingCost:actual.get(o.id),sellerShippingFee:fee});
  }
 }
 if(!patches.size)throw Error("請輸入商品成本、採購單價或賣家運費（留空表示不變更）");
 const changes=os.filter(o=>patches.has(o.id)).map(o=>({old:o,patch:patches.get(o.id)}));
 const next=os.map(o=>({...o,...patches.get(o.id)}));
 return {changes,next,total:sum(changes,c=>c.patch.costTwd),hasGoods:changes.some(c=>Object.hasOwn(c.patch,"costTwd")),shippingCost,shippingCharge,shippingUnit,summary:gcSummary(next),overwritten:changes.filter(c=>Object.hasOwn(c.patch,"costTwd")&&haCostKnown(c.old)).length};
}
function gcFingerprint(o){
 return JSON.stringify([o.id,o.groupId,prIs(o),gcGroupKey(o),o.status,orderQty(o),o.qty,o.actualQty,o.firstPrice,o.firstOther,o.costTwd,o.currency,o.krwUnit,o.rate,o.payer,o.sellerShippingCost,o.sellerShippingFee,o.sfSellerShipping,o.sfCharge,!!o.secondReady,o.sfId,o.updatedAt||""]);
}
function gcCheck(old,latest){
 if(!latest||gcFingerprint(old)!==gcFingerprint(latest))throw Error("訂單數量、成本或其他資料已變更，請重新開啟團務成本核對。");
}
async function gcCommit(groupId,round,snapshot,plan){
 if(!rcSyncReady())throw Error("資料同步中，請稍後再試");
 const current=gcScope(groupId,round);
 if(current.length!==snapshot.length)throw Error("團務有效訂單已變更，請重新開啟清單");
 for(const o of snapshot)gcCheck(o,current.find(x=>x.id===o.id));
 if(!plan.changes.length)return;
 if(plan.changes.length>450||snapshot.length>450)throw Error("一次最多登記 450 筆明細，請依販售批次或先分組後再登記。");
 const now=new Date().toISOString();
 if(mode==="demo"){
  const m=new Map(plan.changes.map(c=>[c.old.id,c.patch]));
  data.orders=data.orders.map(o=>m.has(o.id)?{...o,...m.get(o.id),updatedAt:now}:o);
  commitLocal();render();return;
 }
 if(mode!=="cloud"||!user)throw Error("尚未登入");
 // Keep the selected cost allocation atomic, including validation of unchanged
 // rows in the current round, so a partial save cannot misstate the total.
 await api.runTransaction(db,async tx=>{
  const refs=snapshot.map(o=>api.doc(db,"depot_orders",o.id));
  const snaps=await Promise.all(refs.map(ref=>tx.get(ref)));
  const byId=new Map(snapshot.map((o,i)=>[o.id,refs[i]]));
  for(let i=0;i<snapshot.length;i++){
   const latest=snaps[i].exists()?normalizeOrder({...snaps[i].data(),id:snapshot[i].id}):null;
   gcCheck(snapshot[i],latest);
  }
  for(const c of plan.changes)tx.update(byId.get(c.old.id),{...c.patch,updatedAt:now});
 });
}
function gcEdit(groupId){
 const g=val(groupId,"groups");
 if(!g||g.receivingGroup)throw Error("請選擇一般代購團務");
 if(!rcSyncReady())throw Error("資料同步中，請稍後再試");
 const all=gcScope(groupId).map(o=>({...o}));
 if(!all.length)throw Error("此團務尚無有效訂單，請先新增或匯入訂單");
 let rows=all,products=[],lastRound=null;
 const inputs=()=>({
  method:$("#gcMode").value,currency:$("#gcCurrency").value,rate:$("#gcRate").value,
  total:$("#gcTotal").value,basis:$("#gcBasis").value,payer:$("#f_payer").value,shipping:$("#gcShipping").value,
  units:new Map(products.map((p,i)=>[p.key,$("#gcUnit"+i)?.value??""]))
 });
 showModal("團務採購成本｜"+g.name,
  '<div class="notice">整團商品成本（不含賣家運費，可含刷卡手續費）只需輸入一次。賣家寄至集運倉的運費另填，下次開立二補時自動計入；不要再重複輸入運回的境內運費。未填成功購入數量時採原訂數量；缺貨／取消不列入。</div>'+
  columns(boSelect("gcRound","販售批次",[["","全團"],...boRoundOptions(all)]),boSelect("gcMode","登記方式",[["total","整團／所選批次總成本"],["unit","依各品項採購單價"]],"total"))+
  columns(boSelect("gcCurrency","成本幣別",currencies,"TWD"),'<div class="form-group"><label for="gcRate">匯率（NT$／單位外幣）</label><input id="gcRate" type="number" min="0" step="any" value="1" readonly></div>')+
  '<div id="gcTotalFields">'+columns('<div class="form-group"><label for="gcTotal">商品實付總成本（不含運費）</label><input id="gcTotal" type="number" min="0" step="any" placeholder="例如：12000"></div>',boSelect("gcBasis","成本分攤方式",[["value","依商品售價比例（預設）"],["qty","依購入數量平均"]],"value"))+'</div>'+
  section("賣家運費（自動併入二補）")+'<div class="form-group"><label for="gcShipping">本次賣家運費（同上幣別）</label><input id="gcShipping" type="number" min="0" step="any" placeholder="留空不改；免運填 0"><small>依購入總數平均，每件無條件進位至整元；不重複列入商品成本／運回境內費。</small></div>'+payerField("")+'<p class="small-print">代墊人留空則保留原紀錄；有不同代墊人時請分批設定。依品項登記時可留空不修改既有成本。</p>'+
  '<div id="gcCurrent" class="notice"></div><div id="gcProducts"></div><div id="gcPreview" class="notice" aria-live="polite"></div><p class="small-print">成本會寫入每筆訂單，之後若新增訂單、改購入數量或取消，請重新核對受影響的團務成本；其他未選批次不受影響。</p>',
  async()=>{
   const round=$("#gcRound").value,plan=gcPlan(rows,inputs());
   const msg="確認更新 "+plan.changes.length+" 筆？"+(plan.hasGoods?" 商品採購成本 "+money(plan.total)+"。":"")+(plan.shippingCost!==null?" 賣家運費實付 "+money(plan.shippingCost)+"，二補應收 "+money(plan.shippingCharge)+"（每件 "+money(plan.shippingUnit)+"）。":"")+(plan.overwritten?"其中 "+plan.overwritten+" 筆已有成本，會以本次分攤覆蓋。":"")+(plan.summary.missing?"所選範圍仍有 "+plan.summary.missing+" 筆未設定成本。":"");
   if(!confirm(msg))throw Error("已取消");
   await gcCommit(groupId,round,rows,plan);toast("已更新團務成本／賣家運費");
  }
 );
 $("#saveModal").textContent="儲存團務成本";
 function preview(){
  try{const plan=gcPlan(rows,inputs());$("#gcPreview").innerHTML="本次更新 <strong>"+plan.changes.length+" 筆</strong>"+(plan.hasGoods?"｜商品成本 "+money(plan.total):"")+(plan.shippingCost!==null?"<br>賣家運費成本 "+money(plan.shippingCost)+"｜每件二補 "+money(plan.shippingUnit)+"｜共應收 "+money(plan.shippingCharge):"")+"<br>所選範圍商品成本 "+money(plan.summary.cost)+(plan.summary.missing?"（尚缺 "+plan.summary.missing+" 筆）":"<br>商品毛利 "+money(plan.summary.sales-plan.summary.cost))+(plan.overwritten?"<br>將覆蓋 "+plan.overwritten+" 筆已有成本。":"");}
  catch(e){$("#gcPreview").textContent=e.message}
 }
 function draw(){
  const round=$("#gcRound").value,unit=$("#gcMode").value==="unit";
  rows=all.filter(o=>boRoundMatch(o,round));products=gcProducts(rows);
  const t=gcSummary(rows);
  if(round!==lastRound){$("#gcTotal").value="";$("#gcShipping").value="";lastRound=round;}
  $("#gcTotalFields").hidden=unit;
  $("#gcCurrent").innerHTML="<strong>"+t.qty+" 件｜"+t.count+" 筆有效訂單</strong>　商品收入 "+money(t.sales)+"<br>目前成本 "+money(t.cost)+(t.missing?"（尚缺 "+t.missing+" 筆）":"")+"<br>已登記賣家運費 "+money(t.shippingCost)+"｜二補分攤 "+money(t.shippingCharge);
  $("#gcProducts").innerHTML=rows.length?'<div class="ot-scroll bo-table-wrap"><table class="ot-table"><thead><tr><th>商品</th><th>販售批次</th><th>購入數量</th><th>目前成本</th>'+(unit?'<th>採購單價（<span id="gcUnitCurrency">'+esc($("#gcCurrency").value)+'</span>）</th>':'')+'</tr></thead><tbody>'+products.map((p,i)=>'<tr><th scope="row">'+esc(p.title)+'</th><td>'+esc(p.round||"未設定")+'</td><td>'+sum(p.rows,orderQty)+'</td><td>'+esc(gcMoneyLabel(p.rows))+'</td>'+(unit?'<td><input type="number" min="0" step="any" id="gcUnit'+i+'" aria-label="'+esc(p.title+" "+p.round+" 採購單價")+'" placeholder="留空不改" style="min-width:110px;width:110px"></td>':'')+'</tr>').join("")+'</tbody></table></div>':empty("所選販售批次沒有有效訂單");
  $("#gcProducts").querySelectorAll("input").forEach(el=>el.oninput=preview);preview();
 }
 $("#gcRound").onchange=draw;$("#gcMode").onchange=draw;
 $("#gcCurrency").onchange=()=>{const c=$("#gcCurrency").value;$("#gcRate").readOnly=c==="TWD";$("#gcRate").value=c==="TWD"?"1":"";const label=$("#gcUnitCurrency");if(label)label.textContent=c;preview()};
 for(const id of ["gcRate","gcTotal","gcBasis","gcShipping","f_payer"])$("#"+id).oninput=preview;
 draw();
}
