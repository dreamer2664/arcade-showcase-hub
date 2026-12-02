import asyncio,json
from pathlib import Path
from playwright.async_api import async_playwright,expect
ROOT=Path(__file__).resolve().parent;OUT=Path('/home/user/.cache/casardi-revisione-4/edizione')
async def main():
 async with async_playwright() as pw:
  b=await pw.chromium.launch();p=await b.new_page(viewport={'width':390,'height':844});await p.goto((OUT/'Cartolina_Casardi_Revisione_4.html').as_uri());await expect(p.locator('#start')).to_be_enabled();await p.click('#start');await p.click('[data-mode=photo]');await p.click('#next');await p.click('[data-scene=casardi]');await p.click('#next');r=await p.locator('#name-note').evaluate('''n=>{const s=getComputedStyle(n),numbers=v=>v.match(/[\\d.]+/g).map(Number),a=numbers(s.color).slice(0,3),b=numbers(s.backgroundColor).slice(0,3),l=c=>{const x=c.map(v=>v/255).map(v=>v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4));return x[0]*.2126+x[1]*.7152+x[2]*.0722;};const A=l(a),B=l(b);return {font_px:parseFloat(s.fontSize),foreground:s.color,background:s.backgroundColor,contrast_ratio:(Math.max(A,B)+.05)/(Math.min(A,B)+.05)};}''');assert r['font_px']>=13 and r['contrast_ratio']>=7;(ROOT/'qa-privacy-tipografia.json').write_text(json.dumps({'status':'PASS','sample':'Visible name privacy note at 390 CSS px; computed browser styles','result':r},indent=2)+'\n');print(r);await b.close()
asyncio.run(main())
