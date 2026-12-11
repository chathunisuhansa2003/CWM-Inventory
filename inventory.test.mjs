import test from 'node:test';
import assert from 'node:assert/strict';
import {inventory,validate} from './worker.js';
test('receiving, dismantling, dispatch, sales, and revisions protect stock history',()=>{
  const events=[];
  const post=raw=>{const result=validate(raw,inventory(events));events.push(result);return result.value};
  const company=post({op:'company',name:'Supplier'}).id;
  const equipment=post({op:'product',sku:'PC',name:'Computer',category:'Equipment',unit:'pcs'}).id;
  const metal=post({op:'product',sku:'CU',name:'Copper',category:'Metal',unit:'kg'}).id;
  const item=(product,qty,dir,price=0)=>({product,qty,dir,price});
  const document=(type,no,date,lines,extra={})=>({op:'document',type,no,date,lines,company,...extra});
  post(document('GRN','GRN-1','2026-11-28',[item(equipment,4000)]));
  const job=post(document('JOB','JOB-1','2026-12-01',[item(equipment,2000,-1),item(metal,2750,1)],{employee:'Worker',reference:'GRN-1'}));
  post(document('GSN','GSN-1','2026-12-02',[item(equipment,1000)],{reference:'GRN-1'}));
  post(document('SALE','SALE-1','2026-12-02',[item(metal,1250,0,10000)]));
  post(document('SINGLE','SGL-1','2026-12-02',[],{debitDate:'2026-12-02',debitNo:'DN-1',gateNo:'G-7',reference:'GSN-1'}));
  assert.throws(()=>post(document('SALE','SALE-2','2026-12-02',[item(metal,1501)])),/Insufficient stock/);
  assert.throws(()=>post(document('GSN','GSN-2','2026-11-27',[item(equipment,1000)])),/Insufficient stock/);
  assert.throws(()=>post(document('JOB','JOB-1','2026-12-01',[item(equipment,2000,-1),item(metal,500,1)],{id:job.id,revision:1,employee:'Worker'})),/Insufficient stock/);
  const revised=post(document('JOB','JOB-1','2026-12-01',[item(equipment,2000,-1),item(metal,3000,1)],{id:job.id,revision:1,employee:'Worker'}));
  assert.equal(revised.revision,2);
  assert.equal(inventory(events).docs.length,5);
  assert.throws(()=>post(document('GRN','GRN-1','2026-12-03',[item(equipment,1000)])),/unique/);
});

test('product price edits preserve posted prices and default new sales',()=>{
  const events=[];
  const post=raw=>{const event=validate(raw,inventory(events));events.push(event);return event.value};
  const company=post({op:'company',name:'Supplier'}).id;
  const product=post({op:'product',sku:'RAM',name:'RAM',category:'Parts',unit:'pcs',unitPrice:25025}).id;
  const base={op:'document',date:'2026-12-01',company};
  post({...base,type:'GRN',no:'GRN-1',lines:[{product,qty:4000}]});
  assert.throws(()=>post({op:'productPrice',id:product,previousPrice:25025,unitPrice:-1}),/valid unit price/);
  post({op:'productPrice',id:product,previousPrice:25025,unitPrice:32500});
  assert.throws(()=>post({op:'productPrice',id:product,previousPrice:25025,unitPrice:40000}),/changed/);
  post({...base,type:'SALE',no:'SALE-1',lines:[{product,qty:1000}]});
  post({...base,type:'SALE',no:'SALE-2',lines:[{product,qty:1000,price:0}]});
  const state=inventory(events);
  assert.equal(state.products.length,1);
  assert.equal(state.products[0].unitPrice,32500);
  assert.equal(state.docs[0].lines[0].unitPrice,25025);
  assert.equal(state.docs[1].lines[0].price,32500);
  assert.equal(state.docs[2].lines[0].price,0);
});

test('new recovered products enter stock and Single Entries use a fixed Singer with the entered address',()=>{
  const events=[];
  const post=raw=>{
    const event=validate(raw,inventory(events));
    events.push(event);
    return event.value;
  };
  const supplier=post({op:'company',name:'Another Company',address:'Old address'});
  const equipment=post({op:'product',sku:'PC',name:'Computer',category:'Equipment',unit:'pcs'});
  const date='2026-12-09';
  post({op:'document',type:'GRN',no:'GRN-1',date,company:supplier.id,lines:[{product:equipment.id,qty:1000}]});
  const recovered=post({op:'product',sku:'RAM',name:'Memory module',category:'Parts',unit:'pcs'});
  post({op:'document',type:'JOB',no:'JOB-1',date,employee:'Operator',lines:[
    {product:equipment.id,qty:1000,dir:-1},
    {product:recovered.id,qty:2000,dir:1}
  ]});
  const separateItem=post({op:'product',sku:'SSD',name:'Storage drive',category:'Parts',unit:'pcs'});
  const single={op:'document',type:'SINGLE',no:'SGL-1',date,company:supplier.id,companyName:'Override attempt',
    branch:'Kandy',companyAddress:'New Kandy address',companyContact:'0771234567',debitDate:date,debitNo:'DN-1',
    gateNo:'G-1',lines:[{product:separateItem.id,qty:3000}]};
  assert.throws(()=>post({...single,companyAddress:'  '}),/Singer company address/);
  const entry=post(single);
  assert.deepEqual(entry.supplier,{name:'Singer',address:'New Kandy address',contact:'0771234567'});
  assert.equal(entry.branch,'Kandy');
  assert.equal(entry.company,'');
  assert.equal(inventory(events).companies.length,1);
  post({op:'document',type:'GSN',no:'GSN-1',date,company:supplier.id,lines:[
    {product:recovered.id,qty:2000},{product:separateItem.id,qty:3000}
  ]});
  assert.throws(()=>post({op:'document',type:'GSN',no:'GSN-2',date,company:supplier.id,
    lines:[{product:recovered.id,qty:1000}]}),/Insufficient stock/);
});
