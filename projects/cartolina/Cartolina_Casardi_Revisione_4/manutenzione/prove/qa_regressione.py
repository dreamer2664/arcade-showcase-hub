"""Real browser UI exports/downloads, independent QR decode and receiver pixels.
No production requests or writes. Recipient uses a local same-origin HTTP fixture.
"""
import asyncio,hashlib,io,json,time
from pathlib import Path
from PIL import Image
import numpy as np,zxingcpp
from pypdf import PdfReader
from playwright.async_api import async_playwright,expect
ROOT=Path(__file__).resolve().parent;OUT=Path('/home/user/.cache/casardi-revisione-4/edizione');TMP=OUT.parent/'qa-files';TMP.mkdir(exist_ok=True);AXE=(OUT.parent/'axe.min.js').read_text();REPORT={'status':'RUNNING','cases':[],'categories':[],'receiver_accessibility':[],'limits':[]}
async def ready(page):await expect(page.locator('#start')).to_be_enabled(timeout=20000)
async def rendered(page):await expect(page.locator('#export')).to_be_enabled(timeout=40000)
async def file_ready(page):await expect(page.locator('#result')).to_be_visible(timeout=90000);await expect(page.locator('#next')).to_have_attribute('aria-disabled','false',timeout=10000)
async def download(page,path):
 async with page.expect_download(timeout=30000) as d:await page.click('#save')
 f=await d.value;await f.save_as(path);return f.suggested_filename
