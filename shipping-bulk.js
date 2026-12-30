"use strict";
// Selection is scoped to the current filtered view, never hidden orders.
const sfSelection={legacy:new Set(),pending:new Set(),export:new Set()},sfAutoExport=new Set();
const sfSelectionId=(kind,rows)=>kind==="export"?rows[0].sfId:sfKey(rows[0]);
const sfEligible=(kind,rows)=>kind==="export"?rows.length>0&&rows.every(o=>o.sfId===rows[0].sfId&&sfStages.includes(normalizeOrderStatus(o.status))&&o.secondReady&&orderQty(o)>0):rows.length>0&&rows.every(o=>sfCanPrepare(o,kind==="legacy"));
const sfExportEligible=rows=>sfEligible("export",rows)&&rows.every(o=>normalizeOrderStatus(o.status)===sfStages[0]&&!o.sfLink&&!o.trackingNo&&!o.shipDate&&!sfHasReceipt(o));
const sfHistoryView=v=>v==="history"||sfShipped(v);
function sfViewMatches(state,v=filters.ss){
 if(v==="history")return sfShipped(state);
 return v?state===v:!sfShipped(state);
}
function sfStatusFilter(){
 const opts=[["","未出貨（全部）"],...sfStageOptions().slice(0,2),["history","已出貨紀錄（含已取貨）"],...sfStageOptions().slice(2)];
 return '<div class="form-group"><label for="sfStatusFilter">出貨狀態</label><select id="sfStatusFilter" data-filter="ss">'+opts.map(([v,l])=>'<option value="'+esc(v)+'" '+((filters.ss||"")===v?"selected":"")+'>'+esc(l)+'</option>').join("")+'</select></div>';
}
function sfVisibleLists(){
 const parcels=[...new Set(data.orders.map(o=>o.sfId).filter(Boolean))].map(sfParcel).filter(rows=>rows.length);
 const matchesParcel=rows=>matches(filters.sq,rows[0].nick,groupName(rows[0]),sfBatchLabel(rows),sfSummary(rows))&&(!filters.sb||rows.some(x=>x.batchId===filters.sb))&&(!filters.sg||rows.some(x=>x.groupId===filters.sg));
 const filtered=parcels.filter(rows=>matchesParcel(rows)&&sfViewMatches(sfState(rows)));
 // Include all relevant lines before checking eligibility, to avoid a partial buyer parcel.
 const history=sfHistoryView(filters.ss);
 const pending=history?[]:sfGroups(data.orders.filter(o=>!o.sfId&&!o.secondReady&&!sfClosed(o)&&orderQty(o)>0)).filter(rows=>rows.every(o=>sfCanPrepare(o))&&matchesParcel(rows));
 const legacy=sfGroups(data.orders.filter(o=>!o.sfId&&o.secondReady&&orderQty(o)>0&&(history?sfViewMatches(normalizeOrderStatus(o.status)):!sfClosed(o)))).filter(matchesParcel);
 return {parcels,filtered,pending,legacy,export:filtered};
}
function sfVisibleEligible(kind,lists=sfVisibleLists()){return (lists[kind]||[]).filter(r=>sfEligible(kind,r))}
function sfPruneSelections(lists=sfVisibleLists()){
 for(const id of sfAutoExport){if(sfVisibleEligible("export",lists).some(r=>r[0].sfId===id)){sfSelection.export.add(id);sfAutoExport.delete(id)}}
 for(const kind of Object.keys(sfSelection)){
  const valid=new Set(sfVisibleEligible(kind,lists).map(r=>sfSelectionId(kind,r)));
  for(const id of sfSelection[kind])if(!valid.has(id))sfSelection[kind].delete(id);
 }
}
function sfSelected(kind,lists=sfVisibleLists()){
 return sfVisibleEligible(kind,lists).filter(r=>sfSelection[kind].has(sfSelectionId(kind,r)));
}
function sfCheck(kind,rows){
 if(!sfEligible(kind,rows))return "";
 const id=sfSelectionId(kind,rows);
 return '<input type="checkbox" class="sf-pick" data-sf-kind="'+esc(kind)+'" data-sf-key="'+esc(id)+'" aria-label="勾選 '+esc(rows[0].nick)+'" '+(sfSelection[kind].has(id)?"checked":"")+'> ';
}
function sfBulkName(kind,rows){return '<th class="ot-frozen ot-name" scope="row">'+sfCheck(kind,rows)+esc(rows[0].nick)+'</th>'}
function sfAllChecked(kind,lists){const eligible=sfVisibleEligible(kind,lists);return eligible.length>0&&eligible.every(r=>sfSelection[kind].has(sfSelectionId(kind,r)))}
const sfBulkAction={legacy:"sf-bulk-legacy",pending:"sf-bulk-pending",export:"sf-export-template"};
function sfSelectionText(kind,rows){return "已勾選 "+rows.length+" 張｜"+(kind==="export"?"賣場商品金額 "+money(sum(rows,sfProductAmount)):"二補合計（含包材） "+money(sum(rows,sfPreview)))}
function sfBulkToolbar(kind,lists){
 const selected=sfSelected(kind,lists),available=sfVisibleEligible(kind,lists);
 if(!available.length)return "";
 const labels={legacy:"批量轉為賣貨便單",pending:"批量建立賣貨便單",export:"下載賣貨便上傳表單"};
 const disabled=selected.length?"":" disabled",exportDisabled=kind==="export"&&!selected.every(sfExportEligible)?" disabled":disabled;
 return '<div class="sf-bulk-toolbar"><label class="checkbox-line"><input type="checkbox" data-sf-all="'+kind+'" '+(sfAllChecked(kind,lists)?"checked":"")+'> 全選目前清單</label><strong data-sf-count="'+kind+'">'+esc(sfSelectionText(kind,selected))+'</strong><div class="button-row"><button type="button" class="btn primary" data-action="'+sfBulkAction[kind]+'" data-sf-button="'+kind+'"'+exportDisabled+'>'+labels[kind]+'</button>'+(kind==="export"?'<button type="button" class="btn secondary" data-action="sf-bulk-status" data-sf-button="export"'+disabled+'>批量更新出貨狀態</button>':"")+'</div></div>';
}
function sfRefreshSelection(kind){
 const lists=sfVisibleLists();sfPruneSelections(lists);
 const rows=sfSelected(kind,lists),all=$('[data-sf-all="'+kind+'"]');
 if(all){all.checked=sfAllChecked(kind,lists);all.indeterminate=rows.length>0&&!all.checked}
 const count=$('[data-sf-count="'+kind+'"]');if(count)count.textContent=sfSelectionText(kind,rows);
 for(const check of $$('[data-sf-kind="'+kind+'"]'))check.checked=sfSelection[kind].has(check.dataset.sfKey);
 for(const b of $$('[data-sf-button="'+kind+'"]'))b.disabled=!rows.length||(b.dataset.action==="sf-export-template"&&!rows.every(sfExportEligible));
}
document.addEventListener("change",e=>{
 const x=e.target;if(!x?.dataset)return;
 const kind=x.dataset.sfKind||x.dataset.sfAll;
 if(!Object.hasOwn(sfSelection,kind))return;
 const visible=sfVisibleEligible(kind),valid=new Set(visible.map(r=>sfSelectionId(kind,r)));
 if(x.dataset.sfAll){sfSelection[kind].clear();if(x.checked)for(const key of valid)sfSelection[kind].add(key)}
 else if(valid.has(x.dataset.sfKey)){if(x.checked)sfSelection[kind].add(x.dataset.sfKey);else sfSelection[kind].delete(x.dataset.sfKey)}
 sfRefreshSelection(kind);
});
async function sfBulkPrepare(kind){
 if(!["pending","legacy"].includes(kind))throw Error("不支援的批次操作");
 const rows=sfSelected(kind);
 if(!rows.length)throw Error("請先勾選要處理的買家");
 const ids=await sfPrepare(rows,kind==="legacy");
 if(Array.isArray(ids)&&ids.length){
  sfSelection[kind].clear();
  // The newly created parcels remain selected for the next export step.
  filters.ss=sfStages[0];
  for(const id of ids)sfAutoExport.add(id);
  render();
 }
}
function sfBulkStatus(){
 const rows=sfSelected("export");if(!rows.length)throw Error("請先勾選出貨單");
 showModal("批量更新出貨狀態",'<div class="notice">已勾選 '+rows.length+' 張出貨單。無須填賣貨便連結或訂單編號；只會更新出貨進度。</div>'+select("status","出貨狀態","已寄件",sfStageOptions())+field("shipDate","實際寄件日（選填）","","date",{help:"未填則保留原寄件日；新出貨單使用今天。"}),async f=>{
  const fresh=sfSelected("export"),expected=new Map(rows.map(r=>[r[0].sfId,r]));
  if(fresh.length!==rows.length||fresh.some(r=>!expected.has(r[0].sfId)||r.length!==expected.get(r[0].sfId).length))throw Error("勾選的出貨單已變更，請重新確認");
  for(const r of fresh)for(const old of expected.get(r[0].sfId))sfCheckSnapshot(old,val(old.id,"orders"));
  if(fresh.some(r=>sfNeedsReopen(r,f.status))&&!confirm("部分出貨單已有寄件或歷史收款紀錄，確定改回未出貨？原紀錄保留。"))throw Error("已取消");
  const plans=fresh.map(r=>sfStatusChanges(r,f.status,f.shipDate));
  if(plans.some(r=>r.length>350))throw Error("單一出貨單超過350筆商品明細");
  let chunk=[],done=0;
  try{
   for(const plan of plans){
    if(chunk.length+plan.length>350){await sfWrite(chunk);done+=chunk.length;chunk=[]}
    chunk.push(...plan);
   }
   if(chunk.length)await sfWrite(chunk);
  }catch(e){throw Error((done?"已更新 "+done+" 筆商品明細，請重新核對其餘。":"")+e.message)}
  sfSelection.export.clear();filters.ss=sfShipped(f.status)?"":f.status;render();toast("已批量更新 "+fresh.length+" 張："+sfStageLabel(f.status));
 });
}
