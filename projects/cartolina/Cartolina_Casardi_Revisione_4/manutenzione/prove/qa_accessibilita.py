import asyncio,json
from pathlib import Path
from playwright.async_api import async_playwright,expect
ROOT=Path(__file__).resolve().parent;OUT=Path('/home/user/.cache/casardi-revisione-4/edizione');AXE=Path('/home/user/.cache/casardi-revisione-4/axe.min.js').read_text()
async def audit(page,label):
 r=await page.evaluate('async () => {'+AXE+';const r=await axe.run(document,{runOnly:{type:"tag",values:["wcag2a","wcag2aa","wcag21aa","best-practice"]}});return r.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}));}');print(label,'violations',len(r),[x['id'] for x in r],flush=True);return {'state':label,'violations':r,'overflow':await page.evaluate('()=>document.documentElement.scrollWidth>innerWidth')}
async def main():
 rows=[]
 async with async_playwright() as p:
  b=await p.chromium.launch()
  for w,h in [(390,844),(768,1024),(1440,900),(1920,1080)]:
   page=await b.new_page(viewport={'width':w,'height':h});await page.goto((OUT/'Cartolina_Casardi_Revisione_4.html').as_uri());await expect(page.locator('#start')).to_be_enabled();rows.append(await audit(page,f'{w}-welcome'));await page.click('#welcome-info');rows.append(await audit(page,f'{w}-info'));assert await page.locator('#close-info').evaluate('(n)=>document.activeElement===n');await page.keyboard.press('Escape');assert await page.locator('#welcome-info').evaluate('(n)=>document.activeElement===n');await page.click('#start')
   for step in range(6):
    if step==0:await page.click('[data-mode=photo]')
    if step==1:await page.click('[data-scene=pantheon]')
    if step==2:await page.fill('#nickname','Pixel');await page.check('#name-consent')
    if step==5:await expect(page.locator('#export')).to_be_enabled(timeout=30000)
    rows.append(await audit(page,f'{w}-step-{step+1}'))
    if step<5:await page.click('#next')
   await page.click('#export');await expect(page.locator('#result')).to_be_visible(timeout=60000);rows.append(await audit(page,f'{w}-result'));await page.click('#static-enlarge');rows.append(await audit(page,f'{w}-qr-zoom'));await page.keyboard.press('Escape');await page.click('#reset');rows.append(await audit(page,f'{w}-reset-modal'));await page.close()
  await b.close()
 (ROOT/'qa-accessibilita.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2)+'\n')
asyncio.run(main())
