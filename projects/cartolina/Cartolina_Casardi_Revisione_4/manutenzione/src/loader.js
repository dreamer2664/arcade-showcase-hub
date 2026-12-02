/* Embedded groups are decoded asynchronously. Full art is read only on demand.
 * This module never contacts another origin. Online mode uses same-origin files.
 */
globalThis.PORTABLE={images:{},stickerImages:{},thumbs:{},examples:{},licenses:{},lpcCredits:''};
globalThis.CasardiAssets=(()=>{
 'use strict';
 const pending=new Map(),loaded=new Set(),timings=[];
 const tick=()=>new Promise(r=>setTimeout(r,0));
 const progress=(n,text)=>{const p=document.getElementById('boot-progress'),s=document.getElementById('boot-status');if(p)p.value=n;if(s)s.textContent=text;};
 async function group(id){
  if(loaded.has(id))return;if(pending.has(id))return pending.get(id);
  const task=(async()=>{
   await tick();let text;
   if(CASARDI_ASSET_CONFIG.online){const r=await fetch('assets/groups/'+id+'.json',{credentials:'omit'});if(!r.ok)throw new Error('Risorsa '+id+' non disponibile. Controlla Internet e ricarica.');text=await r.text();}
   else{const node=document.getElementById('assets-'+id);if(!node)throw new Error('Blocco '+id+' mancante: apri il file HTML completo.');const raw=Uint8Array.from(atob(node.textContent.trim()),c=>c.charCodeAt(0));if(!globalThis.DecompressionStream)throw new Error('Per questa edizione compatta occorre un browser aggiornato con DecompressionStream (Chrome/Edge aggiornato, Firefox 113+, Safari 16.4+). L’edizione precedente resta utilizzabile.');const stream=new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate'));text=await new Response(stream).text();node.remove();}
   await tick();const t=performance.now(),value=JSON.parse(text);const end=performance.now();performance.measure('casardi-parse-'+id,{start:t,end});timings.push({group:id,bytes:text.length,parse_ms:end-t});Object.assign(PORTABLE,value);loaded.add(id);pending.delete(id);
  })();pending.set(id,task);try{await task;}catch(e){pending.delete(id);throw e;}
 }
 async function image(key){
  const path=CASARDI_ASSET_CONFIG.assets[key];if(!path)throw new Error('Risorsa grafica non presente nel catalogo.');
  if(CASARDI_ASSET_CONFIG.online)return 'assets/'+path;
  const node=document.getElementById('asset-'+key);if(!node){if(CASARDI_ASSET_CONFIG.cache[key])return CASARDI_ASSET_CONFIG.cache[key];throw new Error('Immagine incorporata mancante. Ripristina il file HTML completo.');}
  await tick();const t=performance.now(),uri=JSON.parse(node.textContent);const end=performance.now();performance.measure('casardi-parse-'+key,{start:t,end});timings.push({group:key,bytes:node.textContent.length,parse_ms:end-t});CASARDI_ASSET_CONFIG.cache[key]=uri;node.remove();return uri;
 }
 async function scene(scene,mode){const uri=await image('scene-'+scene+'-'+mode);PORTABLE.images[scene]??={};PORTABLE.images[scene][mode]=uri;return uri;}
 async function stickers(){
  for(const id of Object.keys(PORTABLE.stickerManifest.stickers)){PORTABLE.stickerImages[id]??={};for(const mode of ['photo','nes'])PORTABLE.stickerImages[id][mode]=await image('sticker-'+id+'-'+mode);}
 }
 async function boot(){
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const steps=[['core','Catalogo e dodici luoghi'],['thumbs','Miniature leggere'],['examples','Esempi dei due stili'],['avatar','Livelli originali dei personaggi']];let n=0;
  for(const [id,label]of steps){progress(n,label+'…');await group(id);progress(++n,label+' pronti · '+n+'/6');}
  progress(4,'Font incorporati…');const fonts=await Promise.all(['Cinzel','Garamond','Pixel'].map(f=>document.fonts.load('40px "'+f+'"')));if(fonts.some(x=>!x.length))throw new Error('Un font non è stato caricato: non genero una copia con caratteri sostitutivi. Ricarica il file completo.');progress(5,'Preparo i controlli…');
 }
 return{group,image,scene,stickers,boot,progress,timings};
})();
