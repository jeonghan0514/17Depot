/* 17Depot v1.3 – private Google Sheets form-response import wizard.
   OAuth access tokens are held in this module's memory only. */
"use strict";
const FI_SCOPE="https://www.googleapis.com/auth/spreadsheets.readonly";
const FI_CLIENT_KEY="17depot-google-client-id";
let fi={};
let fiGisPromise=null;
const fiEl=id=>document.getElementById(id);
const fiText=v=>String(v??"").trim();
const fiErr=msg=>{const e=fiEl("fiError");if(e)e.textContent=msg;};
const fiStatus=msg=>{const e=fiEl("fiStatus");if(e)e.textContent=msg;};
const fiOption=(value,label,sel)=>`<option value="${esc(value)}" ${String(value)===String(sel)?"selected":""}>${esc(label)}</option>`;
const fiID=()=>fiEl("fiGroup")?.value||"";
const fiGroup=()=>val(fiID(),"groups");
const fiKey=()=> "17depot-form-map:"+fiID()+":"+fiHash(JSON.stringify(fi.headers||[]));
function fiHash(str){let a=2166136261,b=2246822519;for(let i=0;i<str.length;i++){let c=str.charCodeAt(i);a=Math.imul(a^c,16777619);b=Math.imul(b^c,3266489917)}return (a>>>0).toString(36)+(b>>>0).toString(36)}
function fiClientId(v){return /^[0-9A-Za-z_-]+\.apps\.googleusercontent\.com$/.test(fiText(v))}
function fiSheetRef(text){
 const t=fiText(text);let u;
 try{u=new URL(t)}catch{if(/^[A-Za-z0-9_-]{20,}$/.test(t))return {id:t,gid:""};throw Error("請貼上 Google 試算表的完整分享連結")}
 if(u.protocol!=="https:"||u.hostname!=="docs.google.com")throw Error("請使用 docs.google.com 的 Google 試算表連結");
 const match=u.pathname.match(/^\/spreadsheets\/d\/([A-Za-z0-9_-]+)(?:\/|$)/);
 if(!match)throw Error("此連結不是 Google 試算表");
 const gid=u.searchParams.get("gid")||new URLSearchParams(u.hash.slice(1)).get("gid")||"";
 return {id:match[1],gid};
}
function fiLoadGis(){
 if(window.google?.accounts?.oauth2)return Promise.resolve();
 if(fiGisPromise)return fiGisPromise;
 fiGisPromise=new Promise((resolve,reject)=>{const tag=document.createElement("script");tag.src="https://accounts.google.com/gsi/client";tag.async=true;tag.defer=true;tag.onload=()=>window.google?.accounts?.oauth2?resolve():reject(Error("Google 登入元件未載入完成"));tag.onerror=()=>reject(Error("無法載入 Google 登入元件，請確認連線"));document.head.appendChild(tag);}).catch(err=>{fiGisPromise=null;throw err});
 return fiGisPromise;
}
function fiInvalidate(){
 fi.preview=null;const b=fiEl("saveModal");if(b)b.disabled=true;const p=fiEl("fiPreview");if(p)p.innerHTML="";
}
function showFormImport(receiving=false){
 if(!receiving&&!data.groups.some(g=>!g.receivingGroup)){toast("請先建立這次表單所屬的團務",true);editGroup("");return;}
 fi={headers:[],rows:[],source:null,token:null,session:uid(),products:[],receiving};
 const selected=filters.og||data.groups.find(g=>!g.receivingGroup)?.id||"";
 const client=localStorage.getItem(FI_CLIENT_KEY)||"";
 showModal(receiving?"同步萬用代收表單":"Google 表單回覆匯入",
 `<div class="notice">直接讀取私人試算表，不需要公開分享。Google 授權僅限讀取試算表，確認預覽後才會寫入 17Depot；匯款資料不會自動列為已收款。</div>
 <div class="field-section">1. 選擇團務及試算表</div>
 ${receiving?'<div class="notice">一筆回覆對應一個原始包裹。重新讀取已匯入的回覆會更新海外單號，而不是新增包裹。</div>':'<div class="form-group"><label for="fiGroup">匯入到哪個團務</label><select id="fiGroup">'+listGroups().filter(([v])=>!val(v,"groups")?.receivingGroup).map(([v,l])=>fiOption(v,l,selected)).join("")+'</select><small>一份表單可以拆成多個品項，但請先選定所屬團務。</small></div>'}
 <div class="form-group"><label for="fiClient">Google OAuth 用戶端 ID</label><input id="fiClient" type="text" autocomplete="off" placeholder="…apps.googleusercontent.com" value="${esc(client)}"><small>首次設定後會記住用戶端 ID；不儲存 Google 密碼或權杖。此欄不是 Client secret。</small></div>
 <div class="form-group"><label for="fiLink">Google 試算表網址</label><input id="fiLink" type="url" value="${receiving?"https://docs.google.com/spreadsheets/d/1J8BwnC73lHAuaGBgAhw_m8UJ-PUigr9QEbBuZP9Xsfo/edit":""}" placeholder="https://docs.google.com/spreadsheets/d/…/edit"></div>
 <div class="button-row"><button id="fiConnect" type="button" class="btn primary">登入 Google／讀取工作表</button></div>
 <p id="fiStatus" class="muted" role="status" style="margin:8px 0"></p>
 <div id="fiSheetArea" hidden></div>
 <details class="fi-fallback"><summary>無法授權時，可改用複製貼上或 CSV 匯入</summary><div class="form-group"><label for="fiPaste">包含標題列的試算表資料</label><textarea id="fiPaste" rows="4" placeholder="在 Google 試算表選取含第一列標題的範圍，複製後貼在這裡"></textarea></div><div class="button-row"><button id="fiReadPaste" type="button" class="btn secondary">讀取貼上內容</button><label class="btn secondary fi-file-label">選擇原始 CSV<input id="fiFile" type="file" accept=".csv,text/csv,.tsv,text/tab-separated-values"></label></div></details>
 <div id="fiMap"></div><p id="fiError" class="auth-message" role="alert"></p><div id="fiPreview"></div>`,
 async()=>{throw Error("請先完成欄位配對與預覽")});
 const mySession=fi.session;fiEl("saveModal").textContent="確認匯入";fiEl("saveModal").disabled=true;
 fiEl("fiGroup")?.addEventListener("change",()=>{fiInvalidate();if(fi.headers.length)fiRenderMap()});
 fiEl("fiLink").addEventListener("input",()=>{fi.token=null;fi.source=null;fiEl("fiSheetArea").hidden=true;fiInvalidate();fiEl("fiMap").innerHTML="";fi.headers=[];fi.rows=[];fiStatus("")});
 fiEl("fiClient").addEventListener("input",()=>{fi.token=null;fiEl("fiSheetArea").hidden=true;fiInvalidate();fiEl("fiMap").innerHTML="";fi.headers=[];fi.rows=[];fiStatus("")});
 fiEl("fiConnect").onclick=()=>fiConnect(mySession);
 fiEl("fiReadPaste").onclick=()=>{try{fiReadText(fiEl("fiPaste").value)}catch(e){fiErr(e.message)}};
 fiEl("fiFile").onchange=async e=>{try{const file=e.target.files?.[0];if(file)fiReadText(await file.text())}catch(err){fiErr(err.message)}finally{e.target.value=""}};
 fiLoadGis().then(()=>{if(fi.session===mySession&&fiEl("fiStatus"))fiStatus("Google 登入已準備好")}).catch(()=>{if(fi.session===mySession&&fiEl("fiStatus"))fiStatus("Google 登入元件暫時無法載入，可使用下方貼上／CSV")});
}
function fiConnect(session){
 fiErr("");fiInvalidate();
 const client=fiText(fiEl("fiClient")?.value);let ref;
 try{if(!fiClientId(client))throw Error("請輸入 Web 應用程式的 Google OAuth 用戶端 ID（不是 Client secret）");ref=fiSheetRef(fiEl("fiLink")?.value);}
 catch(e){fiErr(e.message);return}
 localStorage.setItem(FI_CLIENT_KEY,client);
 if(!window.google?.accounts?.oauth2){fiStatus("正在載入 Google 登入元件，完成後請再按一次登入。");fiLoadGis().then(()=>{if(fi.session===session)fiStatus("Google 登入已準備好，請再按一次登入。")}).catch(e=>fiErr(e.message));return}
 const button=fiEl("fiConnect");button.disabled=true;fiStatus("請在 Google 彈出視窗中選擇帳號並允許唯讀存取…");
 const reset=()=>{if(fi.session===session&&fiEl("fiConnect"))fiEl("fiConnect").disabled=false};
 try{
 const tokenClient=window.google.accounts.oauth2.initTokenClient({
  client_id:client,scope:FI_SCOPE,
  callback:async response=>{
    if(fi.session!==session)return;
    if(response.error||!response.access_token){reset();fiErr("Google 授權未完成："+(response.error_description||response.error||"請再試一次"));return;}
    fi.token=response.access_token;
    try{fiStatus("讀取試算表工作表清單…");const j=await fiGet(`https://sheets.googleapis.com/v4/spreadsheets/${ref.id}?fields=properties(title),sheets(properties(sheetId,title))`,fi.token);
     if(fi.session!==session)return;
     const sheets=(j.sheets||[]).map(s=>s.properties).filter(Boolean);if(!sheets.length)throw Error("此試算表沒有可讀取的工作表");
     fi.source={type:"google",id:ref.id,title:j.properties?.title||"試算表",sheets};
     const guess=sheets.find(s=>String(s.sheetId)===ref.gid)||sheets.find(s=>/表單回覆|form responses/i.test(s.title))||sheets[0];
     const area=fiEl("fiSheetArea");area.hidden=false;area.innerHTML=`<div class="notice">已連線：${esc(fi.source.title)}</div><div class="form-group"><label for="fiTab">回覆工作表</label><select id="fiTab">${sheets.map(s=>fiOption(s.sheetId,s.title,guess.sheetId)).join("")}</select></div><div class="form-row"><div class="form-group"><label for="fiStart">從第幾列開始（標題為第 1 列）</label><input type="number" id="fiStart" min="2" step="1" value="2"></div><div class="form-group"><label for="fiCount">單次讀取回覆列數</label><input type="number" id="fiCount" min="1" max="500" step="1" value="200"></div></div><button class="btn secondary" id="fiReadSheet" type="button">讀取表單回覆</button>`;
     fiEl("fiTab").onchange=()=>{fiInvalidate();fiEl("fiMap").innerHTML="";fi.headers=[];fi.rows=[]};
     fiEl("fiReadSheet").onclick=()=>fiReadSheet(session);
     fiStatus("Google 授權成功。請選擇工作表及範圍。");
    }catch(e){fiErr(e.message);fiStatus("")}finally{reset()}
  },error_callback:error=>{reset();if(fi.session===session){fiErr("Google 登入視窗未完成："+(error.type||"請允許彈出視窗"));fiStatus("")}}
 });
 tokenClient.requestAccessToken({prompt:"select_account"});
 }catch(e){reset();fiErr("Google 登入無法啟動："+e.message);fiStatus("")}
}
async function fiGet(url,token){
 const r=await fetch(url,{headers:{Authorization:"Bearer "+token},cache:"no-store"});
 let j;try{j=await r.json()}catch{throw Error("無法解析 Google 試算表回應。")}
 if(!r.ok){if(r.status===401)throw Error("Google 授權已過期，請重新登入。");if(r.status===403)throw Error("無法讀取試算表。請確認該 Google 帳號有試算表權限、已啟用 Google Sheets API 且已授權唯讀範圍。");if(r.status===404)throw Error("找不到試算表，或目前帳號無權讀取。");throw Error("Google Sheets API 錯誤："+r.status)}
 return j;
}
async function fiReadSheet(session){
 fiErr("");fiInvalidate();const btn=fiEl("fiReadSheet");
 try{
 if(!fi.token||fi.source?.type!=="google")throw Error("請先登入 Google");
 const tab=fi.source.sheets.find(s=>String(s.sheetId)===fiEl("fiTab").value);
 const start=Number(fiEl("fiStart").value),count=Number(fiEl("fiCount").value);
 if(!tab||!Number.isInteger(start)||start<2||!Number.isInteger(count)||count<1||count>500)throw Error("請輸入有效的工作表及讀取範圍（1–500 列）");
 btn.disabled=true;fiStatus("讀取表單回覆中…");
 const quoted="'"+tab.title.replace(/'/g,"''")+"'";
 const params=new URLSearchParams({valueRenderOption:"FORMATTED_VALUE",majorDimension:"ROWS"});params.append("ranges",quoted+"!1:1");params.append("ranges",quoted+"!"+start+":"+(start+count-1));
 const j=await fiGet(`https://sheets.googleapis.com/v4/spreadsheets/${fi.source.id}/values:batchGet?${params}`,fi.token);
 if(fi.session!==session)return;
 fi.source={...fi.source,sheetId:tab.sheetId,sheetTitle:tab.title};
 const header=j.valueRanges?.[0]?.values?.[0]||[],rows=j.valueRanges?.[1]?.values||[];
 fiSetRows(header,rows,start,fi.source);fiStatus("已讀取 "+fi.rows.length+" 列有效回覆。請配對欄位。");
 }catch(e){fiErr(e.message);fiStatus("")}finally{if(btn)btn.disabled=false}
}
function fiReadText(text){
 fiErr("");fiInvalidate();const t=String(text||"").replace(/^\uFEFF/,"");if(!t.trim())throw Error("請先貼上含標題列的內容");
 const delimiter=t.split(/\r?\n/,1)[0].includes("\t")?"\t":",";
 const rows=fiDelimited(t,delimiter);if(rows.length<2)throw Error("需要標題列與至少一筆回覆");
 fi.source=null;fiSetRows(rows.shift(),rows,2,{type:"paste"});fiStatus("已讀取 "+fi.rows.length+" 列有效回覆。請配對欄位。");
}
function fiDelimited(s,d){const rows=[];let row=[],cell="",quoted=false;for(let i=0;i<s.length;i++){const c=s[i];if(quoted){if(c==='"'&&s[i+1]==='"'){cell+='"';i++}else if(c==='"')quoted=false;else cell+=c}else if(c==='"'&&cell==="")quoted=true;else if(c===d){row.push(cell);cell=""}else if(c==="\n"){row.push(cell.replace(/\r$/,""));rows.push(row);row=[];cell=""}else cell+=c}if(quoted)throw Error("資料中的引號不完整");if(row.length||cell){row.push(cell.replace(/\r$/,""));rows.push(row)}return rows}
function fiSetRows(header,rows,start,source){
 fiInvalidate();
 const last=header.reduce((n,x,i)=>fiText(x)?i:n,-1);
 if(last<0)throw Error("找不到標題列，請確認第 1 列為表單欄位");
 fi.headers=header.slice(0,last+1).map((v,i)=>fiText(v)||"未命名欄位 "+(i+1));
 fi.rows=rows.map((r,i)=>({n:start+i,cells:r.map(x=>String(x??""))})).filter(r=>r.cells.some(x=>fiText(x)));
 if(!fi.rows.length)throw Error("此範圍沒有表單回覆，請調整起始列或選擇其他工作表");
 if(fi.rows.length>1000)throw Error("單次最多處理 1,000 列回覆，請分段貼上");
 fi.source=source;fiRenderMap();
}
function fiGuess(regex,exclude){const i=fi.headers.findIndex(h=>regex.test(h)&&(!exclude||!exclude.test(h)));return i<0?"":String(i)}
function fiColumnOptions(selected,blank="不指定"){return fiOption("",blank,selected)+fi.headers.map((h,i)=>fiOption(String(i),"第 "+(i+1)+" 欄｜"+h,selected)).join("")}
function fiSelectCol(id,label,sel,blank){return `<div class="form-group"><label for="${id}">${esc(label)}</label><select id="${id}">${fiColumnOptions(sel,blank)}</select></div>`;}
function fiNewProduct(){const q=fiGuess(/商品.*數量|訂購數量|購買數量|^數量$|^份數$/i);return {title:"",titleCol:fiGuess(/商品名稱|品項名稱|^商品$|^品項$|欲購買品項/i,/數量|金額|價格/),qtyCol:q,priceMode:"fixed",price:"",priceCol:"",cost:""}}
function fiLoadConfig(){try{const c=JSON.parse(localStorage.getItem(fiKey())||"null");return c&&Array.isArray(c.products)&&c.products.length?c:null}catch{return null}}
function fiDefaultConfig(){
 const g=fiGroup(),currency=currencyOfCountry(countryOf(g));
 return {nick:fiGuess(/社群.*(暱稱|名稱|姓名)|社群暱稱|社群名稱|^暱稱$|^姓名$|真實姓名|^買家$|^購買人$/i,/line|LINE/),line:fiGuess(/LINE.*(暱稱|名稱|姓名|帳號)|^LINE$/i),date:fiGuess(/時間戳記|timestamp|填單日期|收單日期|填表時間|回覆時間/i),declared:fiGuess(/匯款金額|轉帳金額|付款金額|實際匯款/i),last5:fiGuess(/末五碼|後五碼|末5碼|後5碼|末五位/i),transferDate:fiGuess(/(?:匯款|轉帳|付款).*(?:日期|時間)/i),transferBank:fiGuess(/(?:匯款|轉帳|付款).*銀行|銀行代碼|^銀行$/i),transferMethod:fiGuess(/付款方式|匯款方式|轉帳方式|支付方式/i),transferName:fiGuess(/(?:匯款|轉帳|付款).*(?:人|姓名|戶名)|帳戶姓名|^戶名$/i,/金額|末五碼|日期|時間|方式|銀行/),note:fiGuess(/備註|留言|其他說明/i),currency,rate:currency==="TWD"?"1":"",payer:"",products:[fiNewProduct()]};
}
function fiRenderMap(){
 if(fi.receiving)return prImportRender();
 const el=fiEl("fiMap");if(!el)return;
 let conf={...fiDefaultConfig(),...(fiLoadConfig()||{})};fi.products=conf.products.map(p=>({...p}));
 el.innerHTML=`<div class="field-section">2. 配對回覆欄位 <span class="badge">${fi.rows.length} 列</span></div>
 <div class="notice">選擇表單中的實際欄位。相同表單格式與團務會記住配對方式；下次可直接沿用。每一個商品設定會把一筆回覆拆成該品項的一筆訂單。</div>
 <div class="form-row">${fiSelectCol("fiNick","社群暱稱（必填）",conf.nick,"請選擇")}${fiSelectCol("fiLine","LINE 名稱（選填）",conf.line,"不匯入")}</div>
 <div class="form-row">${fiSelectCol("fiDate","回覆時間／收單日期",conf.date,"使用今日")}${fiSelectCol("fiLast5","匯款末五碼（對帳用）",conf.last5,"不匯入")}</div>
 <div class="form-row">${fiSelectCol("fiDeclared","客人填寫的付款金額（對帳用）",conf.declared,"不匯入")}${fiSelectCol("fiNote","其他備註",conf.note,"不匯入")}</div>
 <div class="form-row">${fiSelectCol("fiTransferDate","實際匯款日期／時間",conf.transferDate,"不匯入")}${fiSelectCol("fiTransferBank","匯款銀行／銀行代碼",conf.transferBank,"不匯入")}</div>
 <div class="form-row">${fiSelectCol("fiTransferName","匯款人／戶名",conf.transferName,"不匯入")}${fiSelectCol("fiTransferMethod","匯款／付款方式",conf.transferMethod,"不匯入")}</div>
 <p class="subdued">填單匯款資訊將帶入收款對帳；匯入時不會認列實收，確認銀行入帳後再勾選。</p>
 <div class="form-row"><div class="form-group"><label for="fiCurrency">採購幣別</label><select id="fiCurrency">${currencies.map(([v,l])=>fiOption(v,l,conf.currency)).join("")}</select></div><div class="form-group"><label for="fiRate">採購匯率（1 外幣 = NT$）</label><input id="fiRate" type="number" min="0" step="0.000001" value="${esc(conf.rate)}" placeholder="選填；採購後可修改"></div></div>
 <div class="form-group"><label for="fiPayer">預設代墊人（選填）</label><input id="fiPayer" type="text" value="${esc(conf.payer||"")}" placeholder="可留空"></div>
 <div class="form-row"><div class="form-group"><label for="fiSaleRound">本次匯入販售批次（選填）</label><input id="fiSaleRound" type="text" placeholder="例如：一販／二販／三販"></div><div class="form-group"><label for="fiSellerShipDate">本次賣家預計出貨日（選填）</label><input id="fiSellerShipDate" type="date"></div></div>
 <p class="subdued">只套用本次新匯入的訂單；不同商品或販售批次可之後到團務管理批次調整。</p>
 <div class="field-section">3. 設定各商品與數量、售價</div>
 <div class="subdued">如果表單每個商品各有一個數量欄位，就逐一點選該欄位，輸入你的商品單價；空白、0 或不購買會跳過。若表單有商品款式欄，也可以直接把欄位內容作為商品名稱。</div>
 <div class="button-row" style="margin:10px 0"><button id="fiBulkToggle" type="button" class="btn secondary">批次選擇商品數量欄</button></div><div id="fiBulk" hidden></div><div id="fiProducts"></div>
 <div class="button-row" style="margin:11px 0"><button id="fiAddProduct" type="button" class="btn secondary">＋ 新增商品配對</button><button id="fiPreviewBtn" type="button" class="btn primary">預覽匯入結果</button></div>`;
 fiRenderProducts();
 fiEl("fiBulkToggle").onclick=()=>fiRenderBulk();
 const c=fiEl("fiCurrency"),r=fiEl("fiRate");const curr=()=>{if(c.value==="TWD"){r.value="1";r.readOnly=true}else r.readOnly=false};
 c.onchange=()=>{r.value=c.value==="TWD"?"1":"";curr();fiInvalidate()};curr();
 el.addEventListener("input",fiInvalidate);el.addEventListener("change",fiInvalidate);
 fiEl("fiAddProduct").onclick=()=>{fi.products=fiReadProducts();if(fi.products.length>=60){fiErr("最多可配對 60 個商品欄位。");return}fi.products.push({title:"",titleCol:"",qtyCol:"",priceMode:"fixed",price:"",priceCol:"",cost:""});fiRenderProducts();fiInvalidate()};
 fiEl("fiPreviewBtn").onclick=()=>fiPreview();
}
function fiRenderBulk(){
 const root=fiEl("fiBulk");if(!root.hidden){root.hidden=true;return;}
 fi.products=fiReadProducts();const existing=new Set(fi.products.map(p=>p.qtyCol).filter(Boolean));
 root.hidden=false;root.innerHTML=`<div class="fi-product"><p class="muted">勾選每個商品對應的數量欄位，將以欄名為商品名稱，之後只要填價格即可。</p><div class="fi-bulk-grid">${fi.headers.map((h,i)=>`<label class="checkbox-line"><input type="checkbox" data-fi-bulk="${i}" ${existing.has(String(i))?"disabled":""}>${esc(h)}${existing.has(String(i))?"（已配對）":""}</label>`).join("")}</div><button type="button" class="btn secondary" id="fiApplyBulk">加入所選商品</button></div>`;
 fiEl("fiApplyBulk").onclick=()=>{const chosen=[...root.querySelectorAll("[data-fi-bulk]:checked")].map(x=>x.dataset.fiBulk);if(!chosen.length){fiErr("請先勾選數量欄位");return}fi.products=fiReadProducts();if(fi.products.length===1&&!fi.products[0].title&&!fi.products[0].titleCol&&!fi.products[0].qtyCol&&!fi.products[0].price)fi.products=[];if(fi.products.length+chosen.length>60){fiErr("最多可配對 60 個商品欄位");return}for(const q of chosen)fi.products.push({title:fi.headers[Number(q)],titleCol:"",qtyCol:q,priceMode:"fixed",price:"",priceCol:"",cost:""});root.hidden=true;fiRenderProducts();fiInvalidate()};
}
function fiRenderProducts(){
 const root=fiEl("fiProducts");if(!root)return;
 root.innerHTML=fi.products.map((p,i)=>`<section class="fi-product"><div class="item-title"><h3>商品 ${i+1}</h3><button type="button" class="btn secondary fi-remove" data-fi-remove="${i}" ${fi.products.length===1?"disabled":""}>移除</button></div>
 <div class="form-group"><label for="fiTitle${i}">固定商品名稱（若有品名欄位可留空）</label><input id="fiTitle${i}" type="text" value="${esc(p.title||"")}" placeholder="例如：淨漢生日小卡"></div>
 <div class="form-row"><div class="form-group"><label for="fiTitleCol${i}">品名欄位（選填）</label><select id="fiTitleCol${i}">${fiColumnOptions(p.titleCol,"使用固定商品名稱")}</select><small>若指定，會以欄位回答當作商品名稱；固定名稱會作為前綴。</small></div><div class="form-group"><label for="fiQty${i}">數量欄位</label><select id="fiQty${i}">${fiColumnOptions(p.qtyCol,"固定數量 1")}</select><small>多個固定商品請各自選擇對應數量欄。</small></div></div>
 <div class="form-group"><label for="fiPriceMode${i}">商品金額來源（NT$）</label><select id="fiPriceMode${i}">${[["fixed","手動輸入固定單價"],["unit","從欄位讀取單價"],["total","從欄位讀取此商品總價"]].map(([v,l])=>fiOption(v,l,p.priceMode||"fixed")).join("")}</select></div>
 <div class="form-row"><div id="fiFixedPrice${i}" class="form-group"><label for="fiPrice${i}">固定商品單價</label><input id="fiPrice${i}" type="number" step="1" min="0" value="${esc(p.price??"")}" placeholder="必填；0 元也可以"></div><div id="fiColumnPrice${i}" class="form-group" hidden><label for="fiPriceCol${i}">單價／此品項總價欄位</label><select id="fiPriceCol${i}">${fiColumnOptions(p.priceCol,"請選擇")}</select></div><div class="form-group"><label for="fiCost${i}">外幣採購單價（選填）</label><input id="fiCost${i}" type="number" step="0.01" min="0" value="${esc(p.cost??"")}" placeholder="可於採購後修改"></div></div></section>`).join("");
 fi.products.forEach((p,i)=>{
 const mode=fiEl("fiPriceMode"+i);const toggle=()=>{fiEl("fiFixedPrice"+i).hidden=mode.value!=="fixed";fiEl("fiColumnPrice"+i).hidden=mode.value==="fixed"};mode.onchange=()=>{toggle();fiInvalidate()};toggle();
 const qty=fiEl("fiQty"+i),title=fiEl("fiTitle"+i),titleCol=fiEl("fiTitleCol"+i);
 qty.onchange=()=>{if(qty.value!==""&&!title.value&&titleCol.value==="")title.value=fi.headers[Number(qty.value)]||"";fiInvalidate()};
 });
 root.querySelectorAll("[data-fi-remove]").forEach(b=>b.onclick=()=>{fi.products=fiReadProducts();if(fi.products.length>1)fi.products.splice(Number(b.dataset.fiRemove),1);fiRenderProducts();fiInvalidate()});
}
function fiReadProducts(){return fi.products.map((_,i)=>({title:fiText(fiEl("fiTitle"+i)?.value),titleCol:fiEl("fiTitleCol"+i)?.value??"",qtyCol:fiEl("fiQty"+i)?.value??"",priceMode:fiEl("fiPriceMode"+i)?.value||"fixed",price:fiEl("fiPrice"+i)?.value??"",priceCol:fiEl("fiPriceCol"+i)?.value??"",cost:fiEl("fiCost"+i)?.value??""}))}
function fiReadConfig(){let v=id=>fiEl(id)?.value??"";return {nick:v("fiNick"),line:v("fiLine"),date:v("fiDate"),declared:v("fiDeclared"),last5:v("fiLast5"),transferDate:v("fiTransferDate"),transferBank:v("fiTransferBank"),transferName:v("fiTransferName"),transferMethod:v("fiTransferMethod"),note:v("fiNote"),currency:v("fiCurrency"),rate:v("fiRate"),payer:fiText(v("fiPayer")),saleRound:fiText(v("fiSaleRound")),sellerShipDate:fiText(v("fiSellerShipDate")),products:fiReadProducts()}}
const fiCell=(row,index)=>index===""||index==null?"":fiText(row.cells[Number(index)]);
function fiNoPurchase(v){return /^(?:0|無|不購買|不購入|不需要|不訂購|不跟團|否|未選購|未購買|no|none|n\/a|—|-|不購|不買|不選購|不需要購買)$/i.test(fiText(v))||fiText(v)===""}
function fiQtyValue(text){
 const v=fiText(text);if(fiNoPurchase(v))return 0;
 if(/^(?:是|購買|有|要|選購|yes)$/i.test(v))return 1;
 const m=v.match(/^(\d[\d,]*)(?:\.0+)?\s*(?:個|份|組|張|本|套|件|盒|枚|包|支|隻|pcs?|ea)?$/i);
 if(!m)throw Error("無法辨識數量「"+v.slice(0,40)+"」");
 const n=Number(m[1].replace(/,/g,""));if(!Number.isSafeInteger(n)||n<0||n>100000)throw Error("數量格式不正確");return n;
}
function fiAmount(text,label){
 const v=fiText(text).replace(/^(?:NT\$\s*|TWD\s*|\$\s*)/i,"").replace(/\s*元$/,"").replace(/,/g,"").trim();
 if(!/^\d+(?:\.\d+)?$/.test(v)||!Number.isFinite(Number(v))||Number(v)<0)throw Error(label+" 不正確（"+String(text).slice(0,35)+"）");return Number(v);
}
function fiDateValue(raw){
 const t=fiText(raw);if(!t)return today();
 let m=t.match(/^(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})/),y,mo,d;
 if(m){[,y,mo,d]=m}else{m=t.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);if(m){[,mo,d,y]=m}else throw Error("無法辨識回覆日期「"+t.slice(0,20)+"」")}
 const x=new Date(Date.UTC(Number(y),Number(mo)-1,Number(d)));
 if(x.getUTCFullYear()!==Number(y)||x.getUTCMonth()+1!==Number(mo)||x.getUTCDate()!==Number(d))throw Error("回覆日期無效");
 return String(y).padStart(4,"0")+"-"+String(mo).padStart(2,"0")+"-"+String(d).padStart(2,"0");
}
function fiValidate(c){
 if(!fiGroup())throw Error("請選擇有效團務");if(c.nick==="")throw Error("請配對社群暱稱欄位");
 if(!validCurrency(c.currency))throw Error("請選擇採購幣別");
 if(c.rate!==""&&(!Number.isFinite(Number(c.rate))||Number(c.rate)<=0))throw Error("採購匯率應大於 0 或留空");
 if(!c.products.length)throw Error("請至少設定一個商品");
 const signatures=new Set();
 for(const [i,p] of c.products.entries()){
  const l="商品 "+(i+1);
  if(!p.title&&p.titleCol==="")throw Error(l+"：請輸入固定商品名稱或選擇品名欄");
  if(c.products.length>1&&p.titleCol===""&&p.qtyCol==="")throw Error(l+"：多商品配對必須選擇數量或品名欄位，避免替每筆回覆新增未購買商品");
  if(p.priceMode==="fixed"){const price=fiAmount(p.price,l+" 單價");if(!Number.isInteger(price))throw Error(l+"：商品單價須為整數台幣")}else if(p.priceCol==="")throw Error(l+"：請選擇金額來源欄位");
  if(p.cost!=="")fiAmount(p.cost,l+" 採購單價");
  const key=[p.qtyCol,p.titleCol,p.qtyCol===""&&p.titleCol===""?p.title:""].join("|");if(signatures.has(key))throw Error(l+"：商品配對重複");signatures.add(key);
 }
}
async function fiDigest(str){if(window.crypto?.subtle){const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(str));return Array.from(new Uint8Array(b)).map(x=>x.toString(16).padStart(2,"0")).join("").slice(0,40)}return fiHash(str)}
function fiManualKey(o){return [o.groupId,norm(o.nick),norm(o.title),num(o.qty),num(o.firstPrice),num(o.firstOther)].join("|")}
async function fiBuildOrders(config){
 fiValidate(config);
 const g=fiGroup(),newOrders=[],skipped=[],errors=[];
 const existingSource=new Set(data.orders.map(x=>x.sourceImportKey).filter(Boolean)),
       manual=new Set(data.orders.filter(x=>!x.sourceImportKey).map(fiManualKey)),seen=new Set();
 let noItems=0;
 for(const row of fi.rows){
  let hasItem=false;const rowOrders=[];
  try{
   for(const [i,p] of config.products.entries()){
    const responseTitle=fiCell(row,p.titleCol);if(p.titleCol!==""&&fiNoPurchase(responseTitle))continue;
    const qty=p.qtyCol===""?1:fiQtyValue(fiCell(row,p.qtyCol));if(!qty)continue;hasItem=true;
    const nick=fiCell(row,config.nick);if(!nick)throw Error("有商品但社群暱稱空白");
    const title=p.titleCol!==""?(p.title?p.title+"｜"+responseTitle:responseTitle):p.title;
    let unit,extra=0;
    if(p.priceMode==="fixed")unit=fiAmount(p.price,"固定商品單價");
    else if(p.priceMode==="unit"){unit=fiAmount(fiCell(row,p.priceCol),"商品單價");if(!Number.isInteger(unit))throw Error("商品單價須為整數台幣")}
    else{const total=fiAmount(fiCell(row,p.priceCol),"此品項總價");if(!Number.isInteger(total))throw Error("總價須為整數台幣");unit=Math.floor(total/qty);extra=total-unit*qty}
    const stamp=fiCell(row,config.date),date=fiDateValue(stamp),line=fiCell(row,config.line),rawNote=fiCell(row,config.note),declared=fiCell(row,config.declared),last5=fiCell(row,config.last5);
    const notes=[];if(stamp)notes.push("表單回覆時間："+stamp);if(declared)notes.push("填單自述匯款金額："+declared+"（未對帳）");if(last5)notes.push("填單匯款末五碼："+last5+"（未對帳）");if(rawNote)notes.push(rawNote);
    const source=fi.source?.type==="google"?["google",fi.source.id,fi.source.sheetId]:["paste",fiHash(JSON.stringify(fi.headers))];
    // Timestamp plus buyer identifies an appended form response; row number is used only if no timestamp.
    const responseId=stamp?stamp+"|"+norm(nick)+"|"+norm(line):"row:"+row.n+"|"+norm(nick)+"|"+fiHash(JSON.stringify(row.cells));
    const responseKey=await fiDigest(JSON.stringify([g.id,...source,responseId]));
    const key=await fiDigest(JSON.stringify([g.id,...source,responseId,p.qtyCol,p.titleCol,p.titleCol===""&&p.qtyCol===""?p.title:""]));
    const o={groupId:g.id,nick,lineName:line,title,saleRound:fiText(config.saleRound),sellerShipDate:fiText(config.sellerShipDate),qty,actualQty:"",firstPrice:unit,firstOther:extra,currency:config.currency,krwUnit:p.cost===""?"":fiAmount(p.cost,"採購單價"),rate:config.currency==="TWD"?1:config.rate||"",costTwd:"",payer:config.payer,date,status:"待商品款對帳",weight:"",shipMode:"一般商品／拆箱",batchId:"",extra2:0,packFee:0,domFee:0,domCost:0,secondReady:false,shipMethod:"賣貨便",shipDate:"",trackingNo:"",note:notes.join("\n"),sourceImportKey:key,sourceType:"form-response",sourceRow:row.n,sourceProductOrder:i,sourceResponseKey:responseKey,formPayment:{amountRaw:declared,last5,stamp,transferDate:fiCell(row,config.transferDate),bank:fiCell(row,config.transferBank),payerName:fiCell(row,config.transferName),method:fiCell(row,config.transferMethod)}};
    if(existingSource.has(key)||seen.has(key))rowOrders.push({skip:true,n:row.n,o,reason:"這筆表單品項已匯入／同批重複"});
    else if(manual.has(fiManualKey(o)))rowOrders.push({skip:true,n:row.n,o,reason:"疑似已有相同手動或 CSV 訂單"});
    else rowOrders.push({skip:false,n:row.n,o});
   }
   if(!hasItem){noItems++;continue}
   for(const r of rowOrders){if(r.skip||seen.has(r.o.sourceImportKey)){skipped.push({...r,reason:r.reason||"同批重複"});continue}seen.add(r.o.sourceImportKey);newOrders.push(r.o)}
  }catch(e){errors.push({n:row.n,message:e.message})}
 }
 return {newOrders,skipped,errors,noItems};
}
async function fiPreview(){
 fiErr("");fiInvalidate();const el=fiEl("fiPreview"),btn=fiEl("fiPreviewBtn");if(!el)return;
 btn.disabled=true;try{
 const config=fiReadConfig(),result=await fiBuildOrders(config);
 const total=sum(result.newOrders,first);
 const count=result.newOrders.length,errors=result.errors.length,skips=result.skipped.length;
 let warnings="";
 if(errors)warnings+=`<div class="depot-error"><strong>${errors} 列有問題，修正後才可匯入：</strong>${result.errors.slice(0,15).map(e=>`<div>第 ${e.n} 列：${esc(e.message)}</div>`).join("")}${errors>15?"<div>另有其他錯誤。</div>":""}</div>`;
 if(skips)warnings+=`<details class="fi-fallback"><summary>已跳過 ${skips} 筆疑似重複訂單</summary>${result.skipped.slice(0,20).map(r=>`<div class="info-line"><span>第 ${r.n} 列：${esc(r.o.nick)} · ${esc(r.o.title)}</span><small>${esc(r.reason)}</small></div>`).join("")}</details>`;
 if(count>400)warnings+=`<div class="depot-error">此範圍會建立 ${count} 筆訂單，請縮小讀取範圍至單次不超過 400 筆。</div>`;
 el.innerHTML=`<div class="field-section">4. 確認預覽</div><div class="due-grid"><div><small>可新增訂單</small><strong>${count}</strong></div><div><small>商品金額合計</small><strong>${money(total)}</strong></div><div><small>跳過重複</small><strong>${skips}</strong></div></div><p class="muted">讀取 ${fi.rows.length} 列回覆；${result.noItems} 列沒有配對到購買商品。所有新訂單預設「待商品款對帳」。</p>${warnings}${formImportPreviewTable(result.newOrders)}`;
 if(!errors&&count&&count<=400){
  fi.preview={...result,config,groupId:fiID()};localStorage.setItem(fiKey(),JSON.stringify({...config,saleRound:"",sellerShipDate:""}));
  currentModal=async()=>fiCommit();fiEl("saveModal").disabled=false;
 }
 }catch(e){fiErr(e.message)}finally{btn.disabled=false}
}
async function fiCommit(){
 if(!fi.preview||fi.preview.groupId!==fiID())throw Error("請先重新預覽");
 const existing=new Set(data.orders.map(x=>x.sourceImportKey).filter(Boolean)),os=fi.preview.newOrders.filter(o=>!existing.has(o.sourceImportKey));
 if(!os.length)throw Error("這批訂單已全部匯入");
 if(!confirm(`確定將 ${os.length} 筆新訂單匯入「${fiGroup().name}」？此操作不會建立已收款紀錄。`))throw Error("已取消");
 const now=new Date().toISOString();
 if(mode==="demo"){data.orders=data.orders.concat(os.map(o=>({...o,id:"form_"+o.sourceImportKey,createdAt:now,updatedAt:now})));commitLocal();render()}
 else {
  // Read documents in a transaction first. Existing import IDs are never overwritten, even if another device imported them concurrently.
  const committed=await api.runTransaction(db,async tx=>{
   const refs=os.map(o=>api.doc(db,"depot_orders","form_"+o.sourceImportKey));const docs=await Promise.all(refs.map(ref=>tx.get(ref)));
   let n=0;for(let i=0;i<refs.length;i++){if(docs[i].exists())continue;tx.set(refs[i],{...os[i],id:"form_"+os[i].sourceImportKey,createdAt:now,updatedAt:now});n++}return n
  });
  if(committed!==os.length)toast("匯入 "+committed+" 筆；已自動保留其他裝置先匯入的訂單。");else toast("已匯入 "+committed+" 筆訂單");
 }
 fi.token=null;fi.preview=null;if(mode==="demo")toast("已匯入 "+os.length+" 筆訂單");
}

// Discard transient token and form data when closing the importer.
document.getElementById("editor")?.addEventListener("close",()=>{if(fi.session){fi.token=null;fi.rows=[];fi.preview=null;fi.session=null;}});
