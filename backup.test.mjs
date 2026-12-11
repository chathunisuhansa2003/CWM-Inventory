import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readdir,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {DatabaseSync} from 'node:sqlite';
import {snapshotInventory,watchBackups} from './backup.mjs';

async function fixture(t) {
  const dir=await mkdtemp(join(tmpdir(),'cwm-backup-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const dbPath=join(dir,'inventory.sqlite'), out=join(dir,'drive');
  await mkdir(out);
  return {dir,dbPath,out};
}
function createSource(dbPath) {
  const db=new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE inventory_events(seq INTEGER PRIMARY KEY AUTOINCREMENT, request_id TEXT NOT NULL UNIQUE, payload TEXT NOT NULL)');
  return db;
}
function add(db,value) {
  db.prepare('INSERT INTO inventory_events(request_id,payload) VALUES(?,?)').run(randomUUID(),JSON.stringify(value));
}
async function backupsIn(dir){return (await readdir(dir)).filter(x=>x.endsWith('.sqlite'));}
function eventsIn(path) {
  const db=new DatabaseSync(path,{readOnly:true});
  try {
    assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');
    assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode,'delete');
    return db.prepare('SELECT payload FROM inventory_events ORDER BY seq').all().map(row=>JSON.parse(row.payload));
  } finally {db.close();}
}
test('empty databases are not backed up; live WAL is captured as a standalone copy',async t=>{
  const {dir,dbPath,out}=await fixture(t);
  const db=createSource(dbPath);
  try {
    assert.equal((await snapshotInventory(dbPath,out)).status,'empty');
    assert.equal((await backupsIn(out)).length,0);
    await assert.rejects(snapshotInventory(dbPath,dir),/separate folder/);
    const event={op:'product',value:{sku:'DEMO-RAM'}};
    add(db,event);
    assert.ok((await readFile(dbPath+'-wal')).length);
    const copy=await snapshotInventory(dbPath,out);
    assert.deepEqual(eventsIn(copy.path),[event]);
    assert.equal((await readdir(out)).length,1);
  } finally {db.close();}
});

test('automatic backups retry without preventing saves and update their session copy',async t=>{
  const {dir,dbPath}=await fixture(t);
  const db=createSource(dbPath), unavailable=join(dir,'offline'), warnings=[];
  const watcher=watchBackups({dbPath,folder:unavailable,delay:10,retryDelay:20,log:{info(){},error(x){warnings.push(x);}}});
  try {
    add(db,{entry:1});
    watcher.queue();
    for(let i=0;!warnings.length&&i<100;i++)await sleep(10);
    assert.match(warnings[0],/still saved locally/);
    await mkdir(unavailable);
    for(let i=0;!(await backupsIn(unavailable)).length&&i<100;i++)await sleep(10);
    add(db,{entry:2});
    watcher.queue();
    assert.equal(await watcher.stop(),true);
    const copies=await backupsIn(unavailable);
    assert.equal(copies.length,1);
    assert.deepEqual(eventsIn(join(unavailable,copies[0])),[{entry:1},{entry:2}]);
  } finally {await watcher.stop();db.close();}
});

test('real local API saves a product and flushes a backup on normal shutdown',{timeout:10000,skip:process.platform==='win32'},async t=>{
  const {dbPath,out}=await fixture(t);
  const processes=[];
  t.after(()=>{for(const p of processes)if(p.exitCode===null)p.kill('SIGKILL');});
  async function start(source,backupDir) {
    const p=spawn(process.execPath,['local.mjs'],{env:{...process.env,PORT:'0',INVENTORY_DB:source,INVENTORY_BACKUP_DIR:backupDir}});
    processes.push(p);
    const exit=once(p,'exit');
    let logs='', stderr='';
    p.stdout.on('data',x=>{logs+=x;});
    p.stderr.on('data',x=>{stderr+=x;});
    for(let i=0;!/port (\d+)/.test(logs)&&p.exitCode===null&&i<100;i++)await sleep(10);
    const port=logs.match(/port (\d+)/)?.[1];
    assert.ok(port,stderr);
    return {p,exit,url:'http://127.0.0.1:'+port};
  }
  const {p,exit,url}=await start(dbPath,out);
  const response=await fetch(url+'/api/inventory',{
    method:'POST',headers:{'Content-Type':'application/json',origin:url},
    body:JSON.stringify({key:randomUUID(),op:'product',sku:'DEMO',name:'Demo item',unit:'pcs',category:'Test'})
  });
  assert.equal(response.status,200);
  assert.equal((await response.json()).products[0].sku,'DEMO');
  p.kill('SIGTERM');
  assert.deepEqual(await exit,[0,null]);
  const names=await backupsIn(out);
  assert.equal(names.length,1);
  const copy=join(out,names[0]);
  assert.equal(eventsIn(copy)[0].value.sku,'DEMO');
  const restored=await start(copy,join(out,'disabled-for-test'));
  const result=await fetch(restored.url+'/api/inventory');
  assert.equal((await result.json()).products[0].sku,'DEMO');
  restored.p.kill('SIGTERM');
  await restored.exit;
});
