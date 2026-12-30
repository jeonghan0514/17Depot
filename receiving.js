"use strict";
// A single service record represents one original package; purchasing orders remain unchanged.
const prIs=o=>o?.parcelService===true;
const prCountry=o=>countries.includes(o?.parcelCountry)?o.parcelCountry:orderCountry(o);
const prGroupId=c=>"receiving_"+({韓國:"KR",日本:"JP",中國:"CN",其他:"OT"}[c]||"KR");
const prGroupRecord=c=>({id:prGroupId(c),name:"萬用代收｜"+c,country:c,kind:"包裹代收",status:"開團中",receivingGroup:true,supplier:"",note:""});
const prTypes=[["17","SEVENTEEN（20元）",20],["非17","非17（40元）",40],["自己人","自己人（0元）",0]];
const prTypeLabel=v=>prTypes.find(([k])=>k===v)?.[1]||String(v||"待確認");
const prServiceFee=o=>prIs(o)&&orderQty(o)>0?(prTypes.find(([k])=>k===o.parcelType)?.[2]??20):0;
// Charge reinforcement once per original package, independently of shipment packing.
const prReinforceFee=o=>prIs(o)&&orderQty(o)>0&&o.parcelReinforce==="yes"?25:0;
// Preserve already issued charges, including historical orders without this field.
const prBookedReinforce=o=>prIs(o)&&o.secondReady&&orderQty(o)>0?num(o.sfReinforce):0;
const prReinforceAmount=o=>o.secondReady?prBookedReinforce(o):prReinforceFee(o);
const prReinforceLabel=o=>!o.secondReady&&orderQty(o)>0&&!["yes","no"].includes(o.parcelReinforce)?"待確認":prIs(o)&&o.secondReady&&o.sfReinforce==null&&prReinforceFee(o)>0?"舊單未單列":money(prReinforceAmount(o));
const prNeedsPack=o=>o.parcelReinforce==="yes"||o.parcelUnbox==="yes";
const prUnopened=o=>prIs(o)?o.parcelUnbox==="no":o.shipMode==="原箱不拆";
const prMode=v=>v==="yes"?"一般商品／拆箱":v==="no"?"原箱不拆":"代收待確認";
const prChoiceLabels=[["","待確認"],["yes","是"],["no","否"]];
const prChoiceLabel=v=>v==="yes"?"是":v==="no"?"否":"待確認";
const prReady=o=>!prIs(o)||(o.parcelUnbox==="yes"||o.parcelUnbox==="no")&&(o.parcelReinforce==="yes"||o.parcelReinforce==="no")&&prTypes.some(([k])=>k===o.parcelType);
function prChoice(raw){
 const t=String(raw??"").trim().toLowerCase().replace(/\s/g,"");if(!t)return "";
 if(/^(否|no|n|0|不用|不需要|不要)|不拆箱|不拆|原箱|原封|無需|不加強/.test(t))return "no";
 if(/^(是|yes|y|1|需要|要|拆箱|拆封|加強包裝)|需要拆箱|需要加強/.test(t))return "yes";
 return "";
}
function prTrack(raw){
 const t=String(raw??"").trim();return /^(未出貨|尚未出貨|未提供|無單號|無|待補|待提供|之後補|稍後補|n\/?a|[-—－]|不確定|尚未有單號)$/i.test(t)?"":t;
}
function prEta(raw){const t=String(raw??"").trim();if(!t)return "";try{return fiDateValue(t)}catch{return ""}}
const prStates=[["已下單／待到貨","待賣家出貨／集運倉簽收"],["當地集運倉","當地集運倉已簽收"],["國際運輸中","國際運輸中"],["抵台待分貨","抵台待分貨"],["取消／缺貨","取消"]];
function prStatus(o){if(o.sfId)return sfStageLabel(sfState([o]));if(o.status==="已下單／待到貨")return o.inboundTracking?"待集運倉簽收":"待補物流單號";return prStates.find(([s])=>s===o.status)?.[1]||orderStatusLabel(o)}
function prNewRecord(f){
 const country=countries.includes(f.parcelCountry)?f.parcelCountry:"韓國";
 return {parcelService:true,groupId:prGroupId(country),parcelCountry:country,nick:f.nick,lineName:f.lineName||"",title:f.title,parcelChannel:f.parcelChannel||"",parcelEtaRaw:f.parcelEtaRaw||"",sellerShipDate:f.sellerShipDate||prEta(f.parcelEtaRaw),inboundTracking:prTrack(f.inboundTracking),parcelReinforce:f.parcelReinforce||"",parcelUnbox:f.parcelUnbox||"",parcelType:f.parcelType||"17",qty:1,actualQty:"",firstPrice:0,firstOther:0,currency:"TWD",krwUnit:0,rate:1,costTwd:0,payer:"",date:f.date||today(),status:"已下單／待到貨",weight:f.weight??"",shipMode:prMode(f.parcelUnbox),batchId:"",extra2:0,packFee:0,domFee:0,domCost:0,secondReady:false,shipMethod:"賣貨便",shipDate:"",trackingNo:"",note:f.note||""};
}
const prLocked=o=>!!o.sfId||!!o.secondReady||val(o.batchId,"batches")?.status==="已確認"||data.payments.some(p=>paymentTouches(p,o.id));
function prSnapshot(o){return JSON.stringify([o?.updatedAt||"",o?.groupId,o?.nick,o?.title,o?.weight,o?.batchId,o?.sfId,o?.secondReady,o?.status,o?.parcelType,o?.parcelReinforce,o?.parcelUnbox,o?.inboundTracking,o?.parcelSourceRow,o?.parcelSourceStamp,o?.sellerShipDate,o?.parcelEtaRaw,o?.note])}
async function prCommit(plans){
 if(!plans.length)return 0;
 if(!rcSyncReady())throw Error("資料同步中，請稍後再試");
 if(plans.length>350)throw Error("一次最多處理350個包裹，請縮小範圍");
 const now=new Date().toISOString();
 for(const p of plans){const latest=val(p.id,"orders");if(p.old?(!latest||prSnapshot(latest)!==prSnapshot(p.old)):!!latest)throw Error("包裹紀錄已有變更，請重新預覽")}
 const newGroups=[...new Set(plans.map(p=>p.record?.parcelCountry).filter(Boolean))].map(prGroupRecord);
 if(mode==="demo"){
  for(const g of newGroups)if(!val(g.id,"groups"))data.groups.push({...g,createdAt:now,updatedAt:now});
  for(const p of plans){if(p.old){const o=val(p.id,"orders");Object.assign(o,p.patch,{updatedAt:now})}else data.orders.push({...p.record,id:p.id,createdAt:now,updatedAt:now})}
  commitLocal();render();return plans.length;
 }
 if(mode!=="cloud"||!user)throw Error("尚未登入");
 await api.runTransaction(db,async tx=>{
  const refs=plans.map(p=>api.doc(db,"depot_orders",p.id)),gr=newGroups.map(g=>api.doc(db,"depot_groups",g.id));
  const old=await Promise.all([...refs,...gr].map(r=>tx.get(r)));
  for(let i=0;i<plans.length;i++){const p=plans[i],snapshot=old[i];if(p.old?(!snapshot.exists()||prSnapshot(normalizeOrder({...snapshot.data(),id:p.id}))!==prSnapshot(p.old)):snapshot.exists())throw Error("包裹資料已有變更，請重新預覽")}
  for(let i=0;i<newGroups.length;i++){const g=newGroups[i],snapshot=old[plans.length+i];if(snapshot.exists()&&!snapshot.data().receivingGroup)throw Error("代收團務識別衝突，請核對原團務");if(!snapshot.exists())tx.set(gr[i],{...g,createdAt:now,updatedAt:now})}
  for(let i=0;i<plans.length;i++){const p=plans[i];if(p.old)tx.update(refs[i],{...p.patch,updatedAt:now});else tx.set(refs[i],{...p.record,id:p.id,createdAt:now,updatedAt:now})}
 });
 return plans.length;
}
function prEdit(id=""){
 const o=val(id,"orders");if(id&&!prIs(o))throw Error("找不到代收包裹");
 const x=o||{date:today(),parcelCountry:filters.prc||"韓國",parcelType:"17",parcelReinforce:"",parcelUnbox:"",status:"已下單／待到貨"};
 const locked=o&&prLocked(o),original=o?{...o}:null;
 const finances=locked?'<div class="notice">運回分攤或二補已確認，包裹費用、拆箱方式、重量及買家不可直接修改；如需更正請先撤回出貨單／解除分攤確認。</div>'+prDetail(x):columns(select("parcelCountry","代收地區",prCountry(x),countries),select("parcelType","代收費用類別",x.parcelType,prTypes.map(([v,l])=>[v,l])))+columns(field("nick","社群暱稱",x.nick||"","text",{required:true}),field("parcelChannel","購買商品通路",x.parcelChannel||""))+area("title","購買商品及數量",x.title||"")+columns(select("parcelReinforce","拆箱加強包裝服務（每包裹 25 元）",x.parcelReinforce,prChoiceLabels),select("parcelUnbox","是否拆箱運回",x.parcelUnbox,prChoiceLabels))+field("weight","原包裹實際重量（kg）",x.weight??"","number",{min:0,step:"0.001"})+field("lineName","LINE姓名＋IG帳號（內部識別，選填）",x.lineName||"");
 showModal(id?"編輯代收包裹":"新增代收包裹",finances+columns(field("parcelEtaRaw","預計出貨日期／原填寫內容",x.parcelEtaRaw||x.sellerShipDate||""),field("inboundTracking","海外貨運單號",x.inboundTracking||""))+(!locked?columns(field("date","登記日期",x.date||today(),"date",{required:true}),select("status","包裹進度",x.status,prStates)):"")+(o&&(o.parcelReinforceRaw||o.parcelUnboxRaw)?'<div class="notice">原表單回答｜拆箱加強：'+esc(o.parcelReinforceRaw||"—")+'｜拆箱運回：'+esc(o.parcelUnboxRaw||"—")+'</div>':"")+area("note","備註",x.note||""),async f=>{
  if(!o){f.nick=required(f.nick,"社群暱稱");f.title=required(f.title,"購買商品及數量");if(!boDateValid(f.date)||!f.date)throw Error("登記日期無效");nonneg(f,["weight"]);const record={...prNewRecord(f),status:f.status};await prCommit([{id:"parcel_"+uid(),record}]);}
  else{
   const patch={inboundTracking:prTrack(f.inboundTracking),parcelEtaRaw:f.parcelEtaRaw||"",sellerShipDate:prEta(f.parcelEtaRaw),note:f.note||""};
   if(!locked){f.nick=required(f.nick,"社群暱稱");f.title=required(f.title,"購買商品及數量");if(!boDateValid(f.date)||!f.date)throw Error("登記日期無效");nonneg(f,["weight"]);if(o.batchId&&f.parcelCountry!==prCountry(o))throw Error("請先移出運回批次再改代收地區");Object.assign(patch,{nick:f.nick,title:f.title,lineName:f.lineName||"",parcelChannel:f.parcelChannel||"",parcelType:f.parcelType,parcelReinforce:f.parcelReinforce,parcelUnbox:f.parcelUnbox,shipMode:prMode(f.parcelUnbox),weight:f.weight,date:f.date,status:f.status,parcelCountry:f.parcelCountry,groupId:prGroupId(f.parcelCountry)})}
   await prCommit([{id:o.id,old:original,patch,record:{parcelCountry:patch.parcelCountry||prCountry(o)}}]);
  }toast("代收包裹已儲存");
 });
}
function prDetail(o){return '<div class="notice">'+esc(o.nick)+'｜'+esc(o.title)+'｜'+esc(prCountry(o))+'<br>代收類別 '+esc(prTypeLabel(o.parcelType))+'；服務費 '+money(prServiceFee(o))+'；加強包裝費 '+prReinforceLabel(o)+'；拆箱加強 '+prChoiceLabel(o.parcelReinforce)+'；拆箱運回 '+prChoiceLabel(o.parcelUnbox)+'</div>'}
// Sort by a valid expected seller ship date; explicit year/month is sortable by month
// without altering the original text. Unspecified or unparseable dates stay last.
function prEtaSortKey(o){
 const raw=String(o.parcelEtaRaw||o.sellerShipDate||"").trim().normalize("NFKC");
 if(!raw)return "";
 const full=prEta(raw)||prEta(raw.replace(/年/g,"/").replace(/月/g,"/").replace(/日/g,""));
 if(full)return full;
 const m=raw.match(/^(\d{4})(?:年|[./-])(\d{1,2})(?:月(?:初|上旬|中旬|中|下旬|底|末)?)?$/);
 if(m&&Number(m[2])>=1&&Number(m[2])<=12)return m[1]+"-"+m[2].padStart(2,"0")+"-01";
 return "";
}
function prSort(os,mode){
 if(!["ship-asc","ship-desc"].includes(mode))return os;
 const keys=new Map(os.map(o=>[o,prEtaSortKey(o)])),direction=mode==="ship-asc"?1:-1;
 return [...os].sort((a,b)=>{
  const x=keys.get(a),y=keys.get(b);
  if(!x||!y)return x?-1:y?1:0;
  return direction*x.localeCompare(y);
 });
}
function prVisible(){return prSort(byNewest(data.orders.filter(prIs)).filter(o=>matches(filters.prq,o.nick,o.title,o.parcelChannel,o.inboundTracking)&&(!filters.prc||prCountry(o)===filters.prc)&&(!filters.prs||prStatus(o)===filters.prs)&&(!filters.pru||String(o.parcelUnbox||"unknown")===filters.pru)&&(!filters.prb||o.batchId===filters.prb)),filters.prsort)}
function prSortControl(){
 const opts=[["","登記日期（新到舊）"],["ship-asc","預計出貨日期（早到晚）"],["ship-desc","預計出貨日期（晚到早）"]];
 return '<div class="form-group"><label for="prSort">排列方式</label><select id="prSort" data-filter="prsort">'+opts.map(([v,l])=>'<option value="'+esc(v)+'" '+((filters.prsort||"")===v?"selected":"")+'>'+esc(l)+'</option>').join("")+'</select></div>';
}
function prPage(){
 const all=data.orders.filter(prIs),os=prVisible(),live=all.filter(o=>!sfClosed(o)),stats=[metric("代收包裹",String(live.length),"尚未完成"),metric("待補物流單號",String(live.filter(o=>!o.inboundTracking&&o.status==="已下單／待到貨").length)),metric("集運倉已簽收",String(live.filter(o=>o.status==="當地集運倉").length)),metric("抵台待分貨",String(live.filter(o=>o.status==="抵台待分貨"&&!o.sfId).length))];
 const headCols=["勾選","社群暱稱","代收地區","購買通路","包裹內容物／數量","預計出貨日期","海外貨運單號","拆箱加強","拆箱運回","代收服務費","加強包裝費","包材","原包裹重量","運回批次","包裹狀態","操作"];
 for(const id of [...prSelection])if(!os.some(o=>o.id===id&&!prLocked(o)&&!sfClosed(o)))prSelection.delete(id);
 const body=os.map(o=>'<tr><td class="pr-check"><input type="checkbox" class="pr-pick" data-pr-id="'+esc(o.id)+'" aria-label="選取 '+esc(o.nick)+'" '+(prSelection.has(o.id)?"checked":"")+' '+(prLocked(o)||sfClosed(o)?"disabled":"")+'></td><th class="pr-buyer" scope="row"><button class="pr-buyer-edit" type="button" data-action="pr-edit" data-id="'+esc(o.id)+'" title="'+esc(o.nick)+'｜點擊編輯">'+esc(o.nick)+'</button></th>'+sfCells([esc(prCountry(o)),esc(o.parcelChannel||"—"),esc(o.title),esc(o.parcelEtaRaw||o.sellerShipDate||"未填"),esc(o.inboundTracking||"待補"),esc(prChoiceLabel(o.parcelReinforce)),badge(prChoiceLabel(o.parcelUnbox),o.parcelUnbox==="no"?"warn":""),(o.parcelType==="自己人"?"自己人｜":"")+money(prServiceFee(o)),prReinforceLabel(o),prNeedsPack(o)?"同寄件單 $20":prReady(o)?"免包材":"待確認",num(o.weight)>0?bsKg(o.weight):"未秤重",esc(o.batchId?batchName(o):"尚未分配"),badge(prStatus(o),sfShipped(o.status)?"good":""),btn("編輯","pr-edit",o.id)+(o.sfId?"":btn("刪除","del-orders",o.id))])+'</tr>').join("");
 const status=[...new Set(all.map(prStatus))].sort();
 return head("代收管理","萬用代收表單一列對應一個原始包裹；海外貨運單號與國內出貨進度分開。",btn("同步萬用代收表單","pr-import","","primary")+btn("＋ 新增代收包裹","pr-edit"))+
 '<div class="metrics pr-metrics">'+stats.join("")+'</div><div class="card filters">'+filterInput("prq","搜尋","暱稱／內容物／單號")+filterSelect("prc","地區",countries)+filterSelect("prs","包裹狀態",status)+filterSelect("prb","運回批次",listBatches().filter(([id])=>all.some(o=>o.batchId===id)))+filterSelect("pru","拆箱運回",[["yes","是"],["no","否"],["unknown","待確認"]])+prSortControl()+'</div><section class="ot-card"><div class="ot-group-head"><h3>代收包裹總表</h3><strong>'+os.length+' 個包裹｜服務費 ' +money(sum(os,prServiceFee))+'｜加強包裝費 '+money(sum(os,prReinforceAmount))+'</strong></div><div class="sf-bulk-toolbar"><label class="checkbox-line"><input type="checkbox" id="prAll" '+(os.filter(o=>!prLocked(o)&&!sfClosed(o)).length&&os.filter(o=>!prLocked(o)&&!sfClosed(o)).every(o=>prSelection.has(o.id))?"checked":"")+'> 全選目前清單</label><span id="prCount">已選 '+prSelection.size+' 個</span>'+btn("批量更新包裹狀態","pr-status")+' '+btn("加入運回","pr-batch")+'</div>'+(os.length?'<div class="ot-scroll"><table class="ot-table pr-table"><thead><tr>'+headCols.map((h,i)=>'<th scope="col"'+(i===0?' class="pr-check"':i===1?' class="pr-buyer"':"")+'>'+esc(h)+'</th>').join("")+'</tr></thead><tbody>'+body+'</tbody></table></div>':empty("尚無代收包裹，請同步萬用代收表單或新增。"))+'</section>';
}
const prSelection=new Set();
function prUpdateCount(){const t=$("#prCount");if(t)t.textContent="已選 "+prSelection.size+" 個"}
document.addEventListener("change",e=>{
 const x=e.target;if(x.id==="prAll"){prSelection.clear();for(const o of prVisible().filter(o=>!prLocked(o)&&!sfClosed(o)))if(x.checked)prSelection.add(o.id);for(const cb of $$("[data-pr-id]"))if(!cb.disabled)cb.checked=x.checked;prUpdateCount()}
 else if(x.dataset?.prId){if(x.checked)prSelection.add(x.dataset.prId);else prSelection.delete(x.dataset.prId);prUpdateCount()}
});
const prSelected=()=>prVisible().filter(o=>prSelection.has(o.id)&&!prLocked(o)&&!sfClosed(o));
function prBulkStatus(){const os=prSelected();if(!os.length)throw Error("請先勾選包裹");showModal("批量更新包裹狀態",'<div class="notice">'+os.length+' 個包裹</div>'+select("status","包裹進度","當地集運倉",prStates),async f=>{await prCommit(os.map(o=>({id:o.id,old:{...o},patch:{status:f.status}})));prSelection.clear();toast("已更新包裹狀態")})}
function prBulkBatch(){
 const os=prSelected();if(!os.length)throw Error("請先勾選包裹");if(new Set(os.map(prCountry)).size!==1)throw Error("請先依代收地區篩選");
 const c=prCountry(os[0]),drafts=data.batches.filter(b=>b.status!=="已確認"&&countryOf(b)===c);
 if(!drafts.length){bsEditBatch("",prGroupId(c),false,os.map(o=>o.id));return}
 showModal("加入運回批次",'<div class="notice">'+os.length+' 個包裹；將保留既有其他訂單。未秤重的包裹可稍後補重。</div>'+select("batchId","運回批次",drafts[0].id,drafts.map(b=>[b.id,b.name])),async f=>{const b=val(f.batchId,"batches");if(!b||b.status==="已確認")throw Error("請選擇草稿批次");if(os.some(o=>boBatchReason(o,b)))throw Error("部分包裹已在其他批次或不可修改");await boCommitChanges(os.map(o=>({id:o.id,original:{...o},patch:{batchId:b.id}})),b.id);prSelection.clear();toast("已加入運回批次")})
}
