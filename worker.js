const types = ['GRN','GSN','JOB','SALE','SINGLE'];
const validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
export function inventory(events){
  const state = {products:[],companies:[],docs:[]};
  for(const event of events){
    if(event.op==='product'){
      const i=state.products.findIndex(p=>p.id===event.value.id);
      if(i<0) state.products.push(event.value);
      else state.products[i]=event.value;
    }
    if(event.op==='company') state.companies.push(event.value);
    if(event.op==='document'){
      const i=state.docs.findIndex(d=>d.id===event.value.id);
      if(i<0) state.docs.push(event.value);
      else state.docs[i]=event.value;
    }
  }
  return state;
}
export function validate(raw,state){
  const fail=message=>{throw new Error(message)};
  const str=(value,max=160)=>String(value??'').trim().slice(0,max);
  const id=crypto.randomUUID();
  if(raw.op==='productPrice'){
    const p=state.products.find(p=>p.id===raw.id);
    if(!p||raw.previousPrice!==(p.unitPrice??null)||
      (raw.previousName!==undefined&&raw.previousName!==p.name)) fail('This product changed. Refresh and reopen it.');
    const name=raw.name===undefined?p.name:str(raw.name);
    if(!name) fail('Enter a product name.');
    if(raw.unitPrice!==null&&(!Number.isInteger(raw.unitPrice)||raw.unitPrice<0||raw.unitPrice>1e10)) fail('Enter a valid unit price.');
    return {op:'product',value:{...p,name,unitPrice:raw.unitPrice}};
  }
  if(raw.op==='product'){
    const sku=str(raw.sku,40).toUpperCase(), name=str(raw.name), unit=str(raw.unit,20), category=str(raw.category,60);
    const minimum=Number(raw.minimum||0);
    if(!sku||!name||!unit||!category||!Number.isInteger(minimum)||minimum<0||minimum>1e12) fail('Enter a product code, name, category, unit and valid reorder level.');
    if(state.products.some(p=>p.sku===sku)) fail('That product code already exists.');
    if(raw.unitPrice!=null&&(!Number.isInteger(raw.unitPrice)||raw.unitPrice<0||raw.unitPrice>1e10)) fail('Enter a valid unit price.');
    return {op:raw.op,value:{id,sku,name,unit,category,minimum,unitPrice:raw.unitPrice??null}};
  }
  if(raw.op==='company'){
    const name=str(raw.name), contact=str(raw.contact), address=str(raw.address,300);
    if(!name) fail('Enter a company name.');
    if(state.companies.some(c=>c.name.toLowerCase()===name.toLowerCase())) fail('That company already exists.');
    return {op:raw.op,value:{id,name,contact,address}};
  }
  if(raw.op!=='document'||!types.includes(raw.type)) fail('Unsupported record type.');
  const {type,date}=raw;
  if(!validDate(date)) fail('Enter a valid transaction date.');
  const existing=raw.id ? state.docs.find(d=>d.id===raw.id) : null;
  if(raw.id&&(!existing||type!=='JOB'||existing.type!=='JOB'||existing.revision!==raw.revision)) fail('This job changed. Refresh and reopen it.');
  const no=existing?.no??str(raw.no,50).toUpperCase();
  if(!no||state.docs.some(d=>d.id!==existing?.id&&d.type===type&&d.no===no)) fail('Enter a unique document number for this module.');
  const company=str(raw.company), employee=str(raw.employee), notes=str(raw.notes,1500), reference=str(raw.reference,50).toUpperCase();
  if(['GRN','GSN'].includes(type)&&!state.companies.some(c=>c.id===company)) fail('Select a company.');
  if(type==='JOB'&&!employee) fail('Enter the employee name.');
  const linked=state.docs.find(d=>d.no===reference&&(type==='SINGLE'?['GRN','GSN','SALE'].includes(d.type):d.type==='GRN'));
  if(reference&&!linked) fail(type==='SINGLE'?'Enter an existing GRN, GSN or sale number.':'Enter an existing GRN number.');
  if(linked && linked.date>date) fail('The linked document must be dated on or before this record.');
  const value={id:existing?.id??id,revision:(existing?.revision??0)+1,type,date,no,company,employee,notes,reference,lines:[]};
  if(['GRN','GSN','SINGLE'].includes(type)){
    const supplier=type==='SINGLE'
      ? {name:'Singer',contact:str(raw.companyContact),address:str(raw.companyAddress,300)}
      : state.companies.find(c=>c.id===company);
    Object.assign(value,{
      supplier:supplier?{name:supplier.name,contact:supplier.contact,address:supplier.address}:null,
      issuedBy:str(raw.issuedBy), deliveryName:str(raw.deliveryName),
      deliveryNIC:str(raw.deliveryNIC,40), deliveryPhone:str(raw.deliveryPhone,40)
    });
  }
  if(type==='SINGLE'){
    value.branch=str(raw.branch);
    value.company='';
    if(raw.lines?.length&&(!value.supplier.address||!value.branch)) fail('Enter the Singer company address and branch.');
    Object.assign(value,{debitDate:str(raw.debitDate,10),debitNo:str(raw.debitNo,60),manualNote:str(raw.manualNote,500),gateNo:str(raw.gateNo,60)});
    if(!validDate(value.debitDate)||!value.debitNo||!value.gateNo) fail('Enter debit note date, debit note number and gate number.');
    if(state.docs.some(d=>d.type==='SINGLE'&&d.debitNo.toLowerCase()===value.debitNo.toLowerCase())) fail('That debit note number already exists.');
  }
  if(type!=='SINGLE'||raw.lines?.length){
    if(!Array.isArray(raw.lines)||!raw.lines.length||raw.lines.length>100) fail('Enter 1 to 100 product lines.');
    for(const line of raw.lines){
      const p=state.products.find(p=>p.id===line.product);
      const qty=Number(line.qty), price=type==='SALE'?Number(line.price??p?.unitPrice??0):0;
      const issuePrice=type==='GSN'?(line.price??p?.unitPrice??null):null;
      const dir=type==='JOB'?Number(line.dir):['GRN','SINGLE'].includes(type)?1:-1;
      if(!p||!Number.isInteger(qty)||qty<1||qty>1e12||![-1,1].includes(dir)||!Number.isInteger(price)||price<0||price>1e10) fail('Check the product, quantity and price on each line.');
      if(issuePrice!==null&&(!Number.isInteger(issuePrice)||issuePrice<0||issuePrice>1e10)) fail('Enter a valid GSN unit price.');
      if(['pcs','units'].includes(p.unit.toLowerCase())&&qty%1000) fail(p.name+' requires a whole number of pieces.');
      if(dir<0&&linked&&!linked.lines.some(l=>l.product===p.id)) fail(p.name+' is absent from the linked GRN.');
      const savedLine=existing?.lines.find(l=>l.product===p.id&&l.dir===dir);
      const unitPrice=type==='GSN'?issuePrice:savedLine ? savedLine.unitPrice??null : p.unitPrice??null;
      value.lines.push({product:p.id,qty,price,dir,unitPrice});
    }
    if(type==='JOB'&&(!value.lines.some(l=>l.dir<0)||!value.lines.some(l=>l.dir>0))) fail('Enter at least one consumed item and one recovered item.');
  }
  const docs=state.docs.map(d=>d.id===value.id?value:d);
  if(!existing) docs.push(value);
  const balances=new Map();
  for(const doc of docs.sort((a,b)=>a.date.localeCompare(b.date))){
    for(const l of [...doc.lines].sort((a,b)=>a.dir-b.dir)){
      const balance=(balances.get(l.product)||0)+l.qty*l.dir;
      if(balance<0) fail('Insufficient stock for '+state.products.find(p=>p.id===l.product).name+' at '+doc.no+' ('+doc.date+').');
      balances.set(l.product,balance);
    }
  }
  return {op:raw.op,value};
}
export default {
  async fetch(request,env){
    const url=new URL(request.url);
    const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'"};
    const json=(value,status=200)=>Response.json(value,{status,headers});
    if(url.pathname!=='/api/inventory'){
      const asset=assets[url.pathname];
      return asset?new Response(asset[1],{headers:{...headers,'Content-Type':asset[0]}}):new Response('Page unavailable',{status:404});
    }
    if(!['GET','POST'].includes(request.method)) return json({error:'Method unavailable.'},405);
    try{
      let raw;
      if(request.method==='POST'){
        if(request.headers.get('origin')!==url.origin||!request.headers.get('content-type')?.startsWith('application/json')) return json({error:'Invalid request origin or format.'},403);
        const body=await request.text();
        if(body.length>100000) return json({error:'Record is too large.'},413);
        try{raw=JSON.parse(body)}catch{return json({error:'Invalid record.'},400)}
        if(!raw||!/^[0-9a-f-]{36}$/.test(raw.key)) return json({error:'Invalid request identifier.'},400);
      }
      if(!env.DB) return json({error:'Inventory database is unavailable.'},503);
      for(let attempt=0;attempt<5;attempt++){
        const {results}=await env.DB.prepare('SELECT seq, request_id, payload FROM inventory_events ORDER BY seq').all();
        const state=inventory(results.map(r=>JSON.parse(r.payload)));
        if(!raw||results.some(r=>r.request_id===raw.key)) return json(state);
        let event;
        try{event=validate(raw,state)}catch(error){return json({error:error.message},400)}
        const result=await env.DB.prepare('INSERT INTO inventory_events (request_id,payload) SELECT ?,? WHERE (SELECT COALESCE(MAX(seq),0) FROM inventory_events)=?').bind(raw.key,JSON.stringify(event),results.at(-1)?.seq??0).run();
        if(result.meta.changes) return json(inventory([...results.map(r=>JSON.parse(r.payload)),event]));
      }
      return json({error:'Inventory is busy. Please retry.'},409);
    }catch(error){
      console.error(error);
      return json({error:'Inventory could not be loaded or saved.'},503);
    }
  }
};
