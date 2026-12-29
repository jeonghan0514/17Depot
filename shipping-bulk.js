"use strict";
// Selection is scoped to the current filtered view, never hidden orders.
const sfSelection={legacy:new Set(),pending:new Set(),export:new Set()},sfAutoExport=new Set();
const sfSelectionId=(kind,rows)=>kind==="export"?rows[0].sfId:sfKey(rows[0]);
const sfEligible=(kind,rows)=>kind==="export"?rows.length>0&&rows.every(o=>o.sfId===rows[0].sfId&&o.status===sfStages[0]&&o.secondReady&&!o.sfLink&&!o.trackingNo&&!o.shipDate&&!sfHasReceipt(o)&&orderQty(o)>0):rows.length>0&&rows.every(o=>sfCanPrepare(o,kind==="legacy"));
function sfVisibleLists(){
 const parcels=[...new Set(data.orders.map(o=>o.sfId).filter(Boolean))].map(sfParcel).filter(rows=>rows.length);
 const matchesParcel=rows=>matches(filters.sq,rows[0].nick,groupName(rows[0]),sfBatchLabel(rows),sfSummary(rows),rows[0].trackingNo,rows[0].sfLink)&&(!filters.sb||rows.some(x=>x.batchId===filters.sb))&&(!filters.sg||rows.some(x=>x.groupId===filters.sg));
 const filtered=parcels.filter(rows=>matchesParcel(rows)&&(!filters.ss||sfState(rows)===filters.ss));
 // Include all relevant lines before checking eligibility, to avoid a partial buyer parcel.
 const pending=sfGroups(data.orders.filter(o=>!o.sfId&&!o.secondReady&&!sfClosed(o)&&orderQty(o)>0)).filter(rows=>rows.every(o=>sfCanPrepare(o))&&matchesParcel(rows));
 const legacy=sfGroups(data.orders.filter(o=>!o.sfId&&o.secondReady&&orderQty(o)>0)).filter(matchesParcel);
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
function sfSelectionText(kind,rows){return "已勾選 "+rows.length+" 張｜二補合計 "+money(sum(rows,kind==="export"?r=>sfTotals(r).amount:sfPreview))}
function sfBulkToolbar(kind,lists){
 const selected=sfSelected(kind,lists),available=sfVisibleEligible(kind,lists);
 if(!available.length)return "";
 const labels={legacy:"批量轉為賣貨便單",pending:"批量建立賣貨便單",export:"下載賣貨便上傳表單"};
 const disabled=selected.length?"":" disabled";
 return '<div class="sf-bulk-toolbar"><label class="checkbox-line"><input type="checkbox" data-sf-all="'+kind+'" '+(sfAllChecked(kind,lists)?"checked":"")+'> 全選目前清單</label><strong data-sf-count="'+kind+'">'+esc(sfSelectionText(kind,selected))+'</strong><div class="button-row"><button type="button" class="btn primary" data-action="'+sfBulkAction[kind]+'" data-sf-button="'+kind+'"'+disabled+'>'+labels[kind]+'</button>'+(kind==="export"?'<button type="button" class="btn secondary" data-action="sf-bulk-link" data-sf-button="export"'+disabled+'>批量貼上賣場連結</button>':"")+'</div></div>';
}
function sfRefreshSelection(kind){
 const lists=sfVisibleLists();sfPruneSelections(lists);
 const rows=sfSelected(kind,lists),all=$('[data-sf-all="'+kind+'"]');
 if(all){all.checked=sfAllChecked(kind,lists);all.indeterminate=rows.length>0&&!all.checked}
 const count=$('[data-sf-count="'+kind+'"]');if(count)count.textContent=sfSelectionText(kind,rows);
 for(const check of $$('[data-sf-kind="'+kind+'"]'))check.checked=sfSelection[kind].has(check.dataset.sfKey);
 for(const b of $$('[data-sf-button="'+kind+'"]'))b.disabled=!rows.length;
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
function sfBulkLink(){
 const rows=sfSelected("export");if(!rows.length)throw Error("請先勾選已完成上架、尚未貼連結的買家");
 showModal("批量貼上共同賣場連結",'<div class="notice">確認這 '+rows.length+' 位買家的規格已成功上架後，再貼上固定賣場連結；批量更新為待賣貨便下單。</div>'+field("sfLink","賣貨便賣場連結","","url",{required:true,placeholder:"https://..."}),async f=>{
  const url=sfLink(f.sfLink);if(!url)throw Error("請貼上賣場連結");
  const fresh=sfSelected("export"),expected=new Set(rows.map(r=>r[0].sfId));
  if(fresh.length!==rows.length||fresh.some(r=>!expected.has(r[0].sfId)))throw Error("勾選的出貨單已變更，請重新確認");
  let chunk=[],done=0;
  try{
   for(const r of fresh){
    if(!sfEligible("export",r)||r.length>350)throw Error("部分出貨單已變更");
    if(chunk.length+r.length>350){await sfWrite(chunk);done+=chunk.length;chunk=[]}
    chunk.push(...r.map(old=>({old,patch:{sfLink:url,status:sfStages[1]}})));
   }
   if(chunk.length)await sfWrite(chunk);
  }catch(e){throw Error((done?"已更新 "+done+" 筆商品明細，請重新核對其餘。":"")+e.message)}
  sfSelection.export.clear();filters.ss=sfStages[1];render();toast("已批量貼上賣場連結");
 });
}
