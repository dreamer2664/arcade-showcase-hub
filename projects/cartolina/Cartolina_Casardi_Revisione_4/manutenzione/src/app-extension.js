/* New features extend the retained creator; no private state is persisted. */
 const Transfer=CasardiTransfer.mount({share:$('#share'),picker:$('#save-picker'),getFile:()=>state.file,notify:notice});
 const kiosk=new URLSearchParams(location.search).get('kiosk')==='1';let lastActivity=performance.now(),legalReady=false,kioskWarned=false,gallery=[];
 function blocked(n){
  if(n>0&&!state.styleChosen)return 'Scegli uno stile per continuare.';
  if(n>1&&!state.sceneChosen)return 'Scegli una delle 12 ambientazioni per continuare.';
  if(n>2&&R.cleanName(state.name)&&!$('#name-consent').checked)return 'Conferma di aver letto la nota sul nome, oppure continua senza nome.';
  return '';
 }
 function updateNav(){
  const n=state.step;for(const b of $$('.steps button')){const i=Number(b.dataset.step);b.disabled=state.busy||i>state.highest+1;b.setAttribute('aria-disabled',String(state.busy||i>state.highest+1||!!blocked(i)));}$('#prev').disabled=n===0||state.busy;$('#next').hidden=false;
  let why=n<5?blocked(n+1):blocked(5);if(state.busy)why='Generazione in corso: attendi, oppure usa Ricomincia per annullare.';else if(n===5&&!state.file&&$('#export').disabled)why='Preparo l’anteprima: attendi prima di generare il PNG.';
  $('#next').setAttribute('aria-disabled',String(!!why));$('#next').title=why||'';$('#next').textContent=n===5?(state.file?'Vai al risultato':'Genera PNG'):'Avanti →';
  const notes=['Stile scelto. Premi Avanti quando vuoi.','Luogo scelto. Puoi cambiarlo prima di continuare.','Nome facoltativo: puoi continuare senza.','Tutte le nove categorie restano modificabili.','Nessuno è una scelta valida.','PNG locale. Per il QR serve Internet sul telefono.'];
  $('#navigation-note').textContent=why||notes[n];$('#compact-step').textContent=(n+1)+'/6 · '+titles[n];$('#step-progress').value=n+1;
 }
 function advance(){
  if($('#next').getAttribute('aria-disabled')==='true'){notice($('#next').title||'Completa il passaggio corrente.');return;}
  if(state.step===5){if(state.file){$('#result').scrollIntoView({block:'start',behavior:'instant'});$('#result-title').focus({preventScroll:true});}else $('#export').click();return;}show(state.step+1);
 }
 function nameStatus(){
  const value=R.cleanName(state.name);$('#name-count').textContent=Array.from(value).length+'/24 caratteri';$('#name-consent-wrap').hidden=!value;
  const risky=/@|https?:|www\.|(?:\+?\d[\d\s().-]{5,}\d)/i.test(value);$('#name-warning').hidden=!risky;$('#name-warning').textContent=risky?'Sembra un contatto o un indirizzo. Per la tua privacy usa uno pseudonimo, senza email, telefono o profili social.':'';updateNav();
 }
 $('#name-consent').addEventListener('change',updateNav);
 $('#skip-name').addEventListener('click',()=>{state.name='';$('#nickname').value='';$('#name-consent').checked=false;nameStatus();changed();show(3);});
 $('#pseudonym').addEventListener('click',()=>{const names=['Viaggiatrice Pixel','Esploratore Blu','Stella di Carta','Gufo Curioso','Nota Ribelle','Menta e Pixel'];state.name=names[Math.floor(Math.random()*names.length)];$('#nickname').value=state.name;$('#name-consent').checked=false;nameStatus();changed();$('#nickname').focus();});
 $('#pair-mode').addEventListener('change',()=>{state.pair=$('#pair-mode').checked;if(!state.pair)state.person=0;$('#person-switch').hidden=!state.pair;$('#pair-note').hidden=!state.pair;switchPerson(state.person);changed();});
 function switchPerson(index){state.person=index;$('#person-one').setAttribute('aria-pressed',String(index===0));$('#person-two').setAttribute('aria-pressed',String(index===1));$('.creator-title').textContent=state.pair?'Personalizza la persona '+(index+1)+'.':'Il tuo personaggio.';creator();live();}
 $('#person-one').addEventListener('click',()=>switchPerson(0));$('#person-two').addEventListener('click',()=>switchPerson(1));
 $('#same-character').addEventListener('click',()=>{show(1);notice('Scegli un nuovo luogo: persone, companion, nome e decorazioni sono conservati. La posizione consigliata si adatta al luogo se non l’hai spostata.');});
 $('#qr-duration').addEventListener('change',()=>{state.duration=Number($('#qr-duration').value);if(state.lastJob){state.lastJob.expires=state.duration?state.lastJob.created+state.duration:0;CasardiStaticQR.publish(state.lastJob);}});
 $('#surprise').addEventListener('click',()=>{
  if(state.busy)return;const pick=xs=>xs[Math.floor(Math.random()*xs.length)],preset=pick(O.presets);state.mode=pick(['photo','nes']);state.scene=pick(O.scenes).id;state.styleChosen=state.sceneChosen=true;state.people[0]=R.normalize({...O.defaults.character,...preset.character});if(state.pair)state.people[1]=R.normalize({...O.defaults.character,...pick(O.presets).character});state.person=0;state.composition=CasardiEditor.defaults();editor.reset();
  const a=Math.random()<.5?pick(O.animals):null;state.companion=a?{animal:a.id,variant:a.variants[0].id,pose:a.poses[0]}:null;changed();mode();scenes();animals();companionOptions();live();state.highest=5;if(blocked(5)){show(2);notice('Nuovo abbinamento pronto. Conferma la nota sul nome o continua senza nome.');}else show(5);
 });
 function clearGallery(){for(const item of gallery)release(item.url);gallery=[];$('#gallery-grid').replaceChildren();$('#session-gallery').hidden=true;}
 $('#gallery-opt-in').addEventListener('change',()=>{if(!$('#gallery-opt-in').checked)clearGallery();});
 async function addToGallery(data){
  const epoch=state.epoch;let c=null;try{c=await R.compose({...data,name:''},450);const blob=await new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(new Error('Miniatura non disponibile.')),'image/png'));if(epoch!==state.epoch||!$('#gallery-opt-in').checked)return;
   const row={url:URL.createObjectURL(blob),label:O.scenes.find(s=>s.id===data.scene).label+' · '+(data.mode==='nes'?'Pixel art':'Fotografica')};gallery.push(row);while(gallery.length>4)release(gallery.shift().url);const grid=$('#gallery-grid');grid.replaceChildren(...gallery.map(item=>el('figure',{},el('img',{src:item.url,alt:'Cartolina della sessione, senza nome',loading:'lazy'}),el('figcaption',{},item.label))));$('#session-gallery').hidden=false;
  }catch(e){if(epoch===state.epoch)notice('Il PNG è pronto, ma non ho aggiunto la miniatura alla galleria.');}finally{R.dispose(c);R.clear();}
 }
 function preparePrint(data){
  $('#print-card').src=fileURL;const scene=O.scenes.find(s=>s.id===data.scene),credit=R.credit(data);$('#print-credit').textContent=scene.label+' · '+scene.place+' · Open Day 2026/27\nFoto di riferimento: '+credit.author+' · '+PORTABLE.metadata[data.scene].lic+' · '+credit.source+'\nComposizione CC BY-SA 4.0 · Parti Universal LPC OGA-BY 3.0 / CC BY-SA 3.0: attribuzioni complete nei metadati e nel file crediti.\nIdeazione e creazione del progetto: CARLO RELLA (distinto dagli autori dei materiali).';
 }
 $('#print').addEventListener('click',async()=>{if(!state.file)return;try{await $('#print-card').decode();await new Promise(r=>requestAnimationFrame(r));window.print();}catch(e){notice('Stampa non disponibile in questa anteprima. Scarica il PNG e stampalo dal tuo visualizzatore in A5 orizzontale.',true);}});
 $('#cancel-reset').addEventListener('click',()=>$('#reset-dialog').close());$('#confirm-reset').addEventListener('click',reset);
 function welcomeScenes(){for(const sid of ['pantheon','epidauro','casteldelmonte','castellobarletta']){const s=O.scenes.find(x=>x.id===sid);$('#welcome-scenes').append(el('figure',{},el('img',{src:PORTABLE.thumbs[sid].nes,alt:'',width:200,height:133}),el('figcaption',{},s.label)));}}
 for(const n of $$('[data-app-version]'))n.textContent='STUDIO / '+APP_VERSION;
 const observer=new ResizeObserver(()=>{const nav=$('.navigation');if(!$('#studio').hidden)document.documentElement.style.setProperty('--nav-height',Math.ceil(nav.getBoundingClientRect().height)+'px');});observer.observe($('.navigation'));
 function activity(){lastActivity=performance.now();kioskWarned=false;}
 if(kiosk){$('#kiosk-timer').hidden=false;for(const type of ['pointerdown','pointermove','keydown','wheel','touchstart'])addEventListener(type,activity,{passive:true,capture:true});setInterval(()=>{if($('#studio').hidden){$('#kiosk-timer').textContent='Chiosco · pronto per una nuova cartolina';return;}const remain=Math.max(0,Math.ceil(90-(performance.now()-lastActivity)/1000));$('#kiosk-timer').textContent='Chiosco · reset per inattività tra '+remain+' s';if(remain<=15&&!kioskWarned){kioskWarned=true;notice('La postazione si azzera tra '+remain+' secondi di inattività. Tocca un controllo per continuare.');}if(remain===0){reset();notice('Sessione cancellata dopo 90 secondi di inattività. Puoi iniziare una nuova cartolina.');}},500);}
 addEventListener('pagehide',()=>{clearGallery();release(fileURL);release(creditsURL);});

 function renderError(e,fallback){if(['QuotaExceededError','UnknownError'].includes(e.name))return 'Memoria o spazio insufficienti. Chiudi altre schede e riprova: nessuna copia incompleta viene salvata.';if(e.name==='EncodingError')return 'Immagine non decodificabile dal browser. Riprova l’anteprima o apri il file completo in un browser aggiornato.';if(e.name==='SecurityError')return 'Il browser non consente questa operazione sul canvas. Apri il file completo fuori dall’anteprima dell’allegato e riprova.';return e.message||fallback;}
 $('#edit-result').addEventListener('click',()=>{discardFile();preview();$('.pane[data-pane="5"]>h2').focus();});
 $('#same-character-result').addEventListener('click',()=>$('#same-character').click());
 $('#result-duration').addEventListener('change',()=>{$('#qr-duration').value=$('#result-duration').value;$('#qr-duration').dispatchEvent(new Event('change'));});
