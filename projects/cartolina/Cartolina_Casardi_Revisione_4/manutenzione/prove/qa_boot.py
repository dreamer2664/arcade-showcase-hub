import asyncio,json,time,io
from PIL import Image
import numpy as np,zxingcpp
from pathlib import Path
from playwright.async_api import async_playwright,expect
ROOT=Path(__file__).resolve().parent;OUT=Path('/home/user/.cache/casardi-revisione-4/edizione');SCREEN=Path('/home/user/.cache/casardi-revisione-4/screens');SCREEN.mkdir(exist_ok=True)
async def main():
 rows=[]
 async with async_playwright() as p:
  for name in ['chromium','firefox','webkit']:
   browser=await getattr(p,name).launch(headless=True)
   for width,height in [(1440,900),(390,844)]:
    page=await browser.new_page(viewport={'width':width,'height':height});errs=[];page.on('pageerror',lambda e:errs.append(str(e)));start=time.monotonic();await page.goto((OUT/'Cartolina_Casardi_Revisione_4.html').as_uri());
    try:
     await expect(page.locator("#start")).to_be_enabled(timeout=20000);boot=round((time.monotonic()-start)*1000);await page.screenshot(path=str(SCREEN/f'{name}-{width}-welcome.png'),full_page=True);await page.click('#start');await page.click('[data-mode=nes]');await page.click('#next');await page.click('[data-scene=pantheon]');await page.click('#next');await page.click('#skip-name');await page.click('#pair-mode');await page.click('#person-two');await page.click('[data-tab=hair]');await page.click('#next');await page.click('#next');await expect(page.locator("#export")).to_be_enabled(timeout=30000);await page.screenshot(path=str(SCREEN/f'{name}-{width}-preview.png'),full_page=True);await page.click('#export');await expect(page.locator("#result")).to_be_visible(timeout=60000);await page.screenshot(path=str(SCREEN/f'{name}-{width}-result.png'),full_page=True);await expect(page.locator('#next')).to_have_attribute('aria-disabled','false');await page.evaluate('()=>scrollTo({top:document.documentElement.scrollHeight,behavior:"instant"})');clearance=await page.evaluate('()=>({buttonBottom:document.querySelector("#new").getBoundingClientRect().bottom,navTop:document.querySelector(".navigation").getBoundingClientRect().top})');assert clearance['buttonBottom']<clearance['navTop'],str(clearance);await page.click('#static-enlarge');buf=await page.locator('#static-zoom-image').screenshot();codes=zxingcpp.read_barcodes(np.array(Image.open(io.BytesIO(buf)).convert('RGB')));assert len(codes)==1 and codes[0].text==await page.locator('#static-primary-link').get_attribute('href'),'Zoom QR independent decode failed';await page.keyboard.press('Escape')
     print(name,width,'PASS boot',boot,'errors',errs,flush=True);rows.append({'engine':name,'viewport':[width,height],'boot_ms':boot,'errors':errs,'status':'PASS','zoom_independently_decoded':True,'navigation_clearance':clearance,'QR':await page.locator('#static-primary-link').get_attribute('href'),'overflow':await page.evaluate('() => document.documentElement.scrollWidth>innerWidth'),'parse':await page.evaluate('() => CasardiAssets.timings')})
    except Exception as e:print(name,width,'FAIL',str(e),errs,flush=True);rows.append({'engine':name,'viewport':[width,height],'status':'FAIL','error':str(e),'page_errors':errs,'boot_error':await page.locator('#boot-error').inner_text()});await page.screenshot(path=str(SCREEN/f'{name}-{width}-FAIL.png'),full_page=True)
    await page.close()
   await browser.close()
 (ROOT/'qa-boot.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2)+'\n')
asyncio.run(main())
