"use strict";
// Build a macro-enabled workbook from the exact uploaded official template.
// Only worksheet data and shared strings are replaced; no VBA code is executed.
const msDefaultMarket="✨17 Depot｜代購站 ♡",msSpecLimit=50,msProductLimit=50;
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
// Purchasing products retain their original group name. Receiving products are
// scoped to the actual international batch, not the shared country group.
const msGroupKey=o=>JSON.stringify(prIs(o)?["receiving",o.batchId||""]:["purchase",o.groupId||""]);
function msGroupInfo(rows){
 const o=rows[0],key=msGroupKey(o),receiving=prIs(o);
 if(rows.some(x=>msGroupKey(x)!==key))throw Error("出貨單包含不同運回批次或團務，請重新核對");
 if(!receiving)return {key,name:groupName(o),receiving};
 const b=val(o.batchId,"batches"),name=String(b?.name??"").trim();
 if(!o.batchId||!name)throw Error("「"+o.nick+"」找不到代收運回批次名稱，請先確認運回紀錄");
 return {key,name:name+"二補",receiving};
}
function msReceivingTitle(batch,suffix,used){
 const base=msWidth(batch)||"未命名運回";
 let n=1,label;
 do{const extra=n>1?"（"+n+"）":"";label=msCut(base,60-2-suffix.length-extra.length)+"二補"+suffix+extra;n++}while(used.has(label));
 used.add(label);return label;
}
function msBuildProducts(parcels){
 const byGroup=new Map(),ids=new Set();
 for(const rows of parcels){
  if(!sfExportEligible(rows))throw Error("部分出貨單已上架、寄件或有收款，請重新勾選");
  const o=rows[0],total=sfProductAmount(rows);
  if(ids.has(o.sfId))throw Error("出貨單重複勾選");ids.add(o.sfId);
  if(total===0)throw Error("「"+o.nick+"」的二補商品金額為 0 元，包材請另下；官方範本最低價格 1 元，請取消勾選此買家後再匯出。");
  if(!Number.isInteger(total)||total<1||total>20000)throw Error("「"+o.nick+"」賣場商品金額 "+money(total)+" 超出範本單規格價格限制 NT$1～20,000，請先處理後再匯出");
  const group=msGroupInfo(rows);
  if(!byGroup.has(group.key))byGroup.set(group.key,{...group,items:[]});
  byGroup.get(group.key).items.push({id:o.sfId,nick:o.nick,total,batch:sfBatchLabel(rows),details:sfSummary(rows)});
 }
 if(!byGroup.size)throw Error("請先勾選待建立賣貨便的買家");
 const products=[],names=new Set();
 for(const {key,name,items,receiving} of byGroup.values()){
  // Keep aliases unique for each group even when the template forces it into several products.
  const specNames=new Set();
  const specs=items.map(i=>({...i,label:msUnique(i.nick,25,specNames)}));
  const parts=Math.ceil(specs.length/msSpecLimit);
  for(let i=0;i<parts;i++){
   const suffix=parts>1?"（"+(i+1)+"）":"";
   // Retain the requested "二補" suffix even when the batch name needs truncation.
   const title=receiving?msReceivingTitle(name.slice(0,-2),suffix,names):msUnique(msCut(msWidth(name),60-suffix.length)+suffix,60,names);
   const description=receiving?title:msCut(msClean(name)+" 二補｜請選擇自己的社群暱稱下單。金額已含本次運回費、代收服務費（如適用）、應併尾款與其他費用。如需包材，20元請另外下單，賣貨便國內運費另計。",2000);
   products.push({name:title,group:name,key,description,specs:specs.slice(i*msSpecLimit,(i+1)*msSpecLimit)});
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
function msWorkbook(products){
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
  const styles=new Map([...sample.matchAll(/<c r="([A-Z]+)7" s="(\d+)"/g)].map(m=>[m[1],m[2]]));
  const body=rows.map((r,i)=>{
   const rowNum=i+7;
   return '<row r="'+rowNum+'" spans="1:'+width+'" ht="27">'+Array.from({length:width},(_,j)=>{
    const col=column(j),style=styles.get(col)||"38",value=r[j];
    return '<c r="'+col+rowNum+'" s="'+style+'"'+(value===undefined||value===null||value===""?"/>":' t="s"><v>'+shared(value)+'</v></c>');
   }).join("")+'</row>';
  }).join("");
  const xml=old.replace(/<sheetData>[\s\S]*?<\/sheetData>/,"<sheetData>"+header.join("")+body+"</sheetData>").replace(/<dimension ref="[^"]+"\s*\/>/,'<dimension ref="A1:'+column(width-1)+(rows.length+6)+'"/>');
  set(name,xml);
 }
 const rows=[];
 for(const p of products){
  p.specs.forEach((s,i)=>{
   // The new template's example uses continuation rows: D/E/F are spec, quantity and price.
   rows.push(i===0?[p.name,"",p.description,s.label,"1",String(s.total),"","新品","1","1"]:["","","",s.label,"1",String(s.total)]);
  });
 }
 replaceRows(1,12,rows);
 replaceRows(2,15,[]);
 // Preserve original strings (instructions, formatting and references), append values as text.
 const count=[1,2,3].reduce((n,i)=>n+(get("xl/worksheets/sheet"+i+".xml").match(/<c\b[^>]*\bt="s"/g)||[]).length,0);
 sst=sst.replace(/\bcount="\d+"/,'count="'+count+'"').replace(/\buniqueCount="\d+"/,'uniqueCount="'+(unique+additions.length)+'"').replace("</sst>",()=>additions.join("")+"</sst>");
 set("xl/sharedStrings.xml",sst);
 return msZip([...parts]);
}
function msExportModal(){
 const selected=sfSelected("export");
 if(!selected.length)throw Error("請先勾選待上架的買家");
 const products=msBuildProducts(selected),files=msFiles(products),aliases=products.flatMap(p=>p.specs.map(s=>({...s,product:p.name}))),changed=aliases.filter(s=>s.nick!==s.label);
 const split=products.some(p=>products.filter(q=>q.key===p.key).length>1);
 const selectedGroups=new Set(selected.map(r=>msGroupKey(r[0])));
 const existing=data.orders.some(o=>o.sfId&&!sfExportEligible(sfParcel(o.sfId))&&selectedGroups.has(msGroupKey(o)));
 const snap=r=>JSON.stringify([r[0].sfId,sfProductAmount(r),sfTotals(r).pack,r[0].nick,msGroupInfo(r)]);
 const expected=selected.map(snap);
 const info='<div class="notice">'+selected.length+' 位／張出貨單｜'+products.length+' 個商品｜'+files.length+' 份官方 .xlsm｜上架金額合計 '+money(sum(selected,sfProductAmount))+'。包材費由買家另下，不加進價格；每個暱稱規格庫存 1。國內運費沿用既有賣場設定，不加入商品金額。</div>';
 const alerts=(existing?'<div class="notice">本次有團務或代收運回批次已有其他上架／出貨紀錄；若要為既有同名商品追加規格，請核對賣貨便的匯入結果，避免重複上架。</div>':"")+(split?'<p class="small-print">超過50個規格的團務／代收運回批次，依範本限制自動分為（1）、（2）等商品。</p>':"")+(changed.length?'<p class="small-print">有 '+changed.length+' 個暱稱因重複、特殊字元或長度限制調整規格名稱，請核對下方對照。</p>':"")+(files.length>1?'<p class="small-print">超過50個商品，下載 ZIP（內含多份 .xlsm）。請依序將各份檔案上傳到既有賣場。</p>':"");
 const preview='<details open><summary>檢查商品／規格／價格</summary>'+sfTable(["商品名稱","運回批次","原社群暱稱","賣貨便規格","價格（不含包材）"],aliases.map(s=>"<tr>"+sfCells([esc(s.product),esc(s.batch),esc(s.nick),esc(s.label),money(s.total)])+"</tr>").join(""))+"</details>";
 showModal("下載賣貨便批次新增商品表單",info+'<div class="notice">請到既有賣場「'+esc(msDefaultMarket)+'」的批次新增商品功能上傳。新版範本不含賣場名稱及固定運費欄。代收商品名稱與備註皆使用「運回名稱＋二補」。</div>'+alerts+preview+'<p class="small-print">使用妳提供的官方 v1.1 XLSM 巨集範本。下載不等於已上架；如平台要求 Excel 驗證，請先按「驗證」再上傳。</p>',async ()=>{
  const fresh=sfSelected("export");
  if(fresh.length!==expected.length||fresh.some((r,i)=>snap(r)!==expected[i]))throw Error("買家名單／運回名稱／二補金額已變更，請重新開啟匯出確認");
  const batches=msFiles(msBuildProducts(fresh));
  const date=String(today()).replace(/[^\d]/g,""),filename="17Depot_賣貨便批次新增商品_"+date;
  const workbooks=batches.map((p,i)=>[filename+(batches.length>1?"_"+String(i+1).padStart(2,"0"):"")+".xlsm",msWorkbook(p)]);
  if(workbooks.length===1)dl(workbooks[0][0],workbooks[0][1],msMIME);
  else dl(filename+".zip",msZip(workbooks),"application/zip");
  toast("已下載 "+workbooks.length+" 份賣貨便上傳表單；尚未變更出貨進度");
 });
 $("#saveModal").textContent="下載表單";
}
