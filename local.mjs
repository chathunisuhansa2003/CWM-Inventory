import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import worker from './dist/server/index.js';
import {configuredFolder, watchBackups} from './backup.mjs';
const dbPath=process.env.INVENTORY_DB||'inventory.sqlite';
const db=new DatabaseSync(dbPath);
db.exec('CREATE TABLE IF NOT EXISTS inventory_events (seq INTEGER PRIMARY KEY AUTOINCREMENT, request_id TEXT NOT NULL UNIQUE, payload TEXT NOT NULL)');
let backups;
try {
  const folder=configuredFolder();
  if(folder){
    backups=watchBackups({dbPath,folder});
    backups.queue();
  }
}catch(error){console.error('[Inventory backup] Disabled: '+error.message)}
const DB={prepare(sql){
  const s=db.prepare(sql);
  return {all:async()=>({results:s.all()}),bind:(...args)=>({run:async()=>{
    const meta=s.run(...args);
    if(meta.changes) backups?.queue();
    return {meta};
  }})};
}};
const server=createServer(async(req,res)=>{
  try{
    const chunks=[];
    for await (const chunk of req) chunks.push(chunk);
    const response=await worker.fetch(new Request(new URL(req.url,'http://'+req.headers.host),{method:req.method,headers:req.headers,body:chunks.length?Buffer.concat(chunks):undefined}),{DB});
    res.writeHead(response.status,Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  }catch{res.writeHead(500).end()}
}).listen(Number(process.env.PORT||3000),'0.0.0.0',()=>{
  console.log('Inventory server on port '+server.address().port);
});

if(backups){
  let stopping=false;
  async function shutdown(){
    if(stopping) return;
    stopping=true;
    await new Promise(resolve=>server.close(resolve));
    if(!await backups.stop()) process.exitCode=1;
    db.close();
  }
  process.once('SIGINT',()=>{void shutdown()});
  process.once('SIGTERM',()=>{void shutdown()});
}
