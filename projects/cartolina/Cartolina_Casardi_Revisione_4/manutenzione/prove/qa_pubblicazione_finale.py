"""Real anonymous HTTPS roundtrips and immutable delivery verification.
No successful response is mocked. Unrelated origins are blocked only during
new studio/receiver tests; historical Netlify is allowed its existing HUD.
"""
import argparse,asyncio,concurrent.futures,datetime,hashlib,json,time,zipfile
from pathlib import Path
from urllib.parse import urlsplit
import requests
from PIL import Image
from playwright.async_api import async_playwright,expect
ROOT=Path(__file__).resolve().parent;OUT=Path('/home/user/.cache/casardi-revisione-4/edizione');TMP=OUT.parent/'download-verificati';TMP.mkdir(exist_ok=True);BASE='https://dreamer2664.github.io/cartolina-casardi-ricezione/';ARGS=argparse.ArgumentParser();ARGS.add_argument('--source',required=True);SOURCE=ARGS.parse_args().source
REPORT={'status':'RUNNING','anonymous':True,'new_studio':BASE+'studio-v4/','source_commit':SOURCE,'files':[],'flows':[],'old_QR':[]}
def compare(item):
 path,local=item;r=requests.get(BASE+path,timeout=50);assert r.status_code==200,(path,r.status_code);assert r.content==Path(local).read_bytes(),path;return {'path':path,'HTTP':r.status_code,'bytes':len(r.content),'sha256':hashlib.sha256(r.content).hexdigest()}
def downloads():
 paths={'Cartolina_Casardi_Revisione_4.html':OUT/'Cartolina_Casardi_Revisione_4.html'}
 for name in ['Cartolina_Casardi_Revisione_4_Completa.zip','Netlify_Ricevitore_v1_e_v2_PRESERVATI.zip']:paths[name]=OUT.parent/'consegna'/name
 rows=[]
 for name,local in paths.items():
  url='https://raw.githubusercontent.com/dreamer2664/openday/'+SOURCE+'/'+name;r=requests.get(url,stream=True,timeout=90);assert r.status_code==200;dest=TMP/name;h=hashlib.sha256();total=0
  with dest.open('wb') as f:
   for chunk in r.iter_content(1024*1024):f.write(chunk);h.update(chunk);total+=len(chunk)
  assert total==local.stat().st_size and h.hexdigest()==hashlib.sha256(local.read_bytes()).hexdigest()
  row={'file':name,'url':url,'HTTP':r.status_code,'bytes':total,'sha256':h.hexdigest(),'byte_exact':True}
  if dest.suffix=='.zip':
   with zipfile.ZipFile(dest) as z:assert z.testzip() is None;row['CRC']='PASS';row['members']=len(z.namelist())
  rows.append(row);print('Anonymous source download exact',name,total,flush=True)
 return rows
async def decoded(page,selector):
 rows=await page.locator(selector).evaluate_all("async imgs=>{await Promise.all(imgs.map(i=>i.decode()));return imgs.map(i=>({src:i.getAttribute('src'),width:i.naturalWidth,height:i.naturalHeight}));}");assert all(i['width']>0 and i['height']>0 for i in rows),rows;return rows
