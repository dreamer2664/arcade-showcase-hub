"""Anonymous real-HTTPS verification; no mocked response is used for success.
Frozen v1 is only read. Regressions of old tokens are not silently migrated.
"""
import asyncio,concurrent.futures,hashlib,json,datetime,io,time
from pathlib import Path
from urllib.parse import urlsplit
import requests
from PIL import Image
from playwright.async_api import async_playwright,expect
ROOT=Path(__file__).resolve().parent;OUT=Path('/home/user/.cache/casardi-revisione-4/edizione');BASE='https://dreamer2664.github.io/cartolina-casardi-ricezione/';TMP=OUT.parent/'qa-files';REPORT={'status':'RUNNING','origin':BASE,'anonymous':True,'files':[],'browsers':[]}
def get(it):
 path,p=it;r=requests.get(BASE+path,timeout=45);assert r.status_code==200,(path,r.status_code);assert r.content==p.read_bytes(),path;return {'path':path,'bytes':len(r.content),'sha256':hashlib.sha256(r.content).hexdigest(),'HTTP':r.status_code,'content_type':r.headers.get('content-type'),'server_date':r.headers.get('date')}
async def run():
 pairs=[(p.relative_to(OUT).as_posix(),p) for p in (OUT/'v2').rglob('*') if p.is_file()]+[('routing-v2.json',OUT/'routing-v2.json')]
 with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:REPORT['files']=list(pool.map(get,pairs))
 print('Anonymous real HTTPS files exact',len(pairs),flush=True)
 async with async_playwright() as pw:
  for engine in ['chromium','firefox','webkit']:
   b=await getattr(pw,engine).launch();ctx=await b.new_context(accept_downloads=True);sender=await ctx.new_page();await sender.goto((OUT/'Cartolina_Casardi_Revisione_4.html').as_uri());await expect(sender.locator('#start')).to_be_enabled();jobs=await sender.evaluate('''()=>{const c={...PORTABLE.catalogue.defaults.character},created=Math.floor(Date.now()/1000),composition=CasardiComposition.defaults();composition.stickers=[{id:'logo_casardi',x:510,y:85,size:88,rotation:0},{id:'alloro',x:90,y:300,size:80,rotation:25}];composition.plaque={theme:'pergamena',ornament:'lira',position:'top-left',track:'classico'};return ['photo','nes'].map(mode=>({mode,scene:mode==='photo'?'casteldelmonte':'pantheon',name:'',character:c,secondCharacter:CasardiRender.normalize({...c,...PORTABLE.catalogue.presets[1].character}),companion:{animal:'gatto',variant:PORTABLE.catalogue.animals.find(a=>a.id==='gatto').variants[0].id,pose:'seduto'},composition,created,expires:created+86400}));}''')
   for j in jobs:
    token=await sender.evaluate('(job)=>CasardiWire.encode(job)',j);page=await ctx.new_page();errors=[];foreign=[];page.on('pageerror',lambda e:errors.append(str(e)))
    async def route(r):
     u=urlsplit(r.request.url)
     if u.scheme in ['http','https'] and u.netloc!='dreamer2664.github.io':foreign.append(r.request.url);await r.abort()
     else:await r.continue_()
    await page.route('**/*',route);await page.goto(BASE+'v2/#'+token);await expect(page.locator('#result')).to_be_visible(timeout=90000)
    async with page.expect_download() as dl:await page.click('#save')
    path=TMP/f'{engine}-{j["mode"]}-HTTPS.png';await(await dl.value).save_as(path);im=Image.open(path);assert im.size==(3000,2000);assert im.info['ProjectCreator']=='CARLO RELLA';assert not errors and not foreign,(errors,foreign);REPORT['browsers'].append({'engine':engine,'version':b.version,'mode':j['mode'],'two_characters':True,'companion_and_stickers_and_plaque':True,'actual_PNG_download':True,'PNG_bytes':path.stat().st_size,'PNG_size':list(im.size),'errors':errors,'foreign_origins':foreign,'token':token});await page.close();print(engine,j['mode'],'real HTTPS PASS',flush=True)
   # Empty receiver accepts an actually copied text recipe.
   page=await ctx.new_page();await page.goto(BASE+'v2/');await expect(page.locator('#loading')).to_be_hidden();await page.fill('#recipe-input',token);await page.click('#open-code');await expect(page.locator('#result')).to_be_visible(timeout=90000);await page.close()
   # A past expiry is enforced by the real published receiver, not the sender.
   j=jobs[0];j['created']-=7200;j['expires']=j['created']+3600;expired=await sender.evaluate('(job)=>CasardiWire.encode(job)',j);page=await ctx.new_page();await page.goto(BASE+'v2/#'+expired);await expect(page.locator('#failure')).to_be_visible(timeout=20000);await expect(page.locator('#status')).to_contain_text('trascorso');await expect(page.locator('#result')).to_be_hidden();await page.close();REPORT.setdefault('expired_real_HTTPS',[]).append(engine);await b.close()
 # Old public HTML still responds byte-exact on GitHub; Netlify may add its HUD.
 old=Path('/home/user/.cache/casardi-revisione-4/riferimento/ricevitore/v1/index.html').read_bytes();r=requests.get(BASE+'v1/',timeout=30);assert r.status_code==200 and r.content==old;net=requests.get('https://ricevitore.netlify.app/v1/',timeout=30);assert net.status_code==200 and b'Ricostruzione su questo dispositivo' in net.content;REPORT['v1_public_unchanged']={'GitHub_HTTP':r.status_code,'GitHub_HTML_exact':True,'Netlify_HTTP':net.status_code,'Netlify_previous_receiver_present':True,'no_v1_writes':True}
 REPORT['verified_at_utc']=datetime.datetime.now(datetime.timezone.utc).isoformat();REPORT['status']='PASS'
async def main():
 try:await run()
 except Exception as e:REPORT['status']='FAIL';REPORT['error']=str(e);raise
 finally:(ROOT/'qa-https-primario.json').write_text(json.dumps(REPORT,ensure_ascii=False,indent=2)+'\n')
asyncio.run(main())
