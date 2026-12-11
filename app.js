import {excel,pdf} from './exports.js';
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const qty=n=>new Intl.NumberFormat('en-LK',{maximumFractionDigits:3}).format(n/1000);
const money=n=>new Intl.NumberFormat('en-LK',{style:'currency',currency:'LKR'}).format(n/100);
const priceText=n=>n==null?'—':money(n);
const priceExcel=n=>n==null?'':n/100;
const dateNow=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Colombo'}).format(new Date());
const modules={
 overview:['Overview','◈','Monitor receipts, issues, dismantling and sales.'],
 inventory:['Master inventory','▤','Search available stock and trace every movement.'],
 GRN:['GRN','↓','Post incoming stock against a supplier or company.','New GRN'],
 GSN:['GSN','↑','Post dispatches and internal issues against a company.','New GSN'],
 JOB:['Job Cards','⚒','Record equipment consumed and parts or metals recovered.','New job card'],
 SALE:['Parts Shop','▣','Record sales and deduct sold parts from stock.','New sale'],
 SINGLE:['Single Entries','▧','Track debit notes, manual notes and gate numbers.','New single entry'],
 reports:['Monthly reports','▥','Review opening stock, movements and closing stock by month.'],
 products:['Products','◇','Manage stock codes, units and reorder levels.','Add product'],
 companies:['Companies','⌂','Manage companies used on receiving and issue notes.','Add company']
};
const titles={GRN:'GRN',GSN:'GSN',JOB:'Dismantling Job Card',SALE:'Parts Shop Sale',SINGLE:'Single Entry'};
let state={products:[],companies:[],docs:[]}, error='', ready=false, search='', month=dateNow().slice(0,7), inventoryTab='balances', page='overview', limit=100, toastTimer;
const product=id=>state.products.find(p=>p.id===id);
const supplier=d=>d.supplier||state.companies.find(c=>c.id===d.company);
const company=id=>state.companies.find(c=>c.id===id)?.name||'';
const ordered=()=>[...state.docs].sort((a,b)=>a.date.localeCompare(b.date));
const byNewest=()=>ordered().reverse();
const sum=(lines,dir)=>lines.filter(l=>l.dir===dir).reduce((n,l)=>n+l.qty,0);
function summary(selected){
  const map=new Map(state.products.map(p=>[p.id,{...p,open:0,GRN:0,GSN:0,SINGLE:0,used:0,recovered:0,SALE:0,close:0,grns:new Set(),gsns:new Set()}]));
  for(const d of ordered()){
    const dmonth=d.date.slice(0,7);
    if(selected&&dmonth>selected) continue;
    for(const l of d.lines){
      const row=map.get(l.product);
      row.close+=l.qty*l.dir;
      if(d.type==='GRN') row.grns.add(d.no);
      if(d.type==='GSN') row.gsns.add(d.no);
      if(selected&&dmonth<selected) row.open+=l.qty*l.dir;
      else row[d.type==='JOB'?(l.dir>0?'recovered':'used'):d.type]+=l.qty;
    }
  }
  return [...map.values()];
}
const textCell=v=>esc(v||'—');
const btn=(label,action,style='secondary')=>'<button type="button" class="'+style+'" data-action="'+action+'">'+label+'</button>';
const badge=(label,warn=false)=>'<span class="pill '+(warn?'warn':'')+'">'+esc(label)+'</span>';
function table(headers,rows,empty='No records yet.'){
  return '<div class="scroll"><table><thead><tr>'+headers.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+ (rows.length?rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join(''):'<tr><td class="empty" colspan="'+headers.length+'">'+esc(empty)+'</td></tr>')+'</tbody></table></div>';
}
const panel=(title,body,tools='')=>'<section class="panel"><div class="panelhead"><h2>'+title+'</h2><div class="actions">'+tools+'</div></div>'+body+'</section>';
const cards=items=>'<div class="cards">'+items.map(([title,value])=>'<div class="card"><span>'+esc(title)+'</span><b>'+esc(value)+'</b></div>').join('')+'</div>';
function toolbar(extra=''){
  return '<div class="toolbar"><input aria-label="Search table" id="search" placeholder="Search records…" value="'+esc(search)+'">'+extra+'</div>';
}
const match=(...values)=>values.join(' ').toLowerCase().includes(search.trim().toLowerCase());
function paged(headers,rows,empty){
  return table(headers,rows.slice(0,limit),empty)+(rows.length>limit?'<div class="panelhead">'+btn('Show more rows','more')+'<span class="sub">'+limit+' of '+rows.length+' rows</span></div>':'');
}
const docsActions=d=>btn('View','view:'+d.id)+(d.type==='JOB'?' '+btn('Edit','edit:'+d.id):'');
const changes=d=>d.lines.map(l=>product(l.product)?.name).filter(Boolean).join(', ');
const linePrice=(d,l)=>d.type==='SALE'?l.price:l.unitPrice;
function dashboard(){
  const all=summary();
  const monthDocs=state.docs.filter(d=>d.date.startsWith(dateNow().slice(0,7)));
  const recent=byNewest().slice(0,8);
  const low=all.filter(p=>p.close<=p.minimum);
  return '<section class="hero"><div><h2>Warehouse control centre</h2><p>Follow equipment from receiving through recovery and sale.</p></div>'+btn('+ New GRN','new:GRN','primary')+'</section>'+
    cards([['Product codes',all.length],['Receipts this month',monthDocs.filter(d=>d.type==='GRN').length],['Issues & sales this month',monthDocs.filter(d=>['GSN','SALE'].includes(d.type)).length],['At reorder level',low.length]])+
    panel('Recent activity',table(['Document','Type','Date','Company / Employee',''],recent.map(d=>[esc(d.no),badge(titles[d.type]),esc(d.date),textCell(company(d.company)||d.employee),docsActions(d)]),'Posted documents will appear here.'))+
    panel('Reorder watch',table(['Product code','Product','Available','Unit price (LKR)','Reorder level'],low.slice(0,10).map(p=>[esc(p.sku),esc(p.name),qty(p.close)+' '+esc(p.unit),priceText(p.unitPrice),qty(p.minimum)+' '+esc(p.unit)]),'No products are at their reorder level.'));
}
function movementRows(selected){
  const rows=[];
  const balance=new Map();
  for(const d of ordered()){
    for(const l of [...d.lines].sort((a,b)=>a.dir-b.dir)){
      const p=product(l.product), next=(balance.get(p.id)||0)+l.dir*l.qty;
      balance.set(p.id,next);
      const grn=d.type==='GRN'?d.no:d.reference;
      const gsn=d.type==='GSN'?d.no:'';
      if((!selected||d.date.startsWith(selected))&&match(d.date,d.no,p.sku,p.name,grn,gsn,company(d.company),d.employee)) rows.push([d.date,d.type,d.no,grn,gsn,p.sku,p.name,p.unit,l.dir>0?l.qty/1000:0,l.dir<0?l.qty/1000:0,next/1000,priceExcel(d.type==='SALE'?l.price:l.unitPrice),d.id]);
    }
  }
  return rows;
}
const movementHeaders=['Date','Type','Document','GRN No.','GSN / GSIN No.','SKU','Product','Unit','In','Out','Balance','Unit price (LKR)'];
function inventory(){
  const all=summary(), filtered=all.filter(p=>match(p.sku,p.name,p.category,...p.grns,...p.gsns));
  const tabs='<div class="tabs">'+[['balances','Stock balances'],['ledger','Movement ledger'],['stock','Stock']].map(([key,label])=>'<button class="secondary" data-action="inventory:'+key+'" aria-pressed="'+(key===inventoryTab)+'">'+label+'</button>').join('')+'</div>';
  if(inventoryTab==='stock') return tabs+stockPage();
  const ledger=inventoryTab==='ledger';
  return cards([['Product codes',all.length],['With stock',all.filter(p=>p.close>0).length],['Stock movements',ordered().reduce((n,d)=>n+d.lines.length,0)],['At reorder level',all.filter(p=>p.close<=p.minimum).length]])+tabs+
    panel(ledger?'Movement ledger':'Stock balances',toolbar()+(ledger?
    paged([...movementHeaders,''],movementRows().reverse().map(r=>[...r.slice(0,11).map(v=>typeof v==='number'?qty(v*1000):textCell(v)),r[11]===''?'—':money(r[11]*100),btn('View','view:'+r[12])])):
    paged(['SKU','Product','Category','Unit','Available','Unit price (LKR)','GRN No.','GSN / GSIN No.','Status'],filtered.map(p=>[esc(p.sku),esc(p.name),esc(p.category),esc(p.unit),'<strong>'+qty(p.close)+'</strong>',priceText(p.unitPrice),textCell([...p.grns].join(', ')),textCell([...p.gsns].join(', ')),badge(p.close<=p.minimum?'Reorder':'In stock',p.close<=p.minimum)])) ),btn('Download Excel','excel:all'));
}
const registerDocs=type=>byNewest().filter(d=>d.type===type&&match(d.no,d.date,supplier(d)?.name,d.employee,d.reference,d.debitNo,d.manualNote,d.gateNo,d.branch,d.issuedBy,changes(d)));
function register(type){
  const docs=registerDocs(type);
  const items=d=>d.lines.map(l=>product(l.product)?.name+' · '+qty(l.qty)+(linePrice(d,l)==null?'':' · '+priceText(linePrice(d,l)))).join('\n');
  const people=d=>[d.issuedBy,d.deliveryName,d.deliveryNIC,d.deliveryPhone];
  const peopleHeaders=['Issued by','Delivery person','Delivery NIC','Delivery phone'];
  const value=d=>d.lines.reduce((n,l)=>n+l.price*l.qty/1000,0)/100;
  let headers=['Document no.','Date','Company / Employee','Products / Quantities / Unit prices','GRN reference'];
  let rows=docs.map(d=>[d.no,d.date,supplier(d)?.name||d.employee,items(d),d.reference]);
  if(type==='SALE'){
    headers=['Sale no.','Date','Buyer','Products / Quantities / Unit prices','Sale value (LKR)'];
    rows=docs.map(d=>[d.no,d.date,d.employee,items(d),value(d)]);
  }
  if(type==='SINGLE'){
    headers=['Entry no.','Date','Company','Branch','Products / Quantities / Unit prices','Debit note date','Debit note no.','Manual note','Gate no.','Linked document'];
    rows=docs.map(d=>[d.no,d.date,supplier(d)?.name,d.branch,items(d),d.debitDate,d.debitNo,d.manualNote,d.gateNo,d.reference]);
  }
  if(['GRN','GSN','SINGLE'].includes(type)){
    headers.push(...peopleHeaders);
    rows.forEach((r,i)=>r.push(...people(docs[i])));
  }
  return {docs,headers,rows};
}
function recoveredRegister(){
  const rows=byNewest().filter(d=>d.type==='JOB').flatMap(d=>d.lines.filter(l=>l.dir>0).map(l=>{
    const p=product(l.product);
    return {d,p,l};
  })).filter(({d,p})=>match(d.date,d.no,d.reference,p.sku,p.name));
  return panel('Recovered items from Job Cards',table(['Date','Job Card','GRN reference','Product ID / SKU','Product name','Quantity','Unit'],rows.map(({d,p,l})=>[esc(d.date),btn(esc(d.no),'view:'+d.id),textCell(d.reference),esc(p.sku),esc(p.name),qty(l.qty),esc(p.unit)])));
}
function modulePage(type){
  const all=byNewest().filter(d=>d.type===type), current=all.filter(d=>d.date.startsWith(dateNow().slice(0,7)));
  const {docs,headers,rows}=register(type);
  const extras=['GRN','GSN'].includes(type)?btn('Add company','new:companies')+' '+btn('Add product','new:products'):['JOB','SALE','SINGLE'].includes(type)?btn('Add product','new:products'):'';
  const metrics=[['Total documents',all.length],['This month',current.length]];
  if(type==='SALE') metrics.push(['Sales this month',money(current.flatMap(d=>d.lines).reduce((n,l)=>n+l.price*l.qty/1000,0))]);
  if(type==='JOB') metrics.push(['Recovery lines',current.flatMap(d=>d.lines).filter(l=>l.dir>0).length]);
  if(['GRN','GSN'].includes(type)) metrics.push(['Companies this month',new Set(current.map(d=>d.company)).size]);
  return cards(metrics)+panel(titles[type]+' register',toolbar()+paged([...headers,''],rows.map((r,i)=>[
    ...r.map(v=>typeof v==='number'?money(v*100):textCell(v).replaceAll('\n','<br>')),docsActions(docs[i])
  ])),btn('Download Excel','register:'+type)+' '+extras)+(type==='GRN'?recoveredRegister():'');
}
const stockHeaders=['Product ID / SKU','Product','Unit','Opening stock','GRN','Single Entries','Total stock (Opening + GRN + Single Entries)','GSN','Job Cards','Parts Shop','Total stock out (GSN + Job Cards + Parts Shop)','Summary'];
const stockRows=()=>summary(month).filter(p=>match(p.sku,p.name)).map(p=>{
  const incoming=p.open+p.GRN+p.SINGLE, jobNet=p.used-p.recovered;
  const outgoing=p.GSN+jobNet+p.SALE;
  return [p.sku,p.name,p.unit,...[p.open,p.GRN,p.SINGLE,incoming,p.GSN,jobNet,p.SALE,outgoing,incoming-outgoing].map(n=>n/1000)];
});
function stockPage(){
  return panel('Stock',toolbar('<label>Stock month <input id="month" type="month" value="'+esc(month)+'"></label>')+
    '<p class="stock-note">Opening stock is the balance before the selected month. Job Cards show quantities consumed minus quantities recovered. Negative Job Card quantities represent net recovery.</p>'+
    paged(stockHeaders,stockRows().map(r=>r.map(v=>typeof v==='number'?qty(v*1000):esc(v)))),btn('Download Excel','stockExcel'));
}
const monthlyHeaders=['SKU','Product','Unit','Opening','Received','Single Entries','Issued','Job consumed','Job recovered','Parts sales','Closing','Current unit price (LKR)'];
const monthlyRows=selected=>summary(selected).map(p=>[p.sku,p.name,p.unit,...[p.open,p.GRN,p.SINGLE,p.GSN,p.used,p.recovered,p.SALE,p.close].map(n=>n/1000),priceExcel(p.unitPrice)]);
function reports(){
  const rows=monthlyRows(month).filter(r=>match(...r.slice(0,3)));
  const docs=state.docs.filter(d=>d.date.startsWith(month));
  return cards([['Receipts',docs.filter(d=>d.type==='GRN').length],['Issues',docs.filter(d=>d.type==='GSN').length],['Job cards',docs.filter(d=>d.type==='JOB').length],['Sales',docs.filter(d=>d.type==='SALE').length]])+
  panel('Monthly stock summary',toolbar('<label>Reporting month <input id="month" type="month" value="'+esc(month)+'"></label>')+paged(monthlyHeaders,rows.map(r=>r.map((v,i)=>i===monthlyHeaders.length-1?(v===''?'—':money(v*100)):typeof v==='number'?qty(v*1000):esc(v)))),btn('Download Excel','excel:month'));
}
function directory(){
  const isProduct=page==='products';
  const list=state[page].filter(p=>match(...Object.values(p)));
  return panel(modules[page][0],toolbar()+paged(isProduct?['SKU','Product','Category','Unit','Reorder level','Unit price (LKR)','']:['Company','Contact','Address'],list.map(p=>isProduct?[esc(p.sku),esc(p.name),esc(p.category),esc(p.unit),qty(p.minimum),priceText(p.unitPrice),btn('Edit product','price:'+p.id)]:[esc(p.name),textCell(p.contact),textCell(p.address)])));
}
function render(){
  const focus=document.activeElement?.id==='search', pos=focus?$('#search').selectionStart:null;
  $('#nav').innerHTML=Object.entries(modules).map(([k,[title,icon]])=>(k==='overview'?'<div class="label">Workspace</div>':k==='GRN'?'<div class="label">Operations</div>':k==='reports'?'<div class="label">Reporting & setup</div>':'')+'<a href="#'+k+'" '+(page===k?'aria-current="page"':'')+'><i aria-hidden="true">'+icon+'</i>'+title+'</a>').join('');
  const [title,,sub,action]=modules[page];
  $('#crumb').textContent='Workspace / '+title;
  const body=!ready?panel('Inventory connection','<div class="panelhead">'+esc(error||'Loading inventory…')+'</div>'):page==='overview'?dashboard():page==='inventory'?inventory():page==='reports'?reports():['products','companies'].includes(page)?directory():modulePage(page);
  $('#main').innerHTML='<div class="heading"><div><h1>'+title+'</h1><p>'+sub+'</p></div>'+(ready&&action?btn('+ '+action,'new:'+page,'primary'):'')+'</div>'+(ready&&error?'<p class="error">'+esc(error)+'</p>':'')+body;
  if(focus&&$('#search')){$('#search').focus();$('#search').setSelectionRange(pos,pos)}
}
function notify(message){$('#toast').textContent=message;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').textContent='',4200)}
async function api(raw){
  const response=await fetch('/api/inventory',raw?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(raw)}:{});
  const data=await response.json();
  if(!response.ok) throw new Error(data.error||'Could not connect to inventory.');
  state=data;ready=true;error='';
}
async function refresh(){
  try{await api()}catch(e){error=e.message}
  render();
}
function route(){const key=location.hash.slice(1);page=Object.hasOwn(modules,key)?key:'overview';search='';limit=100;render()}
function input(label,name,value='',type='text',attrs='required'){
  return '<label>'+label+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+attrs+'></label>';
}
const option=(value,label,current)=>'<option value="'+esc(value)+'" '+(value===current?'selected':'')+'>'+esc(label)+'</option>';
const editablePrice=type=>['SALE','GSN'].includes(type);
const productOptions=selected=>'<option value="">Select product by name or SKU</option>'+state.products.map(p=>option(p.id,p.sku+' · '+p.name+' ('+p.unit+')',selected)).join('');
const productFields=()=>input('Product code / SKU','sku')+input('Product name','name')+input('Category','category')+input('Unit','unit','pcs')+input('Reorder level','minimum',0,'number','min="0" step="0.001" required')+input('Unit price (LKR)','unitPrice','','number','min="0" max="100000000" step="0.01" required');
function row(type,l={}){
  const el=document.createElement('div');el.className='line';
  el.innerHTML=(type==='JOB'?'<label>Movement<select name="dir">'+option('-1','Consume',String(l.dir??-1))+option('1','Recover',String(l.dir??-1))+'</select></label>':'')+
  '<label>Product name<select name="product" required>'+productOptions(l.product)+'</select></label>'+
  input('Quantity','qty',l.qty?l.qty/1000:'','number','min="0.001" max="1000000000" step="0.001" required')+
  (editablePrice(type)?input('Unit price (LKR)','price','','number','min="0" max="100000000" step="0.01" '+(type==='SALE'?'required':'')):'')+
  btn('Remove','remove')+'<span class="sub full" data-line-price></span>'+
  (type==='JOB'?'<div class="full" data-recovery></div>':'');
  $('#lines').append(el);
  const picker=el.querySelector('[name=product]'), price=el.querySelector('[name=price]');
  const recover=el.querySelector('[data-recovery]');
  const updateRecovery=()=>{
    const p=product(picker.value), count=Number(el.querySelector('[name=qty]').value);
    if(recover) recover.innerHTML=el.querySelector('[name=dir]').value==='1'?
      '<div class="recovery-tools">'+btn('+ Add product','inlineProduct')+'</div>'+
      table(['Product ID / SKU','Recovered product','Quantity'],p?[[esc(p.sku),esc(p.name),count>0?qty(count*1000)+' '+esc(p.unit):'—']]:[],'Select a product and enter the recovered quantity.'):'';
  };
  const update=()=>{
    const p=product(picker.value);
    if(price) price.value=p?.unitPrice==null?'':p.unitPrice/100;
    el.querySelector('[data-line-price]').textContent=p?'Master unit price: '+(p.unitPrice==null?'Not set':money(p.unitPrice)):'';
    updateRecovery();
  };
  picker.addEventListener('change',update);
  el.querySelector('[name=dir]')?.addEventListener('change',updateRecovery);
  el.querySelector('[name=qty]').addEventListener('input',updateRecovery);
  update();
}
function showForm(type,d){
  const dialog=$('#modal'), form=$('#form');
  form.dataset.type=type;form.dataset.id=d?.id||'';form.dataset.revision=d?.revision||'';form.dataset.requestKey=crypto.randomUUID();
  let fields='';
  if(type==='productPrice'){
    form.dataset.previousPrice=JSON.stringify(d.unitPrice??null);
    form.dataset.previousName=d.name;
    fields='<p class="full">'+esc(d.sku)+'</p>'+
      input('Product name','name',d.name,'text','required maxlength="160"')+
      input('Unit price (LKR)','unitPrice',d.unitPrice==null?'':d.unitPrice/100,'number','min="0" max="100000000" step="0.01"');
  } else if(type==='companies') fields=input('Company name','name')+input('Contact details','contact','','text','')+input('Address','address','','text','');
  else if(type==='products') fields=productFields();
  else {
    const prefix={GRN:'GRN',GSN:'GSN',JOB:'JOB',SALE:'SALE',SINGLE:'SGL'}[type];
    let number=state.docs.filter(x=>x.type===type).length+1, suggestion;
    do{suggestion=prefix+'-'+dateNow().slice(0,4)+'-'+String(number++).padStart(4,'0')}while(state.docs.some(x=>x.type===type&&x.no===suggestion));
    fields=input(type==='GSN'?'GSN / GSIN number':'Document number','no',d?.no||suggestion,'text',d?'readonly required':'required')+input('Transaction date','date',d?.date||dateNow(),'date');
    if(['GRN','GSN'].includes(type)) fields+='<label>Company<select name="company" required><option value="">'+(state.companies.length?'Select company':'Add a company in Companies first')+'</option>'+state.companies.map(c=>option(c.id,c.name,d?.company)).join('')+'</select></label>';
    if(type==='SINGLE') fields+=input('Company name','companyName','Singer','text','readonly')+
      input('Company address','companyAddress','','text','maxlength="300" required')+
      input('Company contact details','companyContact','','text','maxlength="160"')+
      input('Company branch','branch');
    if(['GRN','GSN','SINGLE'].includes(type)) fields+=input('Issued by','issuedBy','','text','')+input('Delivery person name','deliveryName','','text','')+input('Delivery person NIC','deliveryNIC','','text','')+input('Delivery person phone number','deliveryPhone','','tel','');
    if(type==='JOB'||type==='SALE') fields+=input(type==='JOB'?'Employee name(s)':'Buyer name','employee',d?.employee||'','text',type==='JOB'?'required':'');
    if(['GSN','JOB','SALE','SINGLE'].includes(type)) fields+=input(type==='SINGLE'?'Linked GRN, GSN or sale number':'GRN reference (optional)','reference',d?.reference||'','text','');
    if(type==='SINGLE') fields+=input('Debit note date','debitDate',dateNow(),'date')+input('Debit note number','debitNo')+input('Manual note','manualNote','','text','')+input('Gate number','gateNo');
    fields+='<label class="full">Notes<textarea name="notes">'+esc(d?.notes)+'</textarea></label>';
  }
  const hasLines=Object.hasOwn(titles,type);
  form.innerHTML='<div class="heading"><h2>'+esc(type==='productPrice'?'Edit product':d?'Edit dismantling job':modules[type][3])+'</h2>'+btn('Close','close')+'</div><div class="grid">'+fields+'</div>'+
    (hasLines?'<div class="actions"><h3>Product lines</h3>'+btn('+ Add item','line')+(['GRN','GSN','SINGLE'].includes(type)?btn('+ Add product','inlineProduct'):'')+'</div>'+(type==='JOB'?'<p>Choose Consume for equipment and Recover for parts or metals.</p>':'')+'<div id="lines"></div>':'')+
    '<p class="error" id="formerror" role="alert"></p><div class="actions">'+btn('Cancel','close')+'<button type="submit">'+(hasLines?'Post to inventory':'Save record')+'</button></div>';
  if(hasLines){if(d)d.lines.forEach(l=>row(type,l));else {row(type);if(type==='JOB')row(type,{dir:1})}}
  if(!dialog.open) dialog.showModal();
}
const letterhead=[
  'Ceylon Waste Managment Limited',
  'No. 300, IDH road, Kolonnawa',
  '0114 336 336  |  www.ewate.lk  |  info@ewaste.lk'
];
function docMetadata(d){
  const c=supplier(d), showCompany=['GRN','GSN','SINGLE'].includes(d.type);
  return [['Document number',d.no],['Date',d.date],['Company / Supplier',c?.name||(showCompany?'—':'')],
    ['Company contact details',c?.contact||(showCompany?'—':'')],['Company address',c?.address||(showCompany?'—':'')],['Company branch',d.branch],
    ['Issued by',d.issuedBy],['Delivery person name',d.deliveryName],['Delivery person NIC',d.deliveryNIC],
    ['Delivery person phone',d.deliveryPhone],['Employee / Buyer',d.employee],['Reference',d.reference],
    ['Debit note date',d.debitDate],['Debit note number',d.debitNo],['Manual note',d.manualNote],['Gate number',d.gateNo]]
    .filter(([,v])=>v);
}
const docLineHeaders=['SKU','Product','Movement','Quantity','Unit','Unit price (LKR)','Line value (LKR)'];
function docLines(d){
  return d.lines.map(l=>{
    const p=product(l.product), price=linePrice(d,l);
    return [p.sku,p.name,l.dir>0?'Stock in':'Stock out',qty(l.qty),p.unit,priceText(price),price==null?'—':money(price*l.qty/1000)];
  });
}
function docContent(d){
  return '<header class="letterhead"><h2>'+esc(letterhead[0])+'</h2>'+letterhead.slice(1).map(line=>'<p>'+esc(line)+'</p>').join('')+'</header>'+
    '<h1>'+titles[d.type]+'</h1><div class="grid">'+docMetadata(d).map(([k,v])=>'<p><strong>'+k+'</strong><br>'+esc(v)+'</p>').join('')+'</div>'+
    (d.lines.length?table(docLineHeaders,docLines(d).map(r=>r.map(esc))):'')+
    (d.notes?'<p><strong>Notes</strong><br>'+esc(d.notes)+'</p>':'');
}
function view(d){
  $('#form').innerHTML='<div class="actions">'+btn('Close','close')+btn('Download PDF','pdf:'+d.id)+btn('Print','print:'+d.id)+'</div>'+docContent(d);
  $('#modal').showModal();
}
function printDoc(d){
  const section=document.createElement('section');section.className='printonly';section.innerHTML=docContent(d);
  document.body.append(section);document.body.classList.add('printing');
  window.addEventListener('afterprint',()=>{section.remove();document.body.classList.remove('printing')},{once:true});window.print();
}
function readProduct(raw){
  return {...raw,op:'product',minimum:Math.round(Number(raw.minimum)*1000),unitPrice:Math.round(Number(raw.unitPrice)*100)};
}
const productDialog=$('#product-modal'), productForm=$('#product-form');
let inlineLine;
function openInlineProduct(targetLine){
  const lines=[...$('#lines').querySelectorAll('.line')];
  inlineLine=targetLine??lines.find(el=>!el.querySelector('[name=product]').value);
  productForm.dataset.requestKey=crypto.randomUUID();
  productForm.innerHTML='<div class="heading"><h2>New product</h2>'+btn('Cancel','closeProduct')+'</div>'+
    '<div class="grid">'+productFields()+'</div><p class="error" role="alert"></p><button type="submit">Save product and select</button>';
  productDialog.showModal();
}
productDialog.addEventListener('cancel',e=>{if(productForm.querySelector('[type=submit]:disabled')) e.preventDefault()});
productForm.addEventListener('submit',async e=>{
  e.preventDefault();
  const submit=productForm.querySelector('[type=submit]'), error=productForm.querySelector('.error');
  if(submit.disabled) return;
  submit.disabled=true;
  error.textContent='';
  const raw=readProduct(Object.fromEntries(new FormData(productForm)));
  try{
    await api({...raw,key:productForm.dataset.requestKey});
    const saved=state.products.find(p=>p.sku===raw.sku.trim().slice(0,40).toUpperCase());
    if(!saved) throw new Error('The product could not be found. Refresh inventory and try again.');
    if(!inlineLine){
      row($('#form').dataset.type);
      inlineLine=$('#lines').lastElementChild;
    }
    for(const picker of $('#lines').querySelectorAll('[name=product]')){
      const selected=picker.closest('.line')===inlineLine;
      picker.innerHTML=productOptions(selected?saved.id:picker.value);
      if(selected) picker.dispatchEvent(new Event('change'));
    }
    productDialog.close();
    inlineLine.querySelector('[name=qty]').focus();
    render();
    notify('Product added. Save the document to post its stock movement.');
  }catch(err){error.textContent=err.message}
  finally{submit.disabled=false}
});
$('#form').addEventListener('submit',async e=>{
  e.preventDefault();
  const form=e.currentTarget,max=form.querySelector('[type=submit]'), type=form.dataset.type;
  if(!max||max.disabled||productDialog.open) return;
  if(type==='SINGLE'&&!$('#lines').children.length){
    $('#formerror').textContent='Add at least one item.';
    return;
  }
  let raw=Object.fromEntries(new FormData(form));
  if(type==='products') raw=readProduct(raw);
  else if(type==='productPrice'){
    raw.op=type;
    raw.id=form.dataset.id;
    raw.previousName=form.dataset.previousName;
    raw.previousPrice=JSON.parse(form.dataset.previousPrice);
    raw.unitPrice=raw.unitPrice===''?null:Math.round(Number(raw.unitPrice)*100);
  }
  else if(type==='companies') raw.op='company';
  else{
    raw.op='document';raw.type=type;
    if(form.dataset.id){raw.id=form.dataset.id;raw.revision=Number(form.dataset.revision)}
    raw.lines=[...form.querySelectorAll('.line')].map(el=>({product:el.querySelector('[name=product]').value,qty:Math.round(Number(el.querySelector('[name=qty]').value)*1000),dir:Number(el.querySelector('[name=dir]')?.value),price:el.querySelector('[name=price]')?.value ? Math.round(Number(el.querySelector('[name=price]').value)*100) : undefined}));
  }
  raw.key=form.dataset.requestKey;
  max.disabled=true;$('#formerror').textContent='';
  try{await api(raw);$('#modal').close();render();notify('Record saved successfully.')}
  catch(err){$('#formerror').textContent=err.message}
  finally{max.disabled=false}
});
$('#modal').addEventListener('cancel',e=>{if($('#form [type=submit]:disabled')) e.preventDefault()});
$('#main').addEventListener('input',e=>{if(e.target.id==='search'){search=e.target.value;limit=100;render()}});
$('#main').addEventListener('change',e=>{if(e.target.id==='month'&&e.target.value){month=e.target.value;render()}});
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-action]');if(!b)return;
  if($('#form [type=submit]:disabled')) return;
  const [a,id]=b.dataset.action.split(':');
  if(a==='new')showForm(id);
  if(a==='price'&&product(id))showForm('productPrice',product(id));
  if(a==='inlineProduct')openInlineProduct(b.closest('.line'));
  if(a==='closeProduct'&&!productForm.querySelector('[type=submit]:disabled'))productDialog.close();
  if(a==='close')$('#modal').close();
  if(a==='line')row($('#form').dataset.type);
  if(a==='remove')b.closest('.line').remove();
  if(a==='inventory'){inventoryTab=id;search='';limit=100;render()}
  if(a==='more'){limit+=100;render()}
  const d=state.docs.find(d=>d.id===id);
  if(a==='view'&&d)view(d);
  if(a==='edit'&&d)showForm('JOB',d);
  if(a==='print'&&d)printDoc(d);
  if(a==='pdf'&&d) pdf(d.no+'.pdf',letterhead,titles[d.type],docMetadata(d),docLineHeaders,docLines(d),d.notes)
    .catch(()=>alert('The PDF could not be downloaded. Use Print to save a PDF.'));

  if(a==='register'){
    const {headers,rows}=register(id);
    excel('CWM-'+titles[id].replaceAll(' ','-')+'-Register-'+dateNow()+'.xlsx',{Register:[headers,...rows.map(r=>r.map(v=>v??''))]});
  }
  if(a==='stockExcel') excel('CWM-Stock-'+month+'.xlsx',{Stock:[stockHeaders,...stockRows()]});
  if(a==='excel'){
    const saved=search;search='';
    const mo=id==='month'?month:null;
    const stock=summary().map(p=>[p.sku,p.name,p.category,p.unit,p.close/1000,priceExcel(p.unitPrice),[...p.grns].join(', '),[...p.gsns].join(', ')]);
    const sheets=mo?{'Monthly Summary':[monthlyHeaders,...monthlyRows(mo)]}:{'Stock Balances':[['SKU','Product','Category','Unit','Available','Unit price (LKR)','GRN No.','GSN / GSIN No.'],...stock]};
    sheets['Movement Ledger']=[movementHeaders,...movementRows(mo).map(r=>r.slice(0,12))];
    search=saved;excel('CWM-Inventory-'+(mo||dateNow())+'.xlsx',sheets);
  }
});
$('#refresh').addEventListener('click',refresh);
window.addEventListener('hashchange',route);
route();refresh();