async def receiver_ready(page):await expect(page.locator('#result')).to_be_visible(timeout=90000)
def png(path):
 raw=path.read_bytes();im=Image.open(io.BytesIO(raw));assert im.size==(3000,2000);info=im.info;assert abs(info['dpi'][0]-300)<.1;assert info['ProjectCreator']=='CARLO RELLA';assert 'Universal LPC' in info['Description'] or 'LPC' in info['Description'];assert info['Author']!='CARLO RELLA';assert info['Location'] and info['Creation Time'];return {'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest(),'pixels_sha256':hashlib.sha256(im.convert('RGBA').tobytes()).hexdigest(),'size':list(im.size),'dpi':info['dpi'],'photo_author':info['Author'],'project_creator':info['ProjectCreator']}
async def decode_qr(page):
 b=await page.locator('#static-primary-qr').screenshot();im=Image.open(io.BytesIO(b)).convert('RGB');codes=zxingcpp.read_barcodes(np.array(im));assert len(codes)==1;url=await page.locator('#static-primary-link').get_attribute('href');assert codes[0].text==url;quiet=await page.locator('#static-primary-qr svg').get_attribute('data-quiet-zone');assert quiet=='4';assert await page.locator('#static-primary-qr svg').get_attribute('data-correction')=='M';return url
async def configure(page,mode,scene,first=False,pair=False):
 if first:await page.click('#start')
 else:await page.click('.steps [data-step="0"]')
 await page.click('[data-mode="'+mode+'"]');assert await page.locator('body').get_attribute('data-step')=='0';await page.click('#next');await page.click('[data-scene="'+scene+'"]');assert await page.locator('body').get_attribute('data-step')=='1';await page.click('#next');await page.click('#skip-name')
 if first or (mode=='nes' and scene=='casardi'):
  await page.set_checked('#pair-mode',pair)
  if pair:await page.click('#person-two')
  for tab in ['body','face','hair','expression','top','bottom','shoes','extras','pose']:
   await page.click('[data-tab="'+tab+'"]');assert await page.locator('#creator-panes button').count()>0;REPORT['categories'].append({'mode':mode,'category':tab,'buttons':await page.locator('#creator-panes button').count()})
   options=page.locator('#creator-panes button[data-field]:not([disabled]):not(.selected)')
   if await options.count():await options.first.click()
  if pair:await page.click('#person-one')
 await page.click('#next');await page.click('[data-animal=none]');await page.click('#next');await rendered(page)
async def run():
 async with async_playwright() as pw:
  for engine in ['chromium','firefox','webkit']:
   b=await getattr(pw,engine).launch();ctx=await b.new_context(viewport={'width':1440,'height':900},accept_downloads=True);page=await ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));await page.goto((OUT/'Cartolina_Casardi_Revisione_4.html').as_uri());await ready(page);scenes=await page.evaluate('()=>PORTABLE.catalogue.scenes.map(x=>x.id)');first=True
   for mode in ['photo','nes']:
    selected_scenes=scenes if engine=='chromium' else ['pantheon','casardi']
    for scene in selected_scenes:
     await configure(page,mode,scene,first=first,pair=True);first=False
     if scene=='pantheon':
      # Ordered and transformed stickers and custom plaque survive the wire.
      await page.click('[data-add-sticker=alloro]');await page.click('[data-add-sticker=logo_casardi]');await page.locator('.plaque-options').evaluate('(n)=>n.closest("details").open=true');await page.select_option('[data-plaque=theme]','pergamena');await page.select_option('[data-plaque=track]','musicale');await rendered(page)
     t=time.monotonic();await page.click('#export');await file_ready(page);url=await decode_qr(page);token=url.split('#')[1];sender=TMP/f'{engine}-{mode}-{scene}-sender.png';filename=await download(page,sender);assert filename==f'cartolina-casardi-{scene}-'+('pixel' if mode=='nes' else 'foto')+'.png';s=png(sender)
     rp=await ctx.new_page();rerrors=[];rp.on('pageerror',lambda e:rerrors.append(str(e)));await rp.goto('http://127.0.0.1:8014/v2/#'+token);await receiver_ready(rp);rec=TMP/f'{engine}-{mode}-{scene}-receiver.png';await download(rp,rec);r=png(rec);assert s['pixels_sha256']==r['pixels_sha256'],(engine,mode,scene,'different receiver pixels');assert not errors and not rerrors,(errors,rerrors)
     if scene=='pantheon':
      violations=await rp.evaluate('async()=>{'+AXE+';return (await axe.run(document)).violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}));}');assert not violations,violations;REPORT['receiver_accessibility'].append({'engine':engine,'mode':mode,'violations':violations})
     REPORT['cases'].append({'engine':engine,'mode':mode,'scene':scene,'sender':s,'receiver':r,'same_engine_pixels_exact':True,'actual_save_click_download':True,'QR_independently_decoded':True,'seconds':round(time.monotonic()-t,2),'errors':errors+rerrors});print(engine,mode,scene,'PASS',flush=True);await rp.close();sender.unlink();rec.unlink()
   # Canonical codec strictness + largest legitimate recipe and M QR.
   limit=await page.evaluate('''()=>{const character=CasardiRender.normalize(Object.fromEntries(CASARDI_WIRE_SCHEMA.fields.map(f=>[f.key,f.values.at(-1)]))),created=Math.floor(Date.now()/1000),ids=Object.keys(PORTABLE.stickerManifest.stickers);const job={mode:'nes',scene:'castellobarletta',name:'𐍈'.repeat(24),character,secondCharacter:{...character},companion:{animal:'drago',variant:PORTABLE.catalogue.animals.find(a=>a.id==='drago').variants[0].id,pose:PORTABLE.catalogue.animals.find(a=>a.id==='drago').poses[0]},composition:{actor:{x:550,y:360,scale:135},plaque:{theme:'pergamena',ornament:'logo_casardi',position:'bottom-right',track:'musicale'},stickers:ids.slice(0,6).map((id,i)=>({id,x:50+i*85,y:100+i*40,size:132,rotation:id==='logo_casardi'?0:(i%2?-30:30)}))},created,expires:created+31536000};const token=CasardiWire.encode(job),round=CasardiWire.decode(token);if(JSON.stringify(round)!==JSON.stringify(CasardiWire.canonical(job)))throw Error('Roundtrip mismatch');const bad=['','ASFXEA4AAAAAAAAQDICAbMAAAACeQcIT',token+'=',token.slice(0,-1),token.slice(0,20)+'!'+token.slice(21)];for(const code of bad){let ok=false;try{CasardiWire.decode(code);}catch(_){ok=true;}if(!ok)throw Error('Accepted invalid token');}return{job,token,invalid_rejected:bad.length};}''');await page.evaluate('(job)=>CasardiStaticQR.publish(job)',limit['job']);url=await decode_qr(page);REPORT['limits'].append({'engine':engine,'token_characters':len(limit['token']),'url_characters':len(url),'invalid_tokens_rejected':limit['invalid_rejected'],'QR_decoded':True})
   # A5 CSS PDF is a real PDF rendering, not a physical printer claim.
   if engine=='chromium':
    pdf=TMP/'stampa-a5.pdf';await page.pdf(path=str(pdf),prefer_css_page_size=True,print_background=True);reader=PdfReader(pdf);assert len(reader.pages)==1;box=reader.pages[0].mediabox;assert abs(float(box.width)-595.28)<2 and abs(float(box.height)-419.53)<2;REPORT['print']={'pages':len(reader.pages),'points':[float(box.width),float(box.height)],'A5_landscape':True,'physical_printer_tested':False}
   await ctx.close();await b.close()
 REPORT['status']='PASS'
async def main():
 try:await run()
 except Exception as e:REPORT['status']='FAIL';REPORT['error']=str(e);raise
 finally:(ROOT/'qa-regressione.json').write_text(json.dumps(REPORT,ensure_ascii=False,indent=2)+'\n')
asyncio.run(main())
