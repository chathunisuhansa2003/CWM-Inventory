const bytes=new TextEncoder();
const xml=text=>String(text).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const ns='http://schemas.openxmlformats.org';
const main=ns+'/spreadsheetml/2006/main';
const relation=ns+'/officeDocument/2006/relationships';
const packaging=ns+'/package/2006';
const crcTable=Uint32Array.from({length:256},(_,i)=>{
  for(let j=0;j<8;j++) i=(i>>>1)^((i&1)?0xedb88320:0);
  return i;
});
function crc(data){
  let c=0xffffffff;
  for(const v of data)c=(c>>>8)^crcTable[(c^v)&255];
  return (c^0xffffffff)>>>0;
}
function header(size,fields){
  const a=new Uint8Array(size), d=new DataView(a.buffer);
  for(const [offset,v,width] of fields) width===4?d.setUint32(offset,v,true):d.setUint16(offset,v,true);
  return a;
}
function zip(files){
  const parts=[], directory=[];
  let offset=0, total=0;
  for(const [name,value] of Object.entries(files)){
    const n=bytes.encode(name), data=bytes.encode(value), b=data.length, checksum=crc(data);
    const local=header(30,[[0,0x04034b50,4],[4,20],[14,checksum,4],[18,b,4],[22,b,4],[26,n.length]]);
    const central=header(46,[[0,0x02014b50,4],[4,20],[6,20],[16,checksum,4],[20,b,4],[24,b,4],[28,n.length],[42,offset,4]]);
    parts.push(local,n,data);directory.push(central,n);
    offset+=local.length+n.length+b;total+=central.length+n.length;
  }
  const size=directory.length/2;
  return new Blob([...parts,...directory,header(22,[[0,0x06054b50,4],[8,size],[10,size],[12,total,4],[16,offset,4]])],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
export function workbook(sheets){
  const names=Object.keys(sheets);
  const files={
    '[Content_Types].xml':'<Types xmlns="'+packaging+'/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+names.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>',
    '_rels/.rels':'<Relationships xmlns="'+packaging+'/relationships"><Relationship Id="rId1" Type="'+relation+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':'<workbook xmlns="'+main+'" xmlns:r="'+relation+'"><sheets>'+names.map((n,i)=>'<sheet name="'+xml(n)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships xmlns="'+packaging+'/relationships">'+names.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+relation+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'</Relationships>'
  };
  names.forEach((name,i)=>{
    files['xl/worksheets/sheet'+(i+1)+'.xml']='<worksheet xmlns="'+main+'"><sheetData>'+sheets[name].map((row,index)=>'<row r="'+(index+1)+'">'+row.map((v,col)=>{
      const ref=String.fromCharCode(65+col)+(index+1);
      return typeof v==='number'?'<c r="'+ref+'"><v>'+v+'</v></c>':'<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>';
    }).join('')+'</row>').join('')+'</sheetData></worksheet>';
  });
  return zip(files);
}
export function excel(filename,sheets){
  const url=URL.createObjectURL(workbook(sheets)), link=document.createElement('a');
  link.href=url;link.download=filename;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),15000);
}

function wrapText(ctx,text,width){
  const lines=[];
  for(const paragraph of String(text).split(/\r?\n/)){
    let line='';
    for(const word of paragraph.split(/\s+/)){
      const next=line?line+' '+word:word;
      if(ctx.measureText(next).width<=width){line=next;continue}
      if(line) lines.push(line);
      line='';
      for(const character of word){
        if(line&&ctx.measureText(line+character).width>width){lines.push(line);line=''}
        line+=character;
      }
    }
    lines.push(line);
  }
  return lines;
}

