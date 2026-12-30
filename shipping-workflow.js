"use strict";
// A parcel is grouped by the original buyer identity, international batch and
// (for unopened cartons) order ID. Assign a single NT$20 fee to one stable line.
const sfStages=["待建立賣貨便","待寄件","已寄件","已取貨／完成"],sfFee=20;
const sfStageLabel=s=>({"待建立賣貨便":"待上架","待寄件":"待出貨","已寄件":"出貨完畢"}[s]||s);
const sfStageOptions=()=>sfStages.map(s=>[s,sfStageLabel(s)]);
const sfShipped=s=>["已寄件","已取貨／完成"].includes(s);
const sfClosed=o=>["已寄件","已取貨／完成","取消／缺貨"].includes(o.status);
const sfHasReceipt=o=>data.payments.some(p=>paymentStage(p)==="二補"&&paymentTouches(p,o.id));
const sfParcel=id=>data.orders.filter(o=>o.sfId===id).sort((a,b)=>a.id.localeCompare(b.id));
const sfKey=o=>JSON.stringify([o.batchId||"",orderBuyerKey(o),prUnopened(o)?o.id:""]);
function sfGroups(os){
 const m=new Map();for(const o of os){const k=sfKey(o);if(!m.has(k))m.set(k,[]);m.get(k).push(o)}
 return [...m.values()].map(rows=>rows.sort((a,b)=>a.id.localeCompare(b.id)));
}
function sfCanPrepare(o,legacy=false){
 if(!o||o.sfId||sfClosed(o)||orderQty(o)<=0||sfHasReceipt(o)||o.trackingNo||o.shipDate||legacy!==!!o.secondReady)return false;
 const b=val(o.batchId,"batches");
 if(prIs(o)&&(!prReady(o)||!o.batchId||num(o.weight)<=0))return false;
 return o.batchId?b?.status==="已確認"&&!!b.allocation&&Object.hasOwn(b.allocation,o.id):["抵台待分貨","待二補",...sfStages.slice(0,2)].includes(normalizeOrderStatus(o.status));
}
const sfPackFor=rows=>rows.some(o=>!prIs(o)||prNeedsPack(o))?sfFee:0;
const sfBase=o=>Math.round(freight(o,true)+num(o.extra2)+carried(o)+prServiceFee(o)+prReinforceFee(o)+gcSellerShipping(o));
const sfPreview=rows=>sum(rows,sfBase)+sfPackFor(rows);
const sfTotals=rows=>({freight:sum(rows,o=>o.sfFreight??freight(o,true)),sellerShipping:sum(rows,gcSellerShippingDisplay),tail:sum(rows,o=>o.sfTail??carried(o)),extra:sum(rows,o=>o.sfExtra??o.extra2),service:sum(rows,o=>o.sfService??prServiceFee(o)),reinforce:sum(rows,prReinforceAmount),pack:sum(rows,o=>o.packFee),amount:sum(rows,o=>second(o))});
const sfProductAmount=rows=>{const t=sfTotals(rows);return t.amount-t.pack};
const sfState=rows=>normalizeOrderStatus(rows[0]?.status)||sfStages[0];
const sfSummary=rows=>rows.map(o=>o.title+" × "+orderQty(o)).join("、");
const sfBatchLabel=rows=>[...new Set(rows.map(o=>o.batchId?batchName(o):"無運回批次"))].join("／");
function sfParcelBody(rows){
 const t=sfTotals(rows);
 return '<div class="notice">'+esc(rows[0].nick)+"｜"+esc(groupName(rows[0]))+"・"+esc(sfBatchLabel(rows))+"<br>"+esc(sfSummary(rows))+'</div><div class="due-grid"><div><small>運回分攤</small><strong>'+money(t.freight)+'</strong></div><div><small>包材費（一次）</small><strong>'+money(t.pack)+'</strong></div><div><small>賣場商品金額</small><strong>'+money(sfProductAmount(rows))+'</strong></div></div><p class="small-print">二補合計（含另下包材） '+money(t.amount)+'；賣家運費 '+money(t.sellerShipping)+'；代收服務費 '+money(t.service)+'・加強包裝費 '+money(t.reinforce)+'・尾款 '+money(t.tail)+'・其他費用 '+money(t.extra)+'；賣貨便另收的國內運費不重複計入。</p>';
}
function sfSnapshot(o){return JSON.stringify([o.updatedAt||"",o.sfId||"",o.status,!!o.secondReady,o.batchId||"",orderBuyerKey(o),orderQty(o),o.shipMode||"",o.sfLink||"",o.trackingNo||"",o.shipDate||"",num(o.packFee),num(o.domFee),num(o.extra2),first(o),o.parcelType,o.parcelReinforce,o.parcelUnbox,o.sfReinforce,o.sfCharge,o.sellerShippingFee,o.sfSellerShipping])}
function sfCheckSnapshot(old,latest){if(!latest||sfSnapshot(old)!==sfSnapshot(latest))throw Error("訂單已有變更，請重新開啟清單")}
async function sfWrite(changes,requireBatch=false){
 if(!changes.length)return;
 if(!rcSyncReady())throw Error("資料同步中，請稍後再試");
 if(changes.length>350)throw Error("單次最多處理 350 筆商品明細");
 const now=new Date().toISOString();
 for(const c of changes)sfCheckSnapshot(c.old,val(c.old.id,"orders"));
 if(mode==="demo"){
  const map=new Map(changes.map(c=>[c.old.id,c.patch]));data.orders=data.orders.map(o=>map.has(o.id)?{...o,...map.get(o.id),updatedAt:now}:o);commitLocal();render();return;
 }
 if(mode!=="cloud"||!user)throw Error("尚未登入");
 await api.runTransaction(db,async tx=>{
  const ids=requireBatch?[...new Set(changes.map(c=>c.old.batchId).filter(Boolean))]:[];
  const refs=changes.map(c=>api.doc(db,"depot_orders",c.old.id)),br=ids.map(id=>api.doc(db,"depot_batches",id));
  const snaps=await Promise.all([...refs,...br].map(r=>tx.get(r)));
  const batches=new Map(ids.map((id,i)=>[id,snaps[refs.length+i].exists()?snaps[refs.length+i].data():null]));
  for(let i=0;i<refs.length;i++){
   const c=changes[i],latest=snaps[i].exists()?normalizeOrder({...snaps[i].data(),id:c.old.id}):null;
   sfCheckSnapshot(c.old,latest);
   if(requireBatch&&latest.batchId){const b=batches.get(latest.batchId);if(b?.status!=="已確認"||!Object.hasOwn(b.allocation||{},latest.id))throw Error("運回分攤已變更，請重新核對")}
  }
  for(let i=0;i<refs.length;i++)tx.update(refs[i],{...changes[i].patch,updatedAt:now});
 });
}
async function sfPrepare(groups,legacy=false){
 if(!groups.length){toast("沒有可建立的賣貨便出貨單");return}
 if(groups.some(rows=>rows.length>350))throw Error("單一寄件單超過 350 筆商品，請先拆分");
 if(groups.some(rows=>rows.some(o=>!sfCanPrepare(o,legacy))))throw Error("部分訂單已有收款或寄件紀錄，請先核對");
 if(!confirm("確認"+(legacy?"轉換舊版二補為":"建立")+" "+groups.length+" 張賣貨便出貨單？需要包材的寄件單另收 NT$20，由買家另下，賣場商品金額合計 "+money(sum(groups,r=>sfPreview(r)-sfPackFor(r)))+"；含包材二補總額 "+money(sum(groups,sfPreview))+"（國內運費由平台另收）。"+(legacy?"舊版二補會依新規則重算，請確認尚未通知買家或已告知金額變更。":"")+"不會自動建立外部賣場。"))return;
 let chunk=[],done=0,preparedIds=[];
 const flush=async()=>{if(chunk.length){await sfWrite(chunk,true);done+=chunk.length;chunk=[]}};
 try{
  for(const rows of groups){
   if(chunk.length+rows.length>350)await flush();
   const id=uid();preparedIds.push(id);
   rows.forEach((o,i)=>chunk.push({old:o,patch:{sfId:id,sfLink:"",shipMethod:"賣貨便",status:sfStages[0],secondReady:true,packFee:i===0?sfPackFor(rows):0,domFee:0,sfFreight:freight(o,true),sfSellerShipping:gcSellerShipping(o),sfTail:carried(o),sfExtra:num(o.extra2),sfService:prServiceFee(o),sfReinforce:prReinforceFee(o),sfCharge:sfBase(o)+(i===0?sfPackFor(rows):0),trackingNo:"",shipDate:""}}));
  }
  await flush();
 }catch(e){throw Error((done?"已處理 "+done+" 筆商品明細，請重新核對其餘。":"")+e.message)}
 toast("已產生 "+groups.length+" 張賣貨便出貨單");return preparedIds;
}
async function sfOpenBatch(id){
 const b=val(id,"batches");if(b?.status!=="已確認"||!b.allocation)throw Error("請先確認此批次的運回分攤");
 const pending=bsRows(b).filter(o=>!o.secondReady&&!sfClosed(o));
 if(pending.some(o=>!sfCanPrepare(o)))throw Error("部分訂單已有寄件／收款紀錄或分攤異常，請先核對");
 await sfPrepare(sfGroups(pending));
}
function sfPrepareOne(id,legacy=false){
 const o=val(id,"orders");if(!o)throw Error("找不到訂單");
 const rows=data.orders.filter(x=>sfKey(x)===sfKey(o)&&!!x.secondReady===legacy&&!x.sfId&&orderQty(x)>0&&!sfClosed(x));
 if(!rows.length||rows.some(x=>!sfCanPrepare(x,legacy)))throw Error("同一買家／批次有不可轉換的紀錄，請先核對");
 return sfPrepare([rows.sort((a,b)=>a.id.localeCompare(b.id))],legacy);
}
// Status updates are independent of links, tracking numbers and platform receipts.
function sfStatusChanges(rows,status,shipDate){
 if(!sfStages.includes(status))throw Error("出貨進度無效");
 if(!rows.length||rows.some(o=>!o.sfId||o.sfId!==rows[0].sfId||!o.secondReady||orderQty(o)<=0||!sfStages.includes(normalizeOrderStatus(o.status))))throw Error("出貨單明細有異常，請先核對");
 if(shipDate&&!boDateValid(shipDate))throw Error("寄件日期格式錯誤");
 const date=sfShipped(status)?(shipDate||rows.find(o=>o.shipDate)?.shipDate||today()):"";
 return rows.map(old=>({old,patch:{status,shipDate:date,shipMethod:"賣貨便"}}));
}
const sfNeedsReopen=(rows,status)=>!sfShipped(status)&&rows.some(o=>sfShipped(normalizeOrderStatus(o.status))||sfHasReceipt(o)||o.shipDate);
function sfEditParcel(id){
 const rows=sfParcel(id);if(!rows.length)throw Error("找不到寄件單");
 const o=rows[0],stage=sfState(rows);
 showModal("更新出貨狀態",sfParcelBody(rows)+
 select("status","出貨狀態",stage,sfStageOptions())+field("shipDate","實際寄件日（選填）",o.shipDate||"","date",{help:"選擇出貨完畢時，未填日期會自動帶入今天。"})+
 '<p class="small-print">可直接選擇出貨完畢，不需要賣貨便連結或寄件單號。</p>',async f=>{
  const changes=sfStatusChanges(rows,f.status,f.shipDate);
  if(sfNeedsReopen(rows,f.status)&&!confirm("此出貨單已有出貨或歷史收款紀錄，確定改回未出貨？原紀錄保留。"))throw Error("已取消");
  await sfWrite(changes);toast("出貨狀態已更新為 "+sfStageLabel(f.status));
 });
}
async function sfAdvance(id){
 const rows=sfParcel(id);if(!rows.length)throw Error("找不到寄件單");
 const st=sfState(rows);
 if(!sfStages.includes(st)||st==="已取貨／完成")return;
 const next=st==="已寄件"?"已取貨／完成":"已寄件";
 if(!confirm("確認「"+rows[0].nick+"」"+sfStageLabel(next)+"？"))return;
 await sfWrite(sfStatusChanges(rows,next));toast("已更新為 "+sfStageLabel(next));
}
async function sfCancel(id){
 const rows=sfParcel(id);
 if(!rows.length||rows.some(o=>o.status!==sfStages[0]||o.sfLink||o.trackingNo||o.shipDate||sfHasReceipt(o)))throw Error("已有連結、出貨或收款紀錄，不可直接撤回");
 if(!confirm("撤回此出貨單？運回分攤不變，可重新建立賣貨便單。"))return;
 await sfWrite(rows.map(old=>({old,patch:{sfId:"",sfLink:"",secondReady:false,packFee:0,domFee:0,sfFreight:null,sfSellerShipping:null,sfTail:null,sfExtra:null,sfService:null,sfReinforce:null,sfCharge:null,status:"抵台待分貨"}})));toast("已撤回出貨單");
}
const sfCells=values=>values.map(v=>"<td>"+v+"</td>").join("");
const sfHeader=values=>"<thead><tr>"+values.map((v,i)=>'<th'+(i===0?' class="ot-frozen ot-name"':'')+'>'+esc(v)+'</th>').join("")+"</tr></thead>";
const sfTable=(header,body)=>'<div class="ot-scroll"><table class="ot-table">'+sfHeader(header)+"<tbody>"+body+"</tbody></table></div>";
const sfName=o=>'<th class="ot-frozen ot-name" scope="row">'+esc(o.nick)+'</th>';
function sfParcelRow(rows){
 const o=rows[0],t=sfTotals(rows),state=sfState(rows);
 const next=!sfShipped(state)?"出貨完畢":state==="已寄件"?"標記已取貨":"";
 const actions='<div class="ot-actions">'+(next?btn(next,"sf-advance",o.sfId,"primary"):"")+btn("編輯狀態","sf-edit",o.sfId)+(state===sfStages[0]&&!rows.some(x=>x.sfLink||x.trackingNo||x.shipDate||sfHasReceipt(x))?btn("撤回","sf-cancel",o.sfId):"")+"</div>";
 return "<tr>"+sfBulkName("export",rows)+sfCells([esc(groupName(o)),esc(sfBatchLabel(rows)),esc(sfSummary(rows)),otAmt(t.freight),otAmt(t.sellerShipping),otAmt(t.service),otAmt(t.reinforce),otAmt(t.tail+t.extra),otAmt(t.pack),"<strong>"+otAmt(sfProductAmount(rows))+"</strong>",otAmt(t.amount),badge(sfStageLabel(state),sfShipped(state)?"good":state==="待寄件"?"warn":"neutral"),date(o.shipDate),actions])+"</tr>";
}
function sfPage(){
 const lists=sfVisibleLists();sfPruneSelections(lists);
 const {parcels,filtered,pending,legacy}=lists,history=sfHistoryView(filters.ss);
 const metrics=sfStages.map(s=>metric(sfStageLabel(s),String(parcels.filter(rows=>sfState(rows)===s).length)));
 const mainTable=sfTable(["勾選／社群暱稱","團務","運回批次","內容物","運回費","賣家運費","代收服務費","加強包裝費","尾款／其他","包材（另下）","賣場商品金額","二補合計（含包材）","出貨進度","寄件日","操作"],filtered.map(sfParcelRow).join(""));
 const pendingTable=sfTable(["勾選／社群暱稱","團務","運回批次","內容物","賣家運費","加強包裝費","賣場商品金額","包材（另下）","二補合計","操作"],pending.map(rows=>"<tr>"+sfBulkName("pending",rows)+sfCells([esc(groupName(rows[0])),esc(sfBatchLabel(rows)),esc(sfSummary(rows)),money(sum(rows,gcSellerShipping)),money(sum(rows,prReinforceFee)),money(sfPreview(rows)-sfPackFor(rows)),money(sfPackFor(rows)),money(sfPreview(rows)),btn("建立出貨單","sf-prepare",rows[0].id,"primary")])+"</tr>").join(""));
 const legacyTable=sfTable(["勾選／社群暱稱","團務","運回批次","內容物","原二補","轉換後二補（含包材）","原進度","操作"],legacy.map(rows=>"<tr>"+sfBulkName("legacy",rows)+sfCells([esc(groupName(rows[0])),esc(sfBatchLabel(rows)),esc(sfSummary(rows)),money(sum(rows,o=>second(o))),rows.every(o=>sfCanPrepare(o,true))?money(sfPreview(rows)):"—",otStatus(rows),rows.every(o=>sfCanPrepare(o,true))?btn("轉為賣貨便單","sf-convert",rows[0].id):rows.map(o=>btn("更新舊紀錄","ship",o.id)).join("")])+"</tr>").join(""));
 return head("賣貨便出貨管理","勾選買家下載批次上架表單，出貨完畢後自動移至已出貨紀錄。",btn("匯出內部寄件清單 CSV","sf-export","","secondary"))+
 '<div class="metrics">'+metrics.join("")+'</div><div class="notice">需包材的寄件單固定 NT$20，由買家另下；不需拆箱／加強包裝的代收包裹免包材，賣場商品金額含已登記的賣家運費、不含包材。加強包裝每個原始包裹另計 25 元，併入賣場商品金額。同買家、同運回批次的可合併商品／包裹自動合計（原箱不拆各自寄件）。國內寄費由賣貨便另計；出貨不須填連結或單號。</div><div class="card filters">'+filterInput("sq","搜尋","社群暱稱／團務／商品")+sfStatusFilter()+filterSelect("sg","團務",listGroups())+filterSelect("sb","運回批次",listBatches())+'</div>'+
 '<section class="ot-card"><div class="ot-group-head"><h3>賣貨便寄件總表'+(history?"｜已出貨紀錄":"｜未出貨")+'</h3><strong>'+filtered.length+' 張｜賣場商品金額 '+money(sum(filtered,sfProductAmount))+'</strong></div>'+(filtered.length?sfBulkToolbar("export",lists)+mainTable:empty(history?"尚無符合條件的已出貨紀錄":"沒有待出貨的符合條件寄件單"))+'</section>'+
 (pending.length?'<section class="ot-card" style="margin-top:16px"><div class="ot-group-head"><h3>已可建立賣貨便單</h3><small>亦可回運回批次整批產生</small></div>'+sfBulkToolbar("pending",lists)+pendingTable+'</section>':"")+
 (legacy.length?'<section class="ot-card" style="margin-top:16px"><div class="ot-group-head"><h3>舊版已開帳紀錄</h3><small>保留原帳款；未寄件且未收款的舊單可手動轉換</small></div>'+sfBulkToolbar("legacy",lists)+legacyTable+'</section>':"");
}
function sfBatchBuyerTable(b,os,a){
 if(!os.length)return "";
 const groups=sfGroups(os.filter(o=>!o.sfId&&!o.secondReady&&!sfClosed(o)));
 const existing=[...new Set(os.map(o=>o.sfId).filter(Boolean))].map(sfParcel);
 const legacy=sfGroups(os.filter(o=>!o.sfId&&o.secondReady));
 const records=[...groups.map(rows=>({rows,pack:sfPackFor(rows),total:a?sum(rows,o=>num(a.get(o.id))+num(o.extra2)+carried(o)+prServiceFee(o)+prReinforceFee(o)+gcSellerShipping(o))+sfPackFor(rows):null,state:"待建立"})),...existing.map(rows=>({rows,pack:sum(rows,o=>o.packFee),total:sum(rows,o=>second(o)),state:sfStageLabel(sfState(rows))})),...legacy.map(rows=>({rows,pack:sum(rows,o=>o.packFee),total:sum(rows,o=>second(o)),state:"舊版已開帳"}))];
 return '<details class="fi-fallback bs-buyer-list" open><summary>買家二補／賣場金額（'+records.length+' 張預計寄件單）</summary>'+sfTable(["社群暱稱","團務","商品","運回費","賣家運費","代收服務費","加強包裝費","尾款／其他","包材費（另下）","賣場商品金額","二補合計（含包材）","狀態"],records.map(r=>"<tr>"+sfName(r.rows[0])+sfCells([esc(groupName(r.rows[0])),esc(sfSummary(r.rows)),a?money(sum(r.rows,o=>a.get(o.id))):"待分攤",money(sum(r.rows,gcSellerShippingDisplay)),money(sum(r.rows,o=>o.sfService??prServiceFee(o))),money(sum(r.rows,prReinforceAmount)),money(sum(r.rows,o=>carried(o)+num(o.extra2))),money(r.pack),r.total===null?"—":"<strong>"+money(r.total-r.pack)+"</strong>",r.total===null?"—":money(r.total),esc(r.state)])+"</tr>").join(""))+'</details>';
}
function sfExport(){
 const parcels=[...new Set(data.orders.map(o=>o.sfId).filter(Boolean))].map(sfParcel).filter(r=>r.length);
 const rows=[["社群暱稱","團務","運回批次","內容物","運回費","賣家運費","代收服務費","加強包裝費","尾款併二補","其他費用","包材費（另下）","賣場商品金額","二補合計（含包材）","出貨狀態","寄件日期"]];
 for(const r of parcels){const o=r[0],t=sfTotals(r);rows.push([o.nick,groupName(o),sfBatchLabel(r),sfSummary(r),t.freight,t.sellerShipping,t.service,t.reinforce,t.tail,t.extra,t.pack,sfProductAmount(r),t.amount,sfStageLabel(sfState(r)),o.shipDate||""])}
 dl("17Depot_賣貨便寄件總表.csv","\uFEFF"+rows.map(r=>r.map(csvCell).join(",")).join("\r\n"),"text/csv;charset=utf-8");
}
