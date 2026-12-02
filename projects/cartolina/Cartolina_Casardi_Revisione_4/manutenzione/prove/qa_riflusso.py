"""Reflow/layout equivalent to 200% zoom, not native browser-chrome zoom.
Half CSS viewport + deviceScaleFactor 2 = same physical canvas dimensions.
Tests do not certify a physical monitor, OS magnifier or assistive technology.
"""
import asyncio,hashlib,io,json
from pathlib import Path
from playwright.async_api import async_playwright,expect
from PIL import Image
import numpy as np,zxingcpp
ROOT=Path(__file__).resolve().parent;OUT=Path('/home/user/.cache/casardi-revisione-4/edizione');EVID=OUT.parent/'riflusso';EVID.mkdir(exist_ok=True)
REPORT={'status':'RUNNING','method':'CSS viewport halved + device_scale_factor 2. Layout/raster equivalent to 200% desktop zoom; no native browser-chrome zoom or hardware certified.','states':[],'engines':[]}
async def check(page,label):
 r=await page.evaluate('''()=>{const small=[];const walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);while(walk.nextNode()){const t=walk.currentNode,p=t.parentElement;if(!t.textContent.trim()||!p||p.closest('script,style,svg,[hidden],[inert]'))continue;const s=getComputedStyle(p),b=p.getBoundingClientRect();if(s.display==='none'||s.visibility==='hidden'||!b.width||!b.height||p.closest('dialog:not([open])'))continue;if(Number.parseFloat(s.fontSize)<11.99)small.push({tag:p.tagName,id:p.id,text:t.textContent.trim().slice(0,70),px:s.fontSize});}return {viewport:[innerWidth,innerHeight],document_width:document.documentElement.scrollWidth,overflow:document.documentElement.scrollWidth>innerWidth,main_count:[...document.querySelectorAll('main')].filter(n=>!n.hidden&&getComputedStyle(n).display!=='none').length,small_text:small};}''')
 assert not r['overflow'],(label,r);assert r['main_count']==1,(label,r);assert not r['small_text'],(label,r['small_text']);REPORT['states'].append({'state':label,**r})
async def run():
 async with async_playwright() as pw:
  for engine in ['chromium','firefox','webkit']:
   b=await getattr(pw,engine).launch()
   for w,h in [(720,450),(320,480)]:
    page=await b.new_page(viewport={'width':w,'height':h},device_scale_factor=2,reduced_motion='reduce');await page.goto((OUT/'Cartolina_Casardi_Revisione_4.html').as_uri());await expect(page.locator('#start')).to_be_enabled();prefix=f'{engine}-{w}x{h}-2x';await check(page,prefix+'-welcome');await page.locator('.skip').focus();await page.keyboard.press('Enter');assert await page.locator('#welcome-title').evaluate('(n)=>n===document.activeElement');await page.click('#welcome-info');await check(page,prefix+'-info');await expect(page.locator('#close-info')).to_be_focused();await page.keyboard.press('Escape');await expect(page.locator('#welcome-info')).to_be_focused();await page.click('#start')
    for step in range(6):
     if step==0:await page.click('[data-mode=photo]')
     if step==1:await page.click('[data-scene=casteldelmonte]')
     if step==2:
      await page.fill('#nickname','Musa');await expect(page.locator('#next')).to_have_attribute('aria-disabled','true');await page.check('#name-consent');await expect(page.locator('#next')).to_have_attribute('aria-disabled','false')
     if step==3:await page.check('#pair-mode');await page.click('#person-two');await page.click('[data-tab=hair]')
     if step==5:await expect(page.locator('#export')).to_be_enabled(timeout=30000)
     await check(page,prefix+f'-step-{step+1}')
     if step<5:await page.click('#next')
    await page.click('#export');await expect(page.locator('#result')).to_be_visible(timeout=60000);await check(page,prefix+'-result')
    async with page.expect_download() as dl:await page.click('#save')
    dest=EVID/(prefix+'.png');await(await dl.value).save_as(dest);assert Image.open(dest).size==(3000,2000)
    await page.click('#static-enlarge');await check(page,prefix+'-qr-zoom');buf=await page.locator('#static-zoom-image').screenshot();codes=zxingcpp.read_barcodes(np.array(Image.open(io.BytesIO(buf)).convert('RGB')));assert len(codes)==1 and codes[0].text==await page.locator('#static-primary-link').get_attribute('href');await page.keyboard.press('Escape');await page.evaluate('()=>scrollTo({top:document.documentElement.scrollHeight,behavior:"instant"})');clearance=await page.evaluate('()=>document.querySelector("#new").getBoundingClientRect().bottom<document.querySelector(".navigation").getBoundingClientRect().top');assert clearance
    await page.click('#reset');await check(page,prefix+'-reset');await page.click('#cancel-reset');await page.screenshot(path=str(EVID/(prefix+'-result.webp')),full_page=True);REPORT['engines'].append({'engine':engine,'version':b.version,'CSS_viewport':[w,h],'raster_scale':2,'PNG_download':True,'QR_independently_decoded':True,'bottom_navigation_clearance':True});await page.close();print(prefix,'PASS',flush=True)
   await b.close()
 REPORT['status']='PASS';REPORT['HTML_sha256']=hashlib.sha256((OUT/'Cartolina_Casardi_Revisione_4.html').read_bytes()).hexdigest()
async def main():
 try:await run()
 except Exception as e:REPORT['status']='FAIL';REPORT['error']=str(e);raise
 finally:(ROOT/'qa-riflusso.json').write_text(json.dumps(REPORT,ensure_ascii=False,indent=2)+'\n')
asyncio.run(main())
