/* New revision only. All QR work is local; frozen v1 is never targeted. */
globalThis.CasardiStaticQR=(()=>{
 'use strict';const $=s=>document.querySelector(s);let revision=0,current=null;
 function base(value){const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||!u.pathname.endsWith('/v2/')||u.href.length>127||(!u.hostname.endsWith('.github.io')&&!u.hostname.endsWith('.netlify.app')))throw new Error('Indirizzo della nuova revisione non valido. Non uso il vecchio ricevitore v1.');return u.href;}
 function qr(url,label){
  if(url.length>400)throw new Error('Link troppo lungo per il limite prudente del QR. Copia il codice o il link: il PNG resta disponibile.');
  const q=qrcode(0,'M');q.addData(url,'Byte');q.make();const n=q.getModuleCount(),side=n+8,svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 '+side+' '+side);svg.setAttribute('role','img');svg.setAttribute('aria-label',label);svg.setAttribute('shape-rendering','crispEdges');svg.dataset.modules=String(n);svg.dataset.version=String((n-17)/4);svg.dataset.quietZone='4';svg.dataset.correction='M';
  const white=document.createElementNS(svg.namespaceURI,'rect');white.setAttribute('width',side);white.setAttribute('height',side);white.setAttribute('fill','#fff');svg.append(white);let d='';for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(q.isDark(y,x))d+='M'+(x+4)+','+(y+4)+'h1v1h-1z';const p=document.createElementNS(svg.namespaceURI,'path');p.setAttribute('d',d);p.setAttribute('fill','#000');svg.append(p);return svg;
 }
 function clear(){++revision;current=null;$('#static-qr-box').hidden=true;for(const id of ['#static-primary-qr','#static-backup-qr','#static-zoom-image'])$(id).replaceChildren();for(const id of ['#static-primary-link','#static-backup-link','#email-link'])$(id).removeAttribute('href');$('#recipe-code').value='';$('#static-qr-status').textContent='';$('#static-qr-size').textContent='';$('#static-qr-error').textContent='';$('#static-backup-card').hidden=true;$('#static-qr-zoom').close();}
 async function publish(job){
  clear();const ticket=revision;$('#static-qr-box').hidden=false;$('#static-qr-status').textContent='Creo la ricetta e il QR sul dispositivo…';
  try{await new Promise(r=>setTimeout(r,0));if(ticket!==revision)return;const token=CasardiWire.encode(job),primary=base(CASARDI_STATIC_CONFIG.primary)+'#'+token,backup=CASARDI_STATIC_CONFIG.backup?base(CASARDI_STATIC_CONFIG.backup)+'#'+token:null;current={token,primary};
   $('#recipe-code').value=token;$('#static-primary-link').href=primary;$('#email-link').href='mailto:?subject='+encodeURIComponent('La tua Cartolina Casardi')+'&body='+encodeURIComponent('Ecco la tua cartolina. Apri il collegamento con Internet e scegli Scarica PNG. Il link contiene le scelte e l’eventuale nome; non contiene un allegato PNG.\n\n'+primary+'\n\nIdeazione e creazione del progetto: CARLO RELLA.');
   $('#static-expiry-note').textContent=job.expires?'L’app ricevente rifiuta l’apertura dopo il '+new Date(job.expires*1000).toLocaleString('it-IT')+'. È un limite del browser, aggirabile: non una revoca sicura.':'Senza scadenza: chi possiede il link può ricostruirla finché questa revisione rimane pubblicata.';
   const first=qr(primary,'QR principale: apri con Internet e ricostruisci la cartolina');$('#static-primary-qr').replaceChildren(first);$('#static-backup-card').hidden=!backup;if(backup){$('#static-backup-qr').replaceChildren(qr(backup,'QR di riserva: apri con Internet'));$('#static-backup-link').href=backup;}
   $('#static-publication-note').textContent=CASARDI_STATIC_CONFIG.verificationNote;
   $('#static-qr-status').textContent='Sul telefono serve Internet. Scansiona il QR, poi scegli Scarica PNG. Il PC può essere spento dopo aver ottenuto il link.';
   $('#static-qr-size').textContent='Correzione M · '+primary.length+' caratteri · versione '+first.dataset.version+' · quiet zone di 4 moduli. La lettura con fotocamere fisiche non è garantita dal solo collaudo software.';
  }catch(e){if(ticket!==revision)return;$('#static-qr-status').textContent='QR grafico non disponibile. Il PNG locale resta scaricabile.';$('#static-qr-error').textContent=e.message||'Non riesco a generare il codice.';}
 }
 function status(text){const n=$('#static-qr-status');n.textContent=text;}
 function init(){
  document.getElementById('local-service-config')?.remove();
  for(const [b,image]of [['#static-enlarge','#static-primary-qr svg'],['#static-backup-enlarge','#static-backup-qr svg']])$(b).addEventListener('click',()=>{const s=$(image);if(!s)return;$('#static-zoom-image').replaceChildren(s.cloneNode(true));$('#static-qr-zoom').showModal();$('#static-zoom-close').focus();});
  $('#static-zoom-close').addEventListener('click',()=>$('#static-qr-zoom').close());
  $('#copy-recipe').addEventListener('click',async()=>{if(!current)return;const ok=await CasardiTransfer.copy(current.token,$('#recipe-code'));status(ok?'Codice copiato. Non è un’immagine: sul telefono apri il ricevitore con Internet e incollalo.':'Copia automatica non consentita. Il codice è selezionato: usa Copia dal menu del dispositivo.');});
  $('#copy-link').addEventListener('click',async()=>{if(!current)return;const ok=await CasardiTransfer.copy(current.primary);status(ok?'Link copiato. Il destinatario deve aprirlo con Internet.':'Copia automatica non consentita. Usa il menu del collegamento Apri il ricevitore per copiarne l’indirizzo.');});
 }
 return{init,publish,clear,qr};
})();
globalThis.CasardiBridge={clear:()=>Promise.resolve(),available:()=>false,init(){},publish(){}};
