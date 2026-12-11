import {readFile, writeFile, mkdir, copyFile} from 'node:fs/promises';
await mkdir('dist/server',{recursive:true});
await mkdir('dist/.openai',{recursive:true});
const assets = {};
for(const [route,file,type] of [['/','index.html','text/html'],['/app.js','app.js','text/javascript'],['/style.css','style.css','text/css'],['/exports.js','exports.js','text/javascript']]){
  assets[route]=[type+'; charset=utf-8',await readFile(file,'utf8')];
}
await writeFile('dist/server/index.js','const assets = '+JSON.stringify(assets)+';\n'+await readFile('worker.js','utf8'));
await copyFile('.openai/hosting.json','dist/.openai/hosting.json');
