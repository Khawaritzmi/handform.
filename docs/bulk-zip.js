// ZIP store format. PNG images are already compressed; no network dependency.
const table=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let k=0;k<8;k++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
export function crc32(bytes){let value=0xffffffff;for(const byte of bytes)value=table[(value^byte)&255]^(value>>>8);return(value^0xffffffff)>>>0;}
const encoder=new TextEncoder();
export class StoredZIP{
  constructor(date=new Date()){this.parts=[];this.entries=[];this.size=0;this.date=date;this.names=new Set();}
  async add(filename,data){
    if(this.names.has(filename)||filename.startsWith('/')||filename.split('/').includes('..'))throw new Error('Invalid or duplicate archive filename.');
    const name=encoder.encode(filename),blob=data instanceof Blob?data:new Blob([data]),bytes=new Uint8Array(await blob.arrayBuffer());
    if(name.length>65535||this.size+blob.size+name.length+30>0xffffffff||this.entries.length>=65534)throw new Error('This ZIP is too large. Export a smaller set.');
    const checksum=crc32(bytes),d=this.date,year=Math.max(1980,Math.min(2107,d.getFullYear()));
    const time=(d.getHours()<<11)|(d.getMinutes()<<5)|Math.floor(d.getSeconds()/2),date=((year-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate();
    const header=new Uint8Array(30),v=new DataView(header.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(10,time,true);v.setUint16(12,date,true);v.setUint32(14,checksum,true);v.setUint32(18,blob.size,true);v.setUint32(22,blob.size,true);v.setUint16(26,name.length,true);
    this.entries.push({name,size:blob.size,checksum,time,date,offset:this.size});this.names.add(filename);this.parts.push(header,name,blob);this.size+=30+name.length+blob.size;
  }
  finish(){
    const directory=[];let centralSize=0;
    for(const entry of this.entries){const header=new Uint8Array(46),v=new DataView(header.buffer);v.setUint32(0,0x02014b50,true);v.setUint16(4,20,true);v.setUint16(6,20,true);v.setUint16(8,0x800,true);v.setUint16(12,entry.time,true);v.setUint16(14,entry.date,true);v.setUint32(16,entry.checksum,true);v.setUint32(20,entry.size,true);v.setUint32(24,entry.size,true);v.setUint16(28,entry.name.length,true);v.setUint32(42,entry.offset,true);directory.push(header,entry.name);centralSize+=46+entry.name.length;}
    if(this.size+centralSize+22>0xffffffff)throw new Error('This ZIP is too large. Export a smaller set.');
    const end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,this.entries.length,true);v.setUint16(10,this.entries.length,true);v.setUint32(12,centralSize,true);v.setUint32(16,this.size,true);
    return new Blob([...this.parts,...directory,end],{type:'application/zip'});
  }
}
