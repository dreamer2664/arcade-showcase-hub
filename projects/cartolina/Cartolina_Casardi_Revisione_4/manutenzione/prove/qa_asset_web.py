"""Network success is checked independently from successful Canvas export."""
import asyncio,json
from pathlib import Path
from playwright.async_api import async_playwright,expect
ROOT=Path(__file__).resolve().parent;REPORT={'status':'RUNNING','cases':[]}
async def decode(page,selector):
 rows=await page.locator(selector).evaluate_all("async imgs=>{await Promise.all(imgs.map(i=>i.decode()));return imgs.map(i=>({src:i.getAttribute('src'),width:i.naturalWidth,height:i.naturalHeight}));}");assert rows and all(r['width'] and r['height'] for r in rows);return rows
async def main():
 try:
  async with async_playwright() as p:
   for engine in ['chromium','firefox','webkit']:
    b=await getattr(p,engine).launch();page=await b.new_page();failed=[];page.on('response',lambda r:failed.append({'url':r.url,'status':r.status}) if r.status>=400 else None);await page.goto('http://127.0.0.1:8014/studio-v4/');await expect(page.locator('#start')).to_be_enabled();welcome=await decode(page,'#welcome img');assert len(welcome)>=18;await page.click('#start')
    for mode in ['photo','nes']:
     await page.click('[data-mode='+mode+']');await page.click('#next');rows=await decode(page,'#scene-grid img');assert len(rows)==12;assert not failed,failed;REPORT['cases'].append({'engine':engine,'mode':mode,'welcome_images':len(welcome),'all_scene_thumbnails':len(rows),'HTTP_errors':failed.copy()});await page.click('#prev')
    await b.close();print(engine,'web examples and all 24 thumbnail paths PASS',flush=True)
  REPORT['status']='PASS'
 finally:(ROOT/'qa-asset-web.json').write_text(json.dumps(REPORT,ensure_ascii=False,indent=2)+'\n')
asyncio.run(main())
