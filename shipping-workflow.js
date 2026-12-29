"use strict";
// A parcel is grouped by the original buyer identity, international batch and
// (for unopened cartons) order ID. Assign a single NT$20 fee to one stable line.
const sfStages=["待建立賣貨便","待賣貨便下單","待寄件","已寄件","已取貨／完成"],sfFee=20;
const sfClosed=o=>["已寄件","已取貨／完成","取消／缺貨"].includes(o.status);
const sfHasReceipt=o=>data.payments.some(p=>paymentStage(p)==="二補"&&paymentTouches(p,o.id));
const sfParcel=id=>data.orders.filter(o=>o.sfId===id).sort((a,b)=>a.id.localeCompare(b.id));
const sfKey=o=>JSON.stringify([o.batchId||"",orderBuyerKey(o),o.shipMode==="原箱不拆"?o.id:""]);
function sfGroups(os){
 const m=new Map();for(const o of os){const k=sfKey(o);if(!m.has(k))m.set(k,[]);m.get(k).push(o)}
 return [...m.values()].map(rows=>rows.sort((a,b)=>a.id.localeCompare(b.id)));
}
function sfCanPrepare(o,legacy=false){
 if(!o||o.sfId||sfClosed(o)||orderQty(o)<=0||sfHasReceipt(o)||o.trackingNo||o.shipDate||legacy!==!!o.secondReady)return false;
 const b=val(o.batchId,"batches");
 return o.batchId?b?.status==="已確認"&&!!b.allocation&&Object.hasOwn(b.allocation,o.id):["抵台待分貨","待二補",...sfStages.slice(0,3)].includes(o.status);
}
const sfBase=o=>Math.round(freight(o,true)+num(o.extra2)+carried(o));
const sfPreview=rows=>sum(rows,sfBase)+sfFee;
const sfTotals=rows=>({freight:sum(rows,o=>o.sfFreight??freight(o,true)),tail:sum(rows,o=>o.sfTail??carried(o)),extra:sum(rows,o=>o.sfExtra??o.extra2),pack:sum(rows,o=>o.packFee),amount:sum(rows,o=>second(o)),paid:sum(rows,o=>paid(o,"二補"))});
function sfLink(value){
 const v=String(value||"").trim();if(!v)return "";
 try{const u=new URL(v);if(u.protocol!=="https:"||u.username||u.password)throw Error();return u.href}catch{throw Error("請貼上完整的 HTTPS 賣貨便連結")}
}
const sfLinkSafe=v=>{try{return sfLink(v)}catch{return ""}};
const sfState=rows=>rows[0]?.status||sfStages[0];
const sfSummary=rows=>rows.map(o=>o.title+" × "+orderQty(o)).join("、");
const sfBatchLabel=rows=>[...new Set(rows.map(o=>o.batchId?batchName(o):"無運回批次"))].join("／");
function sfParcelBody(rows){
 const t=sfTotals(rows);
 return '<div class="notice">'+esc(rows[0].nick)+"｜"+esc(groupName(rows[0]))+"・"+esc(sfBatchLabel(rows))+"<br>"+esc(sfSummary(rows))+'</div><div class="due-grid"><div><small>運回分攤</small><strong>'+money(t.freight)+'</strong></div><div><small>包材費（一次）</small><strong>'+money(t.pack)+'</strong></div><div><small>賣場商品金額</small><strong>'+money(t.amount)+'</strong></div></div><p class="small-print">尾款 '+money(t.tail)+'・其他費用 '+money(t.extra)+'；賣貨便另收的國內運費不重複計入。</p>';
}
function sfSnapshot(o){return JSON.stringify([o.updatedAt||"",o.sfId||"",o.status,!!o.secondReady,o.batchId||"",orderBuyerKey(o),orderQty(o),o.shipMode||"",o.sfLink||"",o.trackingNo||"",o.shipDate||"",num(o.packFee),num(o.domFee),num(o.extra2),first(o)])}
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
 if(!confirm("確認"+(legacy?"轉換舊版二補為":"建立")+" "+groups.length+" 張賣貨便出貨單？每張固定包材 NT$20，賣場金額合計 "+money(sum(groups,sfPreview))+"（國內運費由平台另收）。"+(legacy?"舊版二補會依新規則重算，請確認尚未通知買家或已告知金額變更。":"")+"不會自動建立外部賣場或登記入帳。"))return;
 let chunk=[],done=0;
 const flush=async()=>{if(chunk.length){await sfWrite(chunk,true);done+=chunk.length;chunk=[]}};
 try{
  for(const rows of groups){
   if(chunk.length+rows.length>350)await flush();
   const id=uid();
   rows.forEach((o,i)=>chunk.push({old:o,patch:{sfId:id,sfLink:"",shipMethod:"賣貨便",status:sfStages[0],secondReady:true,packFee:i===0?sfFee:0,domFee:0,sfFreight:freight(o,true),sfTail:carried(o),sfExtra:num(o.extra2),sfCharge:sfBase(o)+(i===0?sfFee:0),trackingNo:"",shipDate:""}}));
  }
  await flush();
 }catch(e){throw Error((done?"已處理 "+done+" 筆商品明細，請重新核對其餘。":"")+e.message)}
 toast("已產生 "+groups.length+" 張賣貨便出貨單");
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
function sfEditParcel(id){
 const rows=sfParcel(id);if(!rows.length)throw Error("找不到寄件單");
 const o=rows[0],stage=sfState(rows);
 showModal("賣貨便出貨單",sfParcelBody(rows)+
 field("sfLink","賣貨便連結",o.sfLink||"","url",{placeholder:"https://...",help:"先在賣貨便建立賣場，再將連結貼至這裡。"})+
 select("status","出貨進度",stage,sfStages)+columns(field("trackingNo","賣貨便訂單編號／寄件代碼",o.trackingNo||""),field("shipDate","實際寄件日",o.shipDate||"","date"))+
 '<p class="small-print">買家下單後選「待寄件」，無須先入帳；出貨、取貨與平台實際入帳分開記錄。</p>',async f=>{
  const url=sfLink(f.sfLink);if(!sfStages.includes(f.status))throw Error("出貨進度無效");
  if(f.status===sfStages[0]&&url)f.status=sfStages[1];
  if(f.status!==sfStages[0]&&!url)throw Error("請先貼上賣貨便連結");
  if(!boDateValid(f.shipDate))throw Error("寄件日期格式錯誤");
  if([sfStages[3],sfStages[4]].includes(f.status)&&!f.shipDate)f.shipDate=today();
  if(sfStages.indexOf(f.status)<3)f.shipDate="";
  if(rows.some(sfHasReceipt)&&sfStages.indexOf(f.status)<3&&!confirm("此寄件單已有入帳紀錄，確定要調整回出貨前進度？"))throw Error("已取消");
  if(rows.some(x=>!x.secondReady||orderQty(x)<=0))throw Error("寄件單明細有異常，請先核對");
  await sfWrite(rows.map(old=>({old,patch:{sfLink:url,status:f.status,trackingNo:String(f.trackingNo||"").trim(),shipDate:f.shipDate||"",shipMethod:"賣貨便"}})));toast("賣貨便出貨進度已更新");
 });
}
async function sfAdvance(id){
 const rows=sfParcel(id);if(!rows.length)throw Error("找不到寄件單");
 const st=sfState(rows);if(st===sfStages[0])return sfEditParcel(id);
 const idx=sfStages.indexOf(st);if(idx<1||idx>=sfStages.length-1)return;
 if(!sfLinkSafe(rows[0].sfLink))throw Error("請先貼上賣貨便連結");
 const next=sfStages[idx+1];
 if(!confirm("確認「"+rows[0].nick+"」"+(next==="待寄件"?"已於賣貨便下單":next)+"？此操作不會登記款項入帳。"))return;
 await sfWrite(rows.map(old=>({old,patch:{status:next,shipDate:next==="已寄件"?today():old.shipDate||""}})));toast("已更新為 "+next);
}
async function sfCancel(id){
 const rows=sfParcel(id);
 if(!rows.length||rows.some(o=>o.status!==sfStages[0]||o.sfLink||o.trackingNo||o.shipDate||sfHasReceipt(o)))throw Error("已有連結、出貨或收款紀錄，不可直接撤回");
 if(!confirm("撤回此出貨單？運回分攤不變，可重新建立賣貨便單。"))return;
 await sfWrite(rows.map(old=>({old,patch:{sfId:"",sfLink:"",secondReady:false,packFee:0,domFee:0,sfFreight:null,sfTail:null,sfExtra:null,sfCharge:null,status:"抵台待分貨"}})));toast("已撤回出貨單");
}
function sfCopy(id){
 const rows=sfParcel(id);if(!rows.length)return;
 const link=sfLinkSafe(rows[0].sfLink);if(!link){toast("請先儲存賣貨便連結",true);return}
 const t=sfTotals(rows),msg=["您好～"+groupName(rows[0])+" 已抵台，請至賣貨便下單♡",sfSummary(rows),"運回分攤：NT$"+t.freight,...(t.tail?["尾款：NT$"+t.tail]:[]),...(t.extra?["其他費用：NT$"+t.extra]:[]),"包材費：NT$"+t.pack,"賣場商品金額：NT$"+t.amount+"（賣貨便國內運費另計）",link].join("\n");
 const fallback=()=>{showModal("二補通知",area("copyText","請複製以下內容",msg),()=>{});$("#saveModal").hidden=true};
 if(typeof navigator==="undefined"||!navigator.clipboard?.writeText)return fallback();
 navigator.clipboard.writeText(msg).then(()=>toast("已複製二補通知及連結")).catch(fallback);
}
function sfRecordReceipt(id){
 const rows=sfParcel(id);if(!rows.length)throw Error("找不到寄件單");
 if(!rcSyncReady())throw Error("資料同步中");
 if(![sfStages[3],sfStages[4]].includes(sfState(rows)))throw Error("請先確認賣貨便已寄件；尚未出貨不需登記二補入帳");
 const t=sfTotals(rows),due=Math.max(0,t.amount-t.paid);if(!due){toast("此寄件單二補已入帳");return}
 showModal("登記賣貨便實際入帳",sfParcelBody(rows)+'<div class="notice">僅在款項已實際入帳時登記；下單或出貨不等於收款。已入帳 '+money(t.paid)+'，尚未入帳 '+money(due)+'。</div>'+
 columns(field("amount","本次實際入帳總額（NT$）",due,"number",{min:1,step:1,required:true}),field("date","入帳日期",today(),"date",{required:true}))+field("last5","平台撥款／交易識別（選填）","")+area("note","備註（選填）",""),async f=>{
  if(!rcSyncReady())throw Error("資料同步中");
  const fresh=sfParcel(id);if(fresh.length!==rows.length)throw Error("寄件單已有變更");
  for(const o of rows)sfCheckSnapshot(o,val(o.id,"orders"));
  const amount=rpAmount(f.amount);if(amount===null)throw Error("請輸入實際入帳整數金額");
  const plan=rpAllocate(fresh,"二補","收款",amount,"賣貨便貨到付款");
  if(plan.available<=0)throw Error("此寄件單已全額入帳");
  if(amount!==plan.available&&!confirm("實際入帳與二補金額有差異，仍按實際收款登記？"))throw Error("已取消");
  if(rpPayFor(fresh).some(p=>paymentStage(p)==="二補"&&p.kind==="收款"&&num(p.amount)===amount&&p.date===f.date&&p.last5===(f.last5||""))&&!confirm("已有相同金額／日期／識別碼的入帳紀錄，確定不是重複登記？"))throw Error("已取消");
  const o=fresh[0];
  await save("payments",{scope:"buyer",sfId:id,orderIds:fresh.map(x=>x.id),groupId:o.groupId,buyerNick:o.nick,buyerLine:o.lineName||"",stage:"二補",kind:"收款",amount,date:f.date,method:"賣貨便貨到付款",last5:f.last5||"",note:f.note||"",allocation:plan.allocation,carryAllocation:{},carryAmount:0});
  toast("賣貨便款項已登記入帳");
 });
}
const sfCells=values=>values.map(v=>"<td>"+v+"</td>").join("");
const sfHeader=values=>"<thead><tr>"+values.map((v,i)=>'<th'+(i===0?' class="ot-frozen ot-name"':'')+'>'+esc(v)+'</th>').join("")+"</tr></thead>";
const sfTable=(header,body)=>'<div class="ot-scroll"><table class="ot-table">'+sfHeader(header)+"<tbody>"+body+"</tbody></table></div>";
const sfName=o=>'<th class="ot-frozen ot-name" scope="row">'+esc(o.nick)+'</th>';
function sfParcelRow(rows){
 const o=rows[0],t=sfTotals(rows),state=sfState(rows),link=sfLinkSafe(o.sfLink);
 const moneyState=t.paid===t.amount?"已入帳":t.paid>t.amount?"溢收／待核對":t.paid>0?"部分入帳":"待平台入帳";
 const next={"待建立賣貨便":"貼上連結","待賣貨便下單":"確認下單","待寄件":"標記已寄件","已寄件":"標記已取貨"}[state];
 const actions='<div class="ot-actions">'+(next?btn(next,"sf-advance",o.sfId,"primary"):"")+btn("編輯","sf-edit",o.sfId)+(link?btn("複製通知","sf-copy",o.sfId):"")+(t.paid<t.amount&&[sfStages[3],sfStages[4]].includes(state)?btn("登記入帳","sf-receipt",o.sfId):"")+(state===sfStages[0]&&!link&&!rows.some(sfHasReceipt)?btn("撤回","sf-cancel",o.sfId):"")+"</div>";
 return "<tr>"+sfName(o)+sfCells([esc(groupName(o)),esc(sfBatchLabel(rows)),esc(sfSummary(rows)),otAmt(t.freight),otAmt(t.tail+t.extra),otAmt(t.pack),"<strong>"+otAmt(t.amount)+"</strong>",badge(state,state==="已取貨／完成"?"good":state==="待寄件"?"warn":"neutral"),link?'<a href="'+esc(link)+'" target="_blank" rel="noopener noreferrer" class="link-btn">開啟賣場</a>':"未貼連結",esc(o.trackingNo||"—"),date(o.shipDate),badge(moneyState,t.paid===t.amount?"good":"neutral"),actions])+"</tr>";
}
function sfPage(){
 const parcels=[...new Set(data.orders.map(o=>o.sfId).filter(Boolean))].map(sfParcel).filter(rows=>rows.length);
 const matchesParcel=rows=>matches(filters.sq,rows[0].nick,groupName(rows[0]),sfBatchLabel(rows),sfSummary(rows),rows[0].trackingNo,rows[0].sfLink)&&(!filters.sb||rows.some(x=>x.batchId===filters.sb));
 const filtered=parcels.filter(rows=>matchesParcel(rows)&&(!filters.ss||sfState(rows)===filters.ss));
 const pending=sfGroups(data.orders.filter(o=>sfCanPrepare(o))).filter(matchesParcel);
 const legacy=sfGroups(data.orders.filter(o=>!o.sfId&&o.secondReady&&orderQty(o)>0)).filter(matchesParcel);
 const metrics=sfStages.slice(0,4).map(s=>metric(s,String(parcels.filter(rows=>sfState(rows)===s).length)));
 const mainTable=sfTable(["社群暱稱","團務","運回批次","內容物","運回費","尾款／其他","包材","賣場金額","出貨進度","賣貨便連結","訂單／寄件代碼","寄件日","平台入帳","操作"],filtered.map(sfParcelRow).join(""));
 const pendingTable=sfTable(["社群暱稱","團務","運回批次","內容物","賣場金額（含包材）","操作"],pending.map(rows=>"<tr>"+sfName(rows[0])+sfCells([esc(groupName(rows[0])),esc(sfBatchLabel(rows)),esc(sfSummary(rows)),money(sfPreview(rows)),btn("建立出貨單","sf-prepare",rows[0].id,"primary")])+"</tr>").join(""));
 const legacyTable=sfTable(["社群暱稱","團務","運回批次","內容物","原二補","原進度","操作"],legacy.map(rows=>"<tr>"+sfName(rows[0])+sfCells([esc(groupName(rows[0])),esc(sfBatchLabel(rows)),esc(sfSummary(rows)),money(sum(rows,o=>second(o))),otStatus(rows),rows.every(o=>sfCanPrepare(o,true))?btn("轉為賣貨便單","sf-convert",rows[0].id):rows.map(o=>btn("更新舊紀錄","ship",o.id)).join("")])+"</tr>").join(""));
 return head("賣貨便出貨管理","先建立賣場及通知買家，確認下單後即可寄件；實際入帳另行登記。",btn("匯出賣貨便清單","sf-export","","primary"))+
 '<div class="metrics">'+metrics.join("")+'</div><div class="notice">每張寄件單固定包材 NT$20。同買家、同團務及運回批次的商品自動合計（原箱不拆各自寄件）。國內寄費由賣貨便另計；下單／出貨不須等二補入帳。</div><div class="card filters">'+filterInput("sq","搜尋","社群暱稱／團務／商品／寄件代碼")+filterSelect("ss","出貨狀態",sfStages)+filterSelect("sb","運回批次",listBatches())+'</div>'+
 '<section class="ot-card"><div class="ot-group-head"><h3>賣貨便寄件總表</h3><strong>'+filtered.length+' 張｜賣場金額 '+money(sum(filtered,r=>sfTotals(r).amount))+'</strong></div>'+(filtered.length?mainTable:empty("尚無符合條件的賣貨便寄件單"))+'</section>'+
 (pending.length?'<section class="ot-card" style="margin-top:16px"><div class="ot-group-head"><h3>已可建立賣貨便單</h3><small>亦可回運回批次整批產生</small></div>'+pendingTable+'</section>':"")+
 (legacy.length?'<section class="ot-card" style="margin-top:16px"><div class="ot-group-head"><h3>舊版已開帳紀錄</h3><small>保留原帳款；未寄件且未收款的舊單可手動轉換</small></div>'+legacyTable+'</section>':"");
}
function sfBatchBuyerTable(b,os,a){
 if(!os.length)return "";
 const groups=sfGroups(os.filter(o=>!o.sfId&&!o.secondReady&&!sfClosed(o)));
 const existing=[...new Set(os.map(o=>o.sfId).filter(Boolean))].map(sfParcel);
 const legacy=sfGroups(os.filter(o=>!o.sfId&&o.secondReady));
 const records=[...groups.map(rows=>({rows,pack:sfFee,total:a?sum(rows,o=>num(a.get(o.id))+num(o.extra2)+carried(o))+sfFee:null,state:"待建立"})),...existing.map(rows=>({rows,pack:sum(rows,o=>o.packFee),total:sum(rows,o=>second(o)),state:sfState(rows)})),...legacy.map(rows=>({rows,pack:sum(rows,o=>o.packFee),total:sum(rows,o=>second(o)),state:"舊版已開帳"}))];
 return '<details class="fi-fallback bs-buyer-list" open><summary>買家二補／賣場金額（'+records.length+' 張預計寄件單）</summary>'+sfTable(["社群暱稱","團務","商品","運回費","尾款／其他","包材費","賣場金額","狀態"],records.map(r=>"<tr>"+sfName(r.rows[0])+sfCells([esc(groupName(r.rows[0])),esc(sfSummary(r.rows)),a?money(sum(r.rows,o=>a.get(o.id))):"待分攤",money(sum(r.rows,o=>carried(o)+num(o.extra2))),money(r.pack),r.total===null?"—":"<strong>"+money(r.total)+"</strong>",esc(r.state)])+"</tr>").join(""))+'</details>';
}
function sfExport(){
 const parcels=[...new Set(data.orders.map(o=>o.sfId).filter(Boolean))].map(sfParcel).filter(r=>r.length);
 const rows=[["社群暱稱","團務","運回批次","內容物","運回費","尾款併二補","其他費用","包材費","賣場金額","出貨狀態","賣貨便連結","訂單／寄件代碼","寄件日期","實際入帳"]];
 for(const r of parcels){const o=r[0],t=sfTotals(r);rows.push([o.nick,groupName(o),sfBatchLabel(r),sfSummary(r),t.freight,t.tail,t.extra,t.pack,t.amount,sfState(r),o.sfLink||"",o.trackingNo||"",o.shipDate||"",t.paid])}
 dl("17Depot_賣貨便寄件總表.csv","\uFEFF"+rows.map(r=>r.map(csvCell).join(",")).join("\r\n"),"text/csv;charset=utf-8");
}
