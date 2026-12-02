/* Static QR format v2. Isolated from the frozen v1 renderer/assets.
   Original code, MIT. Lossless bit fields + UTF-8 + CRC32, no compression. */
globalThis.CasardiWire=(()=>{
 'use strict';
 const S=CASARDI_WIRE_SCHEMA,R=CasardiRender,C=CasardiComposition;
 const fail=()=>{throw new Error('Codice cartolina non valido o di un’altra versione.');};
 const width=n=>Math.ceil(Math.log2(n));
 function integer(n,lo,hi){if(!Number.isInteger(n)||n<lo||n>hi)fail();return n;}
 const idx=(xs,v)=>{const n=xs.indexOf(v);if(n<0)fail();return n;};
 function keys(o,allowed){if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).some(k=>!allowed.includes(k)))fail();}
 function canonical(job){
  keys(job,['mode','scene','name','character','secondCharacter','companion','composition','created','expires']);
  integer(job.created,0,4294967295);integer(job.expires,0,4294967295);if(job.expires&&(job.expires<job.created||job.expires-job.created>366*86400))fail();
  idx(['photo','nes'],job.mode);idx(S.scenes,job.scene);
  if(typeof job.name!=='string'||R.cleanName(job.name)!==job.name)fail();
  keys(job.character,S.fields.map(f=>f.key));
  for(const f of S.fields)idx(f.values,job.character[f.key]);
  const character=R.normalize(job.character);
  for(const f of S.fields)if(character[f.key]!==job.character[f.key])fail();
  let secondCharacter=null;if(job.secondCharacter!==null){keys(job.secondCharacter,S.fields.map(f=>f.key));secondCharacter=R.normalize(job.secondCharacter);for(const f of S.fields)if(secondCharacter[f.key]!==job.secondCharacter[f.key])fail();}
  let companion=null;
  if(job.companion!==null){keys(job.companion,['animal','variant','pose']);const a=S.animals[idx(S.animals.map(a=>a.id),job.companion.animal)];idx(a.variants,job.companion.variant);idx(a.poses,job.companion.pose);companion={...job.companion};}
  keys(job.composition,['actor','plaque','stickers']);
  if(job.composition.actor!==null)keys(job.composition.actor,['x','y','scale']);
  keys(job.composition.plaque,['theme','ornament','position','track']);
  if(!Array.isArray(job.composition.stickers))fail();
  for(const s of job.composition.stickers)keys(s,['id','x','y','size','rotation']);
  return{mode:job.mode,scene:job.scene,name:job.name,character,secondCharacter,companion,composition:C.normalize(job.composition),created:job.created,expires:job.expires};
 }
 function crc(raw){let c=0xffffffff;for(const v of raw){c^=v;for(let n=0;n<8;n++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^0xffffffff)>>>0;}
 function base64(a){let s='';for(const v of a)s+=String.fromCharCode(v);return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
 function encode(raw){
  const j=canonical(raw),bytes=[],put=(v,n)=>{integer(v,0,2**n-1);for(let k=n-1;k>=0;k--){const i=bits>>>3;if(!(bits&7))bytes[i]=0;bytes[i]|=((v>>>k)&1)<<(7-(bits&7));bits++;}};let bits=0;
  put(2,8);for(const v of S.revision)put(v,8);put(j.created,32);put(j.expires,32);
  put(idx(['photo','nes'],j.mode),1);put(idx(S.scenes,j.scene),4);
  for(const f of S.fields)put(idx(f.values,j.character[f.key]),width(f.values.length));
  put(j.secondCharacter?1:0,1);if(j.secondCharacter)for(const f of S.fields)put(idx(f.values,j.secondCharacter[f.key]),width(f.values.length));
  put(j.companion?1:0,1);
  if(j.companion){const a=S.animals[idx(S.animals.map(a=>a.id),j.companion.animal)];put(idx(S.animals.map(a=>a.id),a.id),3);put(idx(a.variants,j.companion.variant),2);put(idx(a.poses,j.companion.pose),1);}
  const c=j.composition;put(c.actor?1:0,1);if(c.actor){put(c.actor.x,10);put(c.actor.y,9);put(c.actor.scale-65,7);}
  for(const [k,values]of Object.entries(S.plaque))put(idx(values,c.plaque[k]),width(values.length));
  put(c.stickers.length,3);
  for(const s of c.stickers){put(idx(S.stickers,s.id),3);put(s.x,10);put(s.y,9);put(s.size-36,7);put(s.rotation+30,6);}
  const name=new TextEncoder().encode(j.name);integer(name.length,0,96);put(name.length,7);for(const v of name)put(v,8);
  const sum=crc(bytes);for(let k=3;k>=0;k--)bytes.push((sum>>>(k*8))&255);
  if(bytes.length>190)fail();return base64(bytes);
 }
 function decode(token){
  if(typeof token!=='string'||token.length<43||token.length>254||!/^[A-Za-z0-9_-]+$/.test(token))fail();
  let a;try{a=Uint8Array.from(atob(token.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-token.length%4)%4)),v=>v.charCodeAt(0));}catch(_){fail();}
  if(a.length<32||a.length>190||base64(a)!==token)fail();
  const raw=a.subarray(0,a.length-4),view=new DataView(a.buffer,a.byteOffset,a.length);if(crc(raw)!==view.getUint32(a.length-4))fail();
  let bit=0;const get=n=>{if(bit+n>raw.length*8)fail();let v=0;for(let i=0;i<n;i++,bit++)v=v*2+((raw[bit>>>3]>>>(7-(bit&7)))&1);return v;};
  const pick=xs=>{const v=get(width(xs.length));if(v>=xs.length)fail();return xs[v];};
  if(get(8)!==2)fail();for(const v of S.revision)if(get(8)!==v)fail();const created=get(32),expires=get(32);
  const mode=pick(['photo','nes']),scene=pick(S.scenes),character={};for(const f of S.fields)character[f.key]=pick(f.values);
  let secondCharacter=null;if(get(1)){secondCharacter={};for(const f of S.fields)secondCharacter[f.key]=pick(f.values);}
  let companion=null;if(get(1)){const a=S.animals[get(3)];if(!a)fail();const v=get(2),p=get(1);if(!a.variants[v]||!a.poses[p])fail();companion={animal:a.id,variant:a.variants[v],pose:a.poses[p]};}
  const c={actor:get(1)?{x:get(10),y:get(9),scale:get(7)+65}:null,plaque:{},stickers:[]};for(const [k,values]of Object.entries(S.plaque))c.plaque[k]=pick(values);
  const count=get(3);if(count>6)fail();for(let i=0;i<count;i++)c.stickers.push({id:S.stickers[get(3)],x:get(10),y:get(9),size:get(7)+36,rotation:get(6)-30});
  const n=get(7);if(n>96)fail();const nameBytes=Uint8Array.from({length:n},()=>get(8));let name;try{name=new TextDecoder('utf-8',{fatal:true}).decode(nameBytes);}catch(_){fail();}
  if(raw.length*8-bit>7)fail();while(bit<raw.length*8)if(get(1)!==0)fail();
  return canonical({mode,scene,name,character,secondCharacter,companion,composition:c,created,expires});
 }
 return{canonical,encode,decode,crc,base64};
})();
