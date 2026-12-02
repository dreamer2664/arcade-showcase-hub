/* Actual PNG file APIs. No upload, storage, directory permission or network. */
globalThis.CasardiTransfer=(()=>{
 'use strict';
 function mount({share,picker,getFile,notify}){
  share?.addEventListener('click',async()=>{const file=getFile();if(!file)return;try{await navigator.share({files:[file],title:'Cartolina Casardi · Open Day 2026/27'});notify('Il file è stato consegnato al canale scelto. L’app non può verificarne l’arrivo al destinatario.');}catch(e){if(e.name==='AbortError')notify('Condivisione annullata. Il PNG resta disponibile.');else notify('Condivisione non disponibile o rifiutata. Usa Scarica PNG, Salva con nome o Apri immagine.',true);}});
  picker?.addEventListener('click',async()=>{
   const file=getFile();if(!file)return;let writer;
   try{const handle=await showSaveFilePicker({suggestedName:file.name,types:[{description:'Cartolina PNG',accept:{'image/png':['.png']}}]});writer=await handle.createWritable();await writer.write(file);await writer.close();writer=null;notify('PNG salvato nel percorso scelto.');}
   catch(e){try{await writer?.abort();}catch(_){}if(e.name==='AbortError')notify('Salvataggio annullato. Il PNG resta disponibile.');else if(e.name==='QuotaExceededError')notify('Spazio insufficiente nel percorso scelto. Scegli un’altra unità oppure usa Scarica PNG.',true);else notify('Il sistema non ha consentito il salvataggio diretto. Usa Scarica PNG oppure Apri immagine.',true);}
  });
  return{update(file){let supported=false;try{supported=!!navigator.share&&!!navigator.canShare?.({files:[file]});}catch(_){}if(share)share.hidden=!supported;if(picker)picker.hidden=typeof globalThis.showSaveFilePicker!=='function';}};
 }
 async function copy(text,field){
  try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);return true;}}catch(_){}
  const old=field?.value,n=field||document.createElement('textarea');if(!field){n.style.cssText='position:fixed;left:0;top:0;width:1px;height:1px;opacity:.01';document.body.append(n);}n.value=text;n.focus();n.select();n.setSelectionRange(0,text.length);let ok=false;try{ok=document.execCommand('copy');}catch(_){}if(!field)n.remove();else if(old!==text)n.value=old;return ok;
 }
 return{mount,copy};
})();
