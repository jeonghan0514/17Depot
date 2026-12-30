"use strict";
const prHeaders={stamp:"時間戳記",nick:"你的社群暱稱",line:"LINE姓名+IG帳號",channel:"購買商品通路",title:"購買商品及數量",eta:"預計出貨日期",reinforce:"是否需要拆箱加強包裝服務",tracking:"貨運單號",unbox:"是否拆箱運回"};
const prNorm=x=>String(x??"").normalize("NFKC").trim().replace(/\s+/g,"").toLowerCase();
function prMap(headers){const m={};for(const [k,v] of Object.entries(prHeaders)){m[k]=headers.findIndex(h=>prNorm(h)===prNorm(v));if(m[k]<0&&k!=="line")throw Error("缺少表單欄位："+v)}return m}
async function prImportPlan(headers,rows,source,country,existing=data.orders.filter(prIs)){
 const m=prMap(headers),origin=source?.type==="google"?"google:"+source.id+":"+source.sheetId:"paste:"+fiHash(headers.map(prNorm).join("|"));
 const plans=[],errors=[],warnings=[],seen=new Set();
 for(const row of rows){
  const cell=k=>String(row.cells[m[k]]??"").trim(),stamp=cell("stamp"),nick=cell("nick"),line=cell("line"),title=cell("title"),channel=cell("channel");
  try{
   if(!stamp||!nick||!title)throw Error("缺少時間戳記、社群暱稱或商品內容");
   const date=fiDateValue(stamp),identity=await fiDigest(JSON.stringify([nick,line,channel,title].map(prNorm)));
   const same=existing.filter(o=>o.parcelSourceIdentity===identity&&o.parcelSourceStamp===stamp);
   const rowMatches=source?.type==="google"?existing.filter(o=>o.parcelSourceOrigin===origin&&o.parcelSourceRow===row.n):[];
   let old=same.length===1?same[0]:null;
   if(same.length>1)throw Error("相同填單識別有多筆紀錄，請人工核對");
   if(!old&&rowMatches.length===1&&rowMatches[0].parcelSourceIdentity===identity)old=rowMatches[0];
   if(!old&&rowMatches.length)throw Error("原工作表列內容已改動或移位，請核對避免重複");
   if(!old&&source?.type!=="google"&&existing.some(o=>o.parcelSourceIdentity===identity))throw Error("有相同包裹內容但時間不同，請從 Google 原工作表同步");
   const reinforce=prChoice(cell("reinforce")),unbox=prChoice(cell("unbox")),tracking=prTrack(cell("tracking")),eta=cell("eta");
   const raw={parcelReinforceRaw:cell("reinforce"),parcelUnboxRaw:cell("unbox")};
   const id=old?.id||"parcel_"+await fiDigest(JSON.stringify([origin,row.n,stamp,identity]));
   if(seen.has(id)||!old&&existing.some(o=>o.id===id))throw Error("重複回覆，請核對");
   seen.add(id);
   if(old){
    const patch={...raw,parcelSourceStamp:stamp,parcelSourceIdentity:identity};
    if(source?.type==="google")Object.assign(patch,{parcelSourceOrigin:origin,parcelSourceRow:row.n});
    if(tracking)patch.inboundTracking=tracking;
    if(eta)Object.assign(patch,{parcelEtaRaw:eta,sellerShipDate:prEta(eta)});
    if(!prLocked(old)){
     if(reinforce)patch.parcelReinforce=reinforce;
     if(unbox)Object.assign(patch,{parcelUnbox:unbox,shipMode:prMode(unbox)});
    }else if(reinforce&&reinforce!==old.parcelReinforce||unbox&&unbox!==old.parcelUnbox)warnings.push("第 "+row.n+" 列：已確認費用，保留原拆箱設定。");
    const changed=Object.entries(patch).some(([k,v])=>String(old[k]??"")!==String(v??""));
    if(changed)plans.push({id,old:{...old},patch,row:row.n,record:{parcelCountry:prCountry(old)}});
   }else{
    const record={...prNewRecord({nick,lineName:line,title,parcelChannel:channel,parcelEtaRaw:eta,inboundTracking:tracking,parcelReinforce:reinforce,parcelUnbox:unbox,parcelCountry:country,date}),...raw,parcelSourceOrigin:origin,parcelSourceRow:row.n,parcelSourceStamp:stamp,parcelSourceIdentity:identity};
    plans.push({id,record,row:row.n});
   }
  }catch(e){errors.push("第 "+row.n+" 列："+e.message)}
 }
 return {plans,errors,warnings,unchanged:rows.length-plans.length-errors.length};
}
function prImportRender(){
 const el=fiEl("fiMap");
 try{prMap(fi.headers)}catch(e){el.innerHTML="";fiErr(e.message);return}
 el.innerHTML='<div class="field-section">代收欄位已自動配對</div><div class="notice">新包裹預設 17 類別（服務費 20 元），可於預覽逐筆改為非 17（40 元）或自己人（0 元）。兩個拆箱欄分開保留。重新讀取原列即可同步後補的貨運單號；已確認的費用不會重算。</div>'+select("prCountry","新包裹代收地區","韓國",countries)+'<button type="button" class="btn primary" id="prPreviewBtn">預覽同步結果</button>';
 const country=$("#f_prCountry");country.onchange=fiInvalidate;
 fiEl("prPreviewBtn").onclick=async()=>{
  fiInvalidate();fiErr("");try{
   const session=fi.session,p=await prImportPlan(fi.headers,fi.rows,fi.source,country.value);if(fi.session!==session)return;
   fi.preview=p;const fresh=p.plans.filter(x=>!x.old).length;
   fiEl("fiPreview").innerHTML='<div class="notice">新增 '+fresh+' 個｜更新 '+(p.plans.length-fresh)+' 個｜無變更 '+p.unchanged+' 個'+(p.errors.length?'｜需核對 '+p.errors.length+' 列':'')+'</div>'+[...p.errors,...p.warnings].map(x=>'<p class="auth-message">'+esc(x)+'</p>').join("")+(p.plans.length?sfTable(["列","操作","暱稱","內容物","預計出貨","貨運單號","拆箱加強","拆箱運回","代收類別"],p.plans.map((x,i)=>{const r=x.old?{...x.old,...x.patch}:x.record;const type=x.old?esc(prTypeLabel(r.parcelType)):'<select data-pr-type="'+i+'">'+prTypes.map(([v,l])=>'<option value="'+esc(v)+'" '+(v===r.parcelType?"selected":"")+'>'+esc(l)+'</option>').join("")+'</select>';return "<tr>"+sfCells([x.row,x.old?"更新":"新增",esc(r.nick),esc(r.title),esc(r.parcelEtaRaw||"—"),esc(r.inboundTracking||"待補"),esc(prChoiceLabel(r.parcelReinforce)),esc(prChoiceLabel(r.parcelUnbox)),type])+"</tr>"}).join("")):"");
   fiEl("saveModal").disabled=!!p.errors.length||!p.plans.length||p.plans.length>350;
   if(p.plans.length>350)fiErr("請縮小讀取範圍，每次最多 350 筆變更。");
   currentModal=async()=>{if(fi.preview!==p||p.errors.length)throw Error("請重新預覽");for(const el of $$("[data-pr-type]"))p.plans[Number(el.dataset.prType)].record.parcelType=el.value;await prCommit(p.plans);toast("同步完成："+fresh+" 個新增、"+(p.plans.length-fresh)+" 個更新")};
  }catch(e){fiErr(e.message)}
 };
}
