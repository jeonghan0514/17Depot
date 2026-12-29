"use strict";
// Build a macro-enabled workbook from the exact uploaded official template.
// Only worksheet data and shared strings are replaced; no VBA code is executed.
const msDefaultMarket="✨17 Depot｜代購站 ♡",msDefaultShipping=38,msSpecLimit=50,msProductLimit=50;
const msMIME="application/vnd.ms-excel.sheet.macroEnabled.12";
const msEnc=new TextEncoder();
const msDec=new TextDecoder();
const msClean=s=>String(s??"").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,"").replace(/\r\n?/g,"\n");
const msWidth=s=>msClean(s).replace(/[&()=;'"<>\\]/g,c=>String.fromCharCode(c.charCodeAt(0)+0xfee0)).replace(/\s+/g," ").trim();
function msCut(value,max){let out="";for(const c of value){if(out.length+c.length>max)break;out+=c}return out.trimEnd()}
function msUnique(raw,max,used){
 const base=msWidth(raw)||"未命名";
 let label=msCut(base,max),n=1;
 while(used.has(label)){
  const suffix="（"+(++n)+"）";
  label=msCut(base,max-suffix.length)+suffix;
 }
 used.add(label);return label;
}
function msSettings(f){
 const market=String(f.marketName??"").trim(),shipping=Number(f.fixedShipping),limit=f.buyerLimit||"不限";
 if(!market||market.length>20||/[\r\n&()=;'"<>\\]/.test(market))throw Error("固定賣場名稱須與賣貨便完全一致，限 20 字且不能使用範本會替換的半形特殊符號");
 if(f.fixedShipping===""||!Number.isInteger(shipping)||shipping<0||shipping>100)throw Error("固定運費須為 0～100 元整數");
 if(!["不限","需有成交記錄"].includes(limit))throw Error("買家成交限制不符範本");
 const note=msClean(f.marketNote||"").trim();
 if(note.length>3000)throw Error("賣場描述最多 3000 字");
 return {market,shipping,limit,note};
}
function msBuildProducts(parcels){
 const byGroup=new Map(),ids=new Set();
 for(const rows of parcels){
  if(!sfEligible("export",rows))throw Error("部分出貨單已上架、寄件或有收款，請重新勾選");
  const o=rows[0],total=sfTotals(rows).amount;
  if(ids.has(o.sfId))throw Error("出貨單重複勾選");ids.add(o.sfId);
  if(!Number.isInteger(total)||total<1||total>20000)throw Error("「"+o.nick+"」二補 "+money(total)+" 超出範本單規格價格限制 NT$1～20,000，請先處理後再匯出");
  if(!byGroup.has(o.groupId))byGroup.set(o.groupId,{name:groupName(o),items:[]});
  byGroup.get(o.groupId).items.push({id:o.sfId,nick:o.nick,total,batch:sfBatchLabel(rows),details:sfSummary(rows)});
 }
 if(!byGroup.size)throw Error("請先勾選待建立賣貨便的買家");
 const products=[],names=new Set();
 for(const {name,items} of byGroup.values()){
  // Keep aliases unique for each group even when the template forces it into several products.
  const specNames=new Set();
  const specs=items.map(i=>({...i,label:msUnique(i.nick,25,specNames)}));
  const parts=Math.ceil(specs.length/msSpecLimit);
  for(let i=0;i<parts;i++){
   const suffix=parts>1?"（"+(i+1)+"）":"";
   const title=msUnique(msCut(msWidth(name),60-suffix.length)+suffix,60,names);
   const description=msCut(msClean(name)+" 二補｜請選擇自己的社群暱稱下單。金額已含本次運回費、應併尾款與其他費用，以及包材費20元。賣貨便國內運費另計。",2000);
   products.push({name:title,group:name,description,specs:specs.slice(i*msSpecLimit,(i+1)*msSpecLimit)});
  }
 }
 return products;
}
const msFiles=products=>Array.from({length:Math.ceil(products.length/msProductLimit)},(_,i)=>products.slice(i*msProductLimit,(i+1)*msProductLimit));
const msXml=s=>msClean(s).replace(/_x([0-9a-f]{4})_/gi,"_x005F_x$1_").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
function msDecode64(s){return Uint8Array.from(atob(s),c=>c.charCodeAt(0))}
function msZip(entries){
 // ZIP store (no compression). All original macro/format streams are byte-preserved.
 const enc=msEnc,table=msZip.crc||(msZip.crc=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0}));
 const crc32=bytes=>{let c=0xffffffff;for(const b of bytes)c=table[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0};
 const local=[],central=[];let offset=0,centralSize=0;
 for(const [filename,bytes] of entries){
  const name=enc.encode(filename),crc=crc32(bytes),l=new Uint8Array(30+name.length),lv=new DataView(l.buffer);
  lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint16(6,0x800,true);lv.setUint16(12,0x21,true);
  lv.setUint32(14,crc,true);lv.setUint32(18,bytes.length,true);lv.setUint32(22,bytes.length,true);lv.setUint16(26,name.length,true);l.set(name,30);
  const c=new Uint8Array(46+name.length),cv=new DataView(c.buffer);
  cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0x800,true);cv.setUint16(14,0x21,true);
  cv.setUint32(16,crc,true);cv.setUint32(20,bytes.length,true);cv.setUint32(24,bytes.length,true);cv.setUint16(28,name.length,true);cv.setUint32(42,offset,true);c.set(name,46);
  local.push(l,bytes);central.push(c);offset+=l.length+bytes.length;centralSize+=c.length;
 }
 const end=new Uint8Array(22),ev=new DataView(end.buffer);ev.setUint32(0,0x06054b50,true);ev.setUint16(8,entries.length,true);ev.setUint16(10,entries.length,true);ev.setUint32(12,centralSize,true);ev.setUint32(16,offset,true);
 const out=new Uint8Array(offset+centralSize+22);let pos=0;
 for(const b of [...local,...central,end]){out.set(b,pos);pos+=b.length}
 return out;
}
function msWorkbook(products,settings){
 if(products.length<1||products.length>msProductLimit||products.some(p=>!p.specs.length||p.specs.length>msSpecLimit))throw Error("賣貨便每賣場最多50個商品，每商品最多50個規格");
 const parts=new Map(Object.entries(MYSHIP_TEMPLATE_PARTS).map(([k,v])=>[k,msDecode64(v)]));
 const get=k=>msDec.decode(parts.get(k)),set=(k,v)=>parts.set(k,msEnc.encode(v));
 let sst=get("xl/sharedStrings.xml"),unique=Number(sst.match(/uniqueCount="(\d+)"/)?.[1]);
 if(!Number.isInteger(unique))throw Error("範本共用字串格式異常");
 const additions=[],added=new Map();
 const shared=v=>{v=String(v);if(!added.has(v)){added.set(v,unique+additions.length);additions.push('<si><t xml:space="preserve">'+msXml(v)+'</t></si>')}return added.get(v)};
 const column=i=>String.fromCharCode(65+i);
 function replaceRows(n,width,rows){
  const name="xl/worksheets/sheet"+n+".xml",old=get(name);
  const header=(old.match(/<sheetData>([\s\S]*?)<\/sheetData>/)?.[1]||"").match(/<row\b[^>]*\br="[1-6]"[^>]*>[\s\S]*?<\/row>/g);
  if(!header||header.length!==6)throw Error("範本表頭格式異常");
  const sample=old.match(/<row r="7"[\s\S]*?<\/row>/)?.[0]||"";
  const styles=new Map([...sample.matchAll(/<c r="([A-Z]+)7" s="(\d+)"/g)].map(m=>[m[1],m[2]==="49"?"46":m[2]]));
  const body=rows.map((r,i)=>{
   const rowNum=i+7;
   return '<row r="'+rowNum+'" spans="1:'+width+'" ht="27">'+Array.from({length:width},(_,j)=>{
    const col=column(j),style=styles.get(col)||"46",value=r[j];
    return '<c r="'+col+rowNum+'" s="'+style+'"'+(value===undefined||value===null||value===""?"/>":' t="s"><v>'+shared(value)+'</v></c>');
   }).join("")+'</row>';
  }).join("");
  const xml=old.replace(/<sheetData>[\s\S]*?<\/sheetData>/,"<sheetData>"+header.join("")+body+"</sheetData>").replace(/<dimension ref="[^"]+"\s*\/>/,'<dimension ref="A1:'+column(width-1)+(rows.length+6)+'"/>');
  set(name,xml);
 }
 const market=["常溫",settings.market,"",settings.note,settings.limit,"","","","","",String(settings.shipping)];
 replaceRows(1,20,[market]);
 const rows=[];
 for(const p of products){
  p.specs.forEach((s,i)=>{
   // Official template continuation rows retain E/F/G only; full product info is on the first row.
   rows.push(i===0?[settings.market,p.name,"",p.description,s.label,"1",String(s.total),"","新品","1","1"]:["","","","",s.label,"1",String(s.total)]);
  });
 }
 replaceRows(2,13,rows);
 replaceRows(3,16,[]);
 // Preserve original strings (instructions, formatting and references), append values as text.
 const count=[1,2,3,4].reduce((n,i)=>n+(get("xl/worksheets/sheet"+i+".xml").match(/<c\b[^>]*\bt="s"/g)||[]).length,0);
 sst=sst.replace(/\bcount="\d+"/,'count="'+count+'"').replace(/\buniqueCount="\d+"/,'uniqueCount="'+(unique+additions.length)+'"').replace("</sst>",()=>additions.join("")+"</sst>");
 set("xl/sharedStrings.xml",sst);
 return msZip([...parts]);
}
function msExportModal(){
 const selected=sfSelected("export");
 if(!selected.length)throw Error("請先勾選尚未貼上賣場連結的買家");
 const products=msBuildProducts(selected),files=msFiles(products),aliases=products.flatMap(p=>p.specs.map(s=>({...s,product:p.name}))),changed=aliases.filter(s=>s.nick!==s.label);
 const split=products.some(p=>products.filter(q=>q.group===p.group).length>1);
 const selectedGroups=new Set(selected.map(r=>r[0].groupId));
 const existing=data.orders.some(o=>o.sfId&&o.sfLink&&selectedGroups.has(o.groupId));
 const info='<div class="notice">'+selected.length+' 位／張出貨單｜'+products.length+' 個商品｜'+files.length+' 份官方 .xlsm｜二補合計 '+money(sum(selected,r=>sfTotals(r).amount))+'。每個暱稱規格庫存 1，金額包含一次20元包材；固定運費另外設定。</div>';
 const alerts=(existing?'<div class="notice">本次有團務已曾貼上賣場連結；若要為既有同名商品追加規格，請核對賣貨便的匯入結果，避免重複上架。</div>':"")+(split?'<p class="small-print">超過50個規格的團務，依範本限制自動分為同團務（1）、（2）等商品。</p>':"")+(changed.length?'<p class="small-print">有 '+changed.length+' 個暱稱因重複、特殊字元或長度限制調整規格名稱，請核對下方對照。</p>':"")+(files.length>1?'<p class="small-print">超過50個商品，下載 ZIP（內含多份 .xlsm）。賣貨便是否允許分次追加到同名既有賣場，請依實際上架畫面操作。</p>':"");
 const preview='<details open><summary>檢查商品／規格／價格</summary>'+sfTable(["商品（團務）","運回批次","原社群暱稱","賣貨便規格","價格"],aliases.map(s=>"<tr>"+sfCells([esc(s.product),esc(s.batch),esc(s.nick),esc(s.label),money(s.total)])+"</tr>").join(""))+"</details>";
 showModal("下載賣貨便商品批次上架表單",info+field("marketName","固定賣場名稱",msDefaultMarket,"text",{required:true,help:"必須與賣貨便使用的賣場名稱一致，20字以內。"})+columns(field("fixedShipping","固定運費（NT$）",msDefaultShipping,"number",{min:0,max:100,step:1,required:true}),select("buyerLimit","買家成交限制","不限",["不限","需有成交記錄"]))+area("marketNote","賣場描述（選填）","")+alerts+preview+'<p class="small-print">沿用官方 v2.0 巨集範本，不自動標記上架成功。如賣貨便要求 Excel 驗證，請先用原範本「驗證」再上傳。</p>',async f=>{
  const settings=msSettings(f),fresh=sfSelected("export");
  const snap=r=>JSON.stringify([r[0].sfId,sfTotals(r).amount,r[0].nick,r[0].groupId,groupName(r[0])]);
  if(fresh.length!==selected.length||fresh.some((r,i)=>snap(r)!==snap(selected[i])))throw Error("買家名單／二補金額已變更，請重新開啟匯出確認");
  const batches=msFiles(msBuildProducts(fresh));
  const date=String(today()).replace(/[^\d]/g,""),filename="17Depot_賣貨便商品批次上架_"+date;
  const workbooks=batches.map((p,i)=>[filename+(batches.length>1?"_"+String(i+1).padStart(2,"0"):"")+".xlsm",msWorkbook(p,settings)]);
  if(workbooks.length===1)dl(workbooks[0][0],workbooks[0][1],msMIME);
  else dl(filename+".zip",msZip(workbooks),"application/zip");
  toast("已下載 "+workbooks.length+" 份賣貨便上傳表單；尚未變更出貨進度");
 });
 $("#saveModal").textContent="下載表單";
}