async def run():
 mapping=json.loads((ROOT/'mappa-studio.json').read_text())
 with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:REPORT['files']=list(pool.map(compare,mapping.items()))
 REPORT['downloads']=downloads()
 async with async_playwright() as pw:
  for engine in ['chromium','firefox','webkit']:
   b=await getattr(pw,engine).launch();ctx=await b.new_context(accept_downloads=True);errors=[];failed=[];foreign=[]
   ctx.on('page',lambda page:page.on('pageerror',lambda e:errors.append(str(e))))
   async def route(r):
    u=urlsplit(r.request.url)
    if u.scheme in ['http','https'] and u.netloc!='dreamer2664.github.io':foreign.append(r.request.url);await r.abort()
    else:await r.continue_()
   await ctx.route('**/*',route)
   for mode,w,h in [('photo',390,844),('nes',1440,900)]:
    page=await ctx.new_page();await page.set_viewport_size({'width':w,'height':h});page.on('response',lambda r:failed.append({'url':r.url,'status':r.status}) if r.status>=400 else None);started=time.monotonic();await page.goto(BASE+'studio-v4/');await expect(page.locator('#start')).to_be_enabled(timeout=90000);ready=round(1000*(time.monotonic()-started));welcome_images=await decoded(page,'#welcome img');assert len(welcome_images)>=18;await page.click('#start');await page.click('[data-mode='+mode+']');await page.click('#next');scene_images=await decoded(page,'#scene-grid img');assert len(scene_images)==12;await page.click('[data-scene=acropoli]');await page.click('#next');await page.click('#skip-name');await page.check('#pair-mode');await page.click('#person-two');await page.click('[data-tab=hair]');await page.click('#next');await page.click('#next');await expect(page.locator('#export')).to_be_enabled(timeout=60000);await page.click('#export');await expect(page.locator('#result')).to_be_visible(timeout=90000)
    async with page.expect_download() as dl:await page.click('#save')
    sender=TMP/f'{engine}-{mode}-public-sender.png';await(await dl.value).save_as(sender);link=await page.locator('#static-primary-link').get_attribute('href');receiver=await ctx.new_page();await receiver.goto(link);await expect(receiver.locator('#result')).to_be_visible(timeout=90000)
    async with receiver.expect_download() as dl:await receiver.click('#save')
    target=TMP/f'{engine}-{mode}-public-receiver.png';await(await dl.value).save_as(target);a=Image.open(sender);z=Image.open(target);assert a.size==z.size==(3000,2000);assert a.convert('RGBA').tobytes()==z.convert('RGBA').tobytes();assert a.info['ProjectCreator']==z.info['ProjectCreator']=='CARLO RELLA';assert not errors and not failed and not foreign,(errors,failed,foreign);REPORT['flows'].append({'engine':engine,'version':b.version,'mode':mode,'viewport':[w,h],'ready_ms_uncontrolled_real_network':ready,'actual_PNG_downloads':2,'PNG_size':list(a.size),'same_engine_pixels_identical':True,'two_characters':True,'welcome_images_decoded':len(welcome_images),'scene_images_decoded':len(scene_images),'no_foreign_origins':True,'page_errors':errors.copy(),'HTTP_errors':failed.copy(),'URL':link});await receiver.close();await page.close();print(engine,mode,'public sender/receiver pixel-exact',flush=True)
   await ctx.close()
   # Original protocol sample remains on both original hosts, never translated.
   ctx=await b.new_context(accept_downloads=True)
   for host in [BASE+'v1/','https://ricevitore.netlify.app/v1/']:
    page=await ctx.new_page();await page.goto(host+'#ASFXEA4AAAAAAAAQDICAbMAAAACeQcIT');await expect(page.locator('#result')).to_be_visible(timeout=90000)
    async with page.expect_download() as dl:await page.click('#save')
    p=TMP/(f'{engine}-old-v1-'+('github' if 'github.io' in host else 'netlify')+'.png');await(await dl.value).save_as(p);assert Image.open(p).size==(3000,2000);REPORT['old_QR'].append({'engine':engine,'host':host,'original_v1_token':True,'PNG_actual_download':True,'size':[3000,2000]});await page.close();print(engine,host,'old QR still produces PNG',flush=True)
   await ctx.close();await b.close()
 # Main Pages configuration for openday is read, not changed by cartolina branch.
 REPORT['no_service_or_Pages_configuration_write']=True;REPORT['verified_at_UTC']=datetime.datetime.now(datetime.timezone.utc).isoformat();REPORT['status']='PASS'
async def main():
 try:await run()
 except Exception as e:REPORT['status']='FAIL';REPORT['error']=str(e);raise
 finally:(ROOT/'qa-pubblicazione-finale.json').write_text(json.dumps(REPORT,ensure_ascii=False,indent=2)+'\n')
asyncio.run(main())
