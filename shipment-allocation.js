"use strict";
// Whole-shipment weight is authoritative. Product ratios are relative, not measured parcel weights.
const bsBulk=b=>b?.method==="bulk";
const bsWeight=b=>Number(b?.totalWeight)||0;
const bsIntl=b=>b?.intlMode==="rate"?Math.max(0,Math.round(bsWeight(b)*num(b.intlRate))):Math.max(0,Math.round(num(b?.intl)));
const bsMethod=b=>bsBulk(b)?"整箱總重／商品分攤":b?.method==="weight"?"逐筆重量（舊方式）":"按商品數量（舊方式）";
const bsProductKey=o=>JSON.stringify([o.groupId||"",String(o.title||"未命名商品").trim()]);
function bsProducts(os,b={}){
 const groups=new Map();
 for(const o of os){
  if(orderQty(o)<=0)continue;
  const key=bsProductKey(o);
  if(!groups.has(key))groups.set(key,{key,title:String(o.title||"未命名商品").trim(),groupId:o.groupId,group:groupName(o),items:[],qty:0});
  const g=groups.get(key);g.items.push(o);g.qty+=orderQty(o);
 }
 return [...groups.values()].map(g=>({...g,ratio:b.productWeights?.[g.key]===undefined?1:Number(b.productWeights[g.key])})).sort((a,b)=>a.group.localeCompare(b.group,"zh-Hant")||a.title.localeCompare(b.title,"zh-Hant"));
}
const bsRows=b=>data.orders.filter(o=>o.batchId===b.id&&orderQty(o)>0);
function bsIssue(b,os=bsRows(b)){
 if(!os.length)return "尚無成功購入的運回內容物，請先勾選商品／訂單";
 if(bsBulk(b)&&(!Number.isFinite(Number(b.totalWeight))||bsWeight(b)<=0))return "請先填寫本次運回總重量（大於 0 kg）";
 if(b.intlMode==="rate"&&(bsWeight(b)<=0||b.intlRate===""||b.intlRate==null||!Number.isFinite(Number(b.intlRate))||num(b.intlRate)<0))return "按公斤計價需要有效總重量及每公斤運費";
 if(bsBulk(b)&&bsProducts(os,b).some(p=>!Number.isFinite(p.ratio)||p.ratio<=0))return "商品相對重量必須大於 0";
 if(b.method==="weight"&&os.some(o=>num(o.weight)<=0))return "此批次仍使用舊版逐筆重量分攤；請填重量或改成整箱總重／商品分攤";
 return "";
}
// Largest-remainder rounding: exact integer NT$ across both product and customer levels.
function bsSplit(total,entries){
 if(!Number.isSafeInteger(total)||total<0||!entries.length)return null;
 const denominator=sum(entries,e=>e.weight);
 if(!Number.isFinite(denominator)||denominator<=0||entries.some(e=>!Number.isFinite(e.weight)||e.weight<=0))return null;
 const parts=entries.map(e=>({id:e.id,raw:total*e.weight/denominator}));
 const m=new Map(parts.map(p=>[p.id,Math.floor(p.raw)]));
 let rest=total-[...m.values()].reduce((a,b)=>a+b,0);
 parts.sort((a,b)=>(b.raw%1)-(a.raw%1)||String(a.id).localeCompare(String(b.id)));
 for(let i=0;i<rest;i++)m.set(parts[i%parts.length].id,m.get(parts[i%parts.length].id)+1);
 return m;
}
function bsAllocation(b,os=bsRows(b)){
 if(bsIssue(b,os))return null;
 const total=batchTotal(b);
 if(!bsBulk(b))return bsSplit(total,os.map(o=>({id:o.id,weight:b.method==="weight"?num(o.weight):orderQty(o)})));
 const products=bsProducts(os,b);
 const amounts=bsSplit(total,products.map(p=>({id:p.key,weight:p.qty*p.ratio})));
 if(!amounts)return null;
 const m=new Map();
 for(const p of products){
  const shares=bsSplit(amounts.get(p.key),p.items.map(o=>({id:o.id,weight:orderQty(o)})));
  if(!shares)return null;
  for(const [id,amount] of shares)m.set(id,amount);
 }
 return m;
}
function bsActualAllocation(b){return b.status==="已確認"&&b.allocation?new Map(Object.entries(b.allocation)):bsAllocation(b)}
function bsProductBreakdown(b,os=bsRows(b),a=bsActualAllocation(b)){
 const items=bsProducts(os,b);
 const totalRelative=sum(items,p=>p.qty*p.ratio);
 return items.map(p=>{
  const weight=bsBulk(b)?(bsWeight(b)>0&&totalRelative>0?bsWeight(b)*p.qty*p.ratio/totalRelative:null):b.method==="weight"?sum(p.items,o=>o.weight):bsWeight(b)>0?bsWeight(b)*p.qty/sum(items,x=>x.qty):null;
  const amount=a?sum(p.items,o=>a.get(o.id)):null;
  return {...p,weight,amount,unit:amount===null?null:amount/p.qty};
 });
}
const bsKg=w=>Number(w).toLocaleString("zh-TW",{maximumFractionDigits:3})+" kg";
const bsAverage=n=>"NT$ "+Number(n).toLocaleString("zh-TW",{minimumFractionDigits:0,maximumFractionDigits:2});
function bsProductTable(b,os=bsRows(b),a=bsActualAllocation(b)){
 const items=bsProductBreakdown(b,os,a);
 if(!items.length)return empty("尚未加入運回內容物");
 const sumQty=sum(items,p=>p.qty);
 const header=`<thead><tr><th>運回內容物</th><th class="num">份數</th>${bsBulk(b)?'<th class="num">相對單件重量</th>':""}<th class="num">分攤重量</th><th class="num">平均每件運回費</th><th class="num">運回費合計</th></tr></thead>`;
 const foot=`<tr class="ot-sum-row"><th>合計</th><td class="num">${sumQty}</td>${bsBulk(b)?"<td></td>":""}<td class="num">${bsWeight(b)>0?bsKg(bsWeight(b)):b.method==="weight"?bsKg(sum(os,o=>o.weight)):"—"}</td><td></td><td class="num">${a?money(sum(items,p=>p.amount)):"—"}</td></tr>`;
 const body=items.map(p=>`<tr><td><strong>${esc(p.title)}</strong>${items.some(x=>x.title===p.title&&x.groupId!==p.groupId)?`<small class="ot-line">${esc(p.group)}</small>`:""}</td><td class="num">${p.qty}</td>${bsBulk(b)?`<td class="num">${esc(p.ratio)}×</td>`:""}<td class="num">${p.weight===null?"—":bsKg(p.weight)}</td><td class="num">${p.unit===null?"—":bsAverage(p.unit)}</td><td class="num">${p.amount===null?"—":money(p.amount)}</td></tr>`).join("");
 return `<div class="ot-scroll bs-products"><table class="ot-table data-table">${header}<tbody>${foot}${body}</tbody></table></div>`;
}
function bsPage(){
 const bs=byNewest(data.batches).filter(b=>matches(filters.bq,b.name,b.note,b.tracking,countryOf(b))&&(!filters.bc||countryOf(b)===filters.bc));
 return head("運回／二補","輸入整批總重、運費與運回商品，自動分攤每件商品及各買家的運回費。",btn("＋ 新增運回","batch","","primary"))+
 `<div class="notice">同款商品只要知道整箱總重及實際運費，不必逐筆輸入重量。新增運回後勾選商品／訂單，系統自動依份數及商品相對重量分攤；確認分攤後，才可正式開立二補。</div>
 <div class="card filters">${filterInput("bq","搜尋批次","批次名稱／物流單號")}${filterSelect("bc","運回地區",countries)}</div>
 <div class="stack-list">${bs.map(b=>{
  const os=bsRows(b),items=bsProducts(os,b),a=bsActualAllocation(b),issue=b.status==="已確認"?"":bsIssue(b,os);
  const totalWeight=bsWeight(b)>0?bsWeight(b):b.method==="weight"?sum(os,o=>o.weight):0;
  const pending=os.filter(o=>!o.secondReady).length;
  return `<article class="item-card"><div class="item-title"><div><h3>${esc(b.name)}</h3><p class="muted">${esc(countryOf(b))} · ${date(b.date)} · ${esc(bsMethod(b))} · 代墊：${esc(b.payer||"未設定")}</p></div>${badge(b.status,b.status==="已確認"?"good":"warn")}</div>
  <div class="due-grid"><div><small>本次總重</small><strong>${totalWeight>0?bsKg(totalWeight):"未填"}</strong></div><div><small>國際運費</small><strong>${money(bsIntl(b))}</strong>${b.intlMode==="rate"?`<small>${bsAverage(num(b.intlRate))}／kg</small>`:""}</div><div><small>運回費總額（含境內／其他）</small><strong>${money(batchTotal(b))}</strong></div></div>
  <div class="item-meta"><span>境內運費 <strong>${money(b.krDomestic)}</strong></span><span>其他費用 <strong>${money(b.other)}</strong></span><span>商品 <strong>${items.length} 種・${sum(os,orderQty)} 件</strong></span><span>訂單 <strong>${os.length} 筆</strong></span>${b.tracking?`<span>物流單號 <strong>${esc(b.tracking)}</strong></span>`:""}</div>
  ${issue?`<div class="notice">${esc(issue)}</div>`:""}
  ${bsProductTable(b,os,a)}
  ${items.length>1&&bsBulk(b)?`<p class="small-print">${items.every(p=>p.ratio===1)?"目前各商品預設等重；若混貨重量差異大，可在「編輯總重／運費」調整相對重量。":"分攤重量依商品相對重量比例由實際總重推算。"} 平均每件供參考，實際各筆以整數分攤，合計與運回費一致。</p>`:`<p class="small-print">平均每件供參考，實際各筆以整數分攤，合計與運回費一致。</p>`}
  ${os.length?`<details class="fi-fallback bs-buyer-list"><summary>查看買家分攤及二補預估（${os.length} 筆品項）</summary><div class="ot-scroll"><table class="ot-table data-table"><thead><tr><th>社群暱稱／商品</th><th class="num">份數</th><th class="num">運回分攤</th><th class="num">二補金額</th></tr></thead><tbody>${os.map(o=>`<tr><td>${esc(o.nick)} · ${esc(o.title)}</td><td class="num">${orderQty(o)}</td><td class="num">${a?money(a.get(o.id)||0):"待分攤"}</td><td class="num">${a?money(second(o,true)):"—"}${o.secondReady?"":'<small class="ot-line">未開帳</small>'}</td></tr>`).join("")}</tbody></table></div></details>`:""}
  ${b.note?`<p class="muted">${esc(b.note)}</p>`:""}<div class="item-actions">
  ${b.status==="已確認"?btn("解除確認","unlock",b.id):btn("加入／管理訂單","manage-batch",b.id,"primary")+btn("編輯總重／運費","batch",b.id)+(bsBulk(b)?"":btn("改用整箱分攤","batch-bulk",b.id))}
  ${btn("查看分配訂單","view-batch",b.id)}
  ${b.status==="已確認"?(pending?btn("整批開立二補","batch-open-second",b.id,"primary"):`<span class="badge good">已開立二補</span>`):btn("確認分攤","lock",b.id,"primary")}
  ${btn("刪除","del-batches",b.id)}</div></article>`;
 }).join("")||empty("尚未建立運回批次")}</div>`;
}
function bsEditBatch(id,assignGroupId="",useBulk=false){
 const b=val(id,"batches")||{};
 if(b.status==="已確認"){toast("已確認，請先解除確認再編輯",true);return}
 const rows=id?bsRows(b):[],products=bsProducts(rows,b),method=useBulk?"bulk":b.method||"bulk",intlMode=b.intlMode||(id?"actual":"rate");
 showModal(id?"編輯運回總重／運費":"新增整箱運回",
 field("name","運回名稱",b.name||"","text",{required:true,placeholder:"例如：ELLEMEN 雜誌空運"})+
 columns(select("country","運回地區",id?countryOf(b):countryOf(val(assignGroupId,"groups")),countries),field("date","運回日期",b.date||today(),"date"))+
 columns(select("method","分攤方式",method,[["bulk","整箱總重／依商品數量分攤（推薦）"],["qty","按成功購入數量（舊方式）"],["weight","按逐筆實際重量（舊方式）"]]),field("totalWeight","本次運回總重量（kg）",b.totalWeight??"","number",{min:0,step:"0.001",help:"整批實際總重（含外箱）；尚未取得可先留空，確認分攤前再填。"}))+
 select("intlMode","國際運費計算",intlMode,[["actual","直接輸入實際國際運費"],["rate","按總重量 × 每公斤運費"]])+
 `<div id="bsActualFee">${field("intl","實際國際運費（NT$）",b.intl??0,"number",{min:0,step:1})}</div>
 <div id="bsRateFee">${field("intlRate","每公斤國際運費（NT$/kg）",b.intlRate??"","number",{min:0,step:"0.01"})}</div>`+
 columns(field("krDomestic","境內運費（NT$）",b.krDomestic??0,"number",{min:0,step:1}),field("other","關稅、集運包材／其他（NT$）",b.other??0,"number",{min:0,step:1}))+
 `<div id="bsPreview" class="notice" role="status"></div>
 <div id="bsProductSettings">${products.length?`<div class="field-section">運回內容物與相對重量</div><p class="muted">已勾選的商品及份數自動帶入。同款或等重商品全部維持 1 即可；混貨可調成合適的相對比例（例如雜誌 5、吊飾 1），系統將實際整箱總重依比例分配。</p>
 <div class="ot-scroll bo-table-wrap"><table class="ot-table"><thead><tr><th>商品</th><th>份數</th><th>相對單件重量</th></tr></thead><tbody>${products.map((p,i)=>`<tr><td>${esc(p.title)}${products.some(x=>x.title===p.title&&x.groupId!==p.groupId)?`<small class="ot-line">${esc(p.group)}</small>`:""}</td><td class="ot-num">${p.qty}</td><td><input class="bo-weight" name="bs_ratio_${i}" data-bs-ratio type="number" step="0.001" min="0.001" value="${esc(Number.isFinite(p.ratio)&&p.ratio>0?p.ratio:1)}" aria-label="${esc(p.title)} 相對單件重量"></td></tr>`).join("")}</tbody></table></div>`:`<p class="small-print">建立後會開啟商品／訂單勾選，運回內容物及數量會自動帶入；若需調整混貨的相對重量，再編輯此批次即可。</p>`}</div>`+
 payerField(b.payer)+field("tracking","國際物流單號",b.tracking||"")+area("note","備註",b.note||""),
 async f=>{
  f.name=required(f.name,"運回名稱");
  if(data.batches.some(x=>x.id!==b.id&&x.name===f.name))throw Error("運回名稱已存在，請使用不同名稱");
  nonneg(f,["krDomestic","intl","other","totalWeight","intlRate"]);
  if(id&&rows.some(o=>orderCountry(o)!==f.country))throw Error("此批次含不同地區訂單，請先核對分配再變更地區");
  if(!["bulk","qty","weight"].includes(f.method)||!["actual","rate"].includes(f.intlMode))throw Error("請選擇正確的分攤及運費計算方式");
  const productWeights={...(b.productWeights||{})};
  for(const [i,p] of products.entries()){
   const r=f["bs_ratio_"+i];
   if(r!==undefined&&f.method==="bulk"){if(r===""||!Number.isFinite(Number(r))||Number(r)<=0)throw Error("「"+p.title+"」相對重量必須大於 0");productWeights[p.key]=Number(r)}
   delete f["bs_ratio_"+i];
  }
  const newB={...b,...f,productWeights,status:"草稿"};
  if(newB.intlMode==="rate")newB.intl=bsIntl(newB); // Keep legacy total field consistent; charged total can only change while draft.
  const saved=await save("batches",newB);toast("運回批次已儲存");
  if(!id){if(!val(saved.id,"batches"))data.batches.push(saved);setTimeout(()=>{try{const g=val(assignGroupId,"groups");showBatchManager(saved.id,g&&countryOf(g)===countryOf(saved)?g.id:"")}catch(e){toast(e.message,true)}},0)}
 });
 if(!id)$("#saveModal").textContent="建立並加入訂單";
 const refresh=()=>{
  const mode=$("#f_intlMode").value,method=$("#f_method").value;
  $("#bsActualFee").hidden=mode==="rate";$("#bsRateFee").hidden=mode!=="rate";$("#bsProductSettings").hidden=method!=="bulk";
  const temp={totalWeight:$("#f_totalWeight").value,intlMode:mode,intlRate:$("#f_intlRate").value,intl:$("#f_intl").value,krDomestic:$("#f_krDomestic").value,other:$("#f_other").value};
  $("#bsPreview").textContent="國際運費 "+money(bsIntl(temp))+"｜運回費總額 "+money(batchTotal(temp))+(rows.length?"｜"+sum(rows,orderQty)+" 件內容物":"");
 };
 ["#f_intlMode","#f_method","#f_totalWeight","#f_intlRate","#f_intl","#f_krDomestic","#f_other"].forEach(s=>{$(s).addEventListener("input",refresh);$(s).addEventListener("change",refresh)});refresh();
}
async function bsLockBatch(id){
 const b=val(id,"batches");if(!b||b.status==="已確認")throw Error("此運回批次已確認或不存在");
 if(!rcSyncReady())throw Error("資料同步中，請稍後再試");
 const issue=bsIssue(b);if(issue)throw Error(issue);
 const a=bsAllocation(b);if(!a||!a.size)throw Error("分攤計算失敗，請核對商品及金額");
 const count=sum(bsRows(b),orderQty);
 if(!confirm(`確認鎖定 ${count} 件商品的運回分攤，合計 ${money(batchTotal(b))}？此操作不會自動收款。`))return;
 await save("batches",{...b,status:"已確認",intl:bsIntl(b),allocation:Object.fromEntries(a)});toast("已確認商品運回費分攤")
}
async function bsOpenSecond(id){
 const b=val(id,"batches");if(!b||b.status!=="已確認"||!b.allocation)throw Error("請先確認此批次的運回分攤");
 if(!rcSyncReady())throw Error("資料同步中，請稍後再試");
 const rows=bsRows(b).filter(o=>!o.secondReady);
 if(!rows.length){toast("本批已開立二補");return}
 if(rows.some(o=>!(o.id in b.allocation)))throw Error("部分訂單尚無確認的運回分攤，請先核對");
 if(!confirm(`確認將此運回批次 ${rows.length} 筆訂單正式開立二補？二補金額合計 ${money(sum(rows,o=>second(o,true)))}。不會自動登記收款。`))return;
 const now=new Date().toISOString();
 if(mode==="demo"){
  const ids=new Set(rows.map(o=>o.id));data.orders=data.orders.map(o=>ids.has(o.id)?{...o,secondReady:true,updatedAt:now}:o);commitLocal();render();toast("已整批開立 "+rows.length+" 筆二補");return;
 }
 if(mode!=="cloud"||!user)throw Error("尚未登入");
 let done=0;
 for(let i=0;i<rows.length;i+=350){
  const chunk=rows.slice(i,i+350);
  try{await api.runTransaction(db,async tx=>{
   const br=api.doc(db,"depot_batches",id),refs=chunk.map(o=>api.doc(db,"depot_orders",o.id));
   const snaps=await Promise.all([br,...refs].map(r=>tx.get(r)));
   const batch=snaps[0].exists()?snaps[0].data():null;if(!batch||batch.status!=="已確認"||!batch.allocation)throw Error("運回批次已變更");
   for(let j=0;j<chunk.length;j++){const snap=snaps[j+1];if(!snap.exists()||snap.data().batchId!==id||orderQty(snap.data())<=0||!(chunk[j].id in batch.allocation))throw Error("部分訂單已變更，請重新核對")}
   for(let j=0;j<chunk.length;j++)if(!snaps[j+1].data().secondReady)tx.update(refs[j],{secondReady:true,updatedAt:now});
  });done+=chunk.length}catch(e){throw Error((done?"已處理 "+done+" 筆，請重新核對其餘訂單。":"")+(e.message||"開帳失敗"))}
 }
 toast("已整批開立 "+done+" 筆二補");
}