export async function pdf(filename,letterhead,title,metadata,headers,rows,notes){
  const canvas=document.createElement('canvas');
  canvas.width=1190;
  canvas.height=1684;
  const ctx=canvas.getContext('2d');
  const margin=86, right=canvas.width-margin, bottom=canvas.height-margin;
  const images=[];
  let y;
  function startPage(){
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle='#142b23';
    ctx.textBaseline='top';
    y=margin;
    canvasLine(letterhead[0],37,true);
    letterhead.slice(1).forEach(line=>canvasLine(line,24));
    y+=18;
    canvasLine(title,38,true);
    y+=22;
  }
  function canvasLine(text,size,bold=false){
    ctx.font=(bold?'bold ':'')+size+'px system-ui, sans-serif';
    ctx.fillText(text,margin,y);
    y+=size+9;
  }
  function finishPage(){
    ctx.font='20px system-ui, sans-serif';
    ctx.fillText('Page '+(images.length+1),margin,canvas.height-60);
    const data=atob(canvas.toDataURL('image/jpeg',0.94).split(',')[1]);
    images.push(Uint8Array.from(data,c=>c.charCodeAt(0)));
  }
  function paragraph(text,size,bold=false){
    ctx.font=(bold?'bold ':'')+size+'px system-ui, sans-serif';
    for(const line of wrapText(ctx,text,right-margin)){
      if(y+size+9>bottom){finishPage();startPage()}
      canvasLine(line,size,bold);
    }
  }
  const widths=[128,240,134,106,98,154,158];
  function tableRow(values,bold=false){
    ctx.font=(bold?'bold ':'')+'21px system-ui, sans-serif';
    const cells=values.map((v,i)=>wrapText(ctx,v,widths[i]-16));
    const height=Math.max(...cells.map(c=>c.length))*28+16;
    if(y+height>bottom){finishPage();startPage();if(!bold)tableRow(headers,true)}
    ctx.font=(bold?'bold ':'')+'21px system-ui, sans-serif';
    let x=margin;
    if(bold){ctx.fillStyle='#e1efe8';ctx.fillRect(x,y,right-margin,height)}
    ctx.fillStyle='#142b23';
    cells.forEach((cell,i)=>{
      cell.forEach((line,j)=>ctx.fillText(line,x+8,y+8+j*28));
      x+=widths[i];
    });
    y+=height;
    ctx.fillStyle='#bfd4c8';
    ctx.fillRect(margin,y,right-margin,1);
    ctx.fillStyle='#142b23';
  }
  startPage();
  for(const [label,value] of metadata) paragraph(label+': '+value,25);
  if(rows.length){
    y+=20;
    if(y+160>bottom){finishPage();startPage()}
    tableRow(headers,true);
    rows.forEach(row=>tableRow(row));
  }
  if(notes){y+=22;paragraph('Notes',26,true);paragraph(notes,24)}
  finishPage();
  const parts=[], offsets=[0];
  let length=0;
  function append(value){
    const data=typeof value==='string'?bytes.encode(value):value;
    parts.push(data);length+=data.length;
  }
  function object(id,...content){
    offsets[id]=length;
    append(id+' 0 obj\n');
    content.forEach(append);
    append('\nendobj\n');
  }
  append('%PDF-1.4\n');
  object(1,'<< /Type /Catalog /Pages 2 0 R >>');
  const kids=images.map((_,i)=>(3+i*3)+' 0 R');
  object(2,'<< /Type /Pages /Count '+images.length+' /Kids ['+kids.join(' ')+'] >>');
  images.forEach((data,i)=>{
    const id=3+i*3;
    object(id,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Img '+(id+1)+' 0 R >> >> /Contents '+(id+2)+' 0 R >>');
    object(id+1,'<< /Type /XObject /Subtype /Image /Width 1190 /Height 1684 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+data.length+' >>\nstream\n',data,'\nendstream');
    const commands='q\n595 0 0 842 0 0 cm\n/Img Do\nQ\n';
    object(id+2,'<< /Length '+commands.length+' >>\nstream\n'+commands+'endstream');
  });
  const xref=length;
  append('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
  offsets.slice(1).forEach(offset=>append(String(offset).padStart(10,'0')+' 00000 n \n'));
  append('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
  const url=URL.createObjectURL(new Blob(parts,{type:'application/pdf'}));
  const link=document.createElement('a');
  link.href=url;
  link.download=filename;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),15000);
}
