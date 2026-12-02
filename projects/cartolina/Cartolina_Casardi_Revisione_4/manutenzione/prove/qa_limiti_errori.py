import asyncio,json,time
from pathlib import Path
from playwright.async_api import async_playwright,expect
ROOT=Path(__file__).resolve().parent;OUT=Path('/home/user/.cache/casardi-revisione-4/edizione');REPORT={'status':'RUNNING','geometry':[],'errors':[],'performance':[]}
async def boot(p,url=None):await p.goto(url or (OUT/'Cartolina_Casardi_Revisione_4.html').as_uri());await expect(p.locator('#start')).to_be_enabled(timeout=90000)
async def to_preview(p):await p.click('#start');await p.click('[data-mode=nes]');await p.click('#next');await p.click('[data-scene=casardi]');await p.click('#next');await p.click('#skip-name');await p.click('#next');await p.click('#next');await expect(p.locator('#export')).to_be_enabled(timeout=30000)
async def run():
 async with async_playwright() as pw:
  for engine in ['chromium','firefox','webkit']:
   b=await getattr(pw,engine).launch();p=await b.new_page();await boot(p)
   geom=await p.evaluate("()=>{let count=0;const failures=[],cache=new Map(),R=CasardiRender,C=CasardiComposition,O=PORTABLE.catalogue;const specs=[O.defaults.character,...O.presets.map(p=>({...O.defaults.character,...p.character})),...O.choices.build.map(build=>({...O.defaults.character,build,held:'cetra',pose:'libro',hat:'cappello'}))];const desc=(raw,mode,animal=false)=>{const key=JSON.stringify([raw,mode,animal]);if(cache.has(key))return cache.get(key);const c=animal?R.animal(raw,mode):R.character(raw,mode),d={w:c.width,h:c.height,anchor:c.anchorX??c.width/2};R.dispose(c);cache.set(key,d);return d;};for(const mode of ['photo','nes'])for(const scene of O.scenes)for(const spec of specs)for(const animal of [null,...O.animals])for(const scale of [65,100,135]){const char=R.normalize(spec),s=desc(char,mode),s2=desc(R.normalize({...char,hair:'afro'}),mode),as=animal?{animal:animal.id,variant:animal.variants[0].id,pose:animal.poses[0]}:null,a=as?desc(as,mode,true):null,reference=animal?Math.max(...animal.poses.map(p=>desc({...as,pose:p},mode,true).h)):1,job={mode,scene:scene.id,character:char,secondCharacter:char,companion:as,composition:{actor:{x:600,y:0,scale},plaque:{theme:'originale',ornament:'none',position:'scene',track:'none'},stickers:[]}},g=C.actorGeometry(job,s,a,reference,s2);count++;if(g.group.x<11||g.group.y<11||g.group.x+g.group.w>589||g.group.y+g.group.h>389){if(failures.length<12)failures.push({mode,scene:scene.id,build:char.build,animal:animal?.id,scale,group:g.group});}}return{count,failures,cached_native_sprites:cache.size};}");REPORT['geometry'].append({'engine':engine,**geom});print(engine,'geometry',geom['count'],'failures',len(geom['failures']),flush=True);assert not geom['failures'],geom['failures']
   (ROOT/'qa-limiti-errori.json').write_text(json.dumps(REPORT,indent=2)+'\n');await p.close()
   for kind in ['toBlob-null','context-null','decode-rejected']:
    p=await b.new_page();await boot(p);await to_preview(p)
    await p.evaluate("""kind=>{if(kind==='toBlob-null')HTMLCanvasElement.prototype.toBlob=function(cb){queueMicrotask(()=>cb(null));};if(kind==='context-null')HTMLCanvasElement.prototype.getContext=function(){return null;};if(kind==='decode-rejected')HTMLImageElement.prototype.decode=function(){return Promise.reject(new DOMException('decode','EncodingError'));};}""",kind)
    if kind=='decode-rejected':
     await p.click('#same-character');await p.click('[data-scene=pantheon]');await p.click('#next');await p.click('#skip-name');await p.click('#next');await p.click('#next');await expect(p.locator('#toast')).to_contain_text('decodificabile',timeout=20000)
    else:
     await p.click('#export');await expect(p.locator('#toast')).to_contain_text('memoria' if kind=='toBlob-null' else 'Canvas',ignore_case=True,timeout=20000);await expect(p.locator('#export-progress')).to_be_hidden(timeout=20000);await expect(p.locator('#result')).to_be_hidden()
    print(engine,kind,'fault displayed',flush=True);msg=await p.locator('#toast').inner_text();REPORT['errors'].append({'engine':engine,'fault':kind,'message':msg,'incomplete_result_not_shown':True});await p.close()
   await b.close()
  # Cold, explicitly described lab throttles; not physical 4G/Lighthouse scores.
  for rate,label in [(2500000,'20 Mbps; RTT 150 ms; CPU 4x'),(204800,'1.6384 Mbps; RTT 150 ms; CPU 4x')]:
   for path in ['Cartolina_Casardi_Revisione_4.html','studio-v4/']:
    b=await pw.chromium.launch();ctx=await b.new_context();page=await ctx.new_page();await page.add_init_script('''globalThis.__tasks=[];globalThis.__heap=[];try{new PerformanceObserver(l=>__tasks.push(...l.getEntries().map(x=>({start:x.startTime,duration:x.duration})))).observe({type:'longtask',buffered:true});}catch(_){}setInterval(()=>{if(performance.memory)__heap.push(performance.memory.usedJSHeapSize);},20);''');cdp=await ctx.new_cdp_session(page);await cdp.send('Network.enable');await cdp.send('Network.setCacheDisabled',{'cacheDisabled':True});await cdp.send('Network.emulateNetworkConditions',{'offline':False,'latency':150,'downloadThroughput':rate,'uploadThroughput':250000,'connectionType':'cellular4g'});await cdp.send('Emulation.setCPUThrottlingRate',{'rate':4});t=time.monotonic();await boot(page,'http://127.0.0.1:8014/'+path);wall=(time.monotonic()-t)*1000;r=await page.evaluate('()=>({ready:performance.getEntriesByName("casardi-ready")[0]?.startTime,paint:performance.getEntriesByType("paint").map(x=>({name:x.name,start:x.startTime})),parses:CasardiAssets.timings,longtasks:__tasks,heap:Math.max(0,...__heap),resources:performance.getEntriesByType("resource").map(x=>({name:x.name,bytes:x.transferSize}))})');REPORT['performance'].append({'variant':path,'profile':label,'server':'Local Python HTTP fixture, no gzip; not production CDN','wall_ms':round(wall),'measurement':r,'heap_scope':'JS heap only, excludes decoded images, native canvas/backing stores and browser process. Not proof of <150 MB total.'});print(path,label,'ready',round(wall),'ms',flush=True);await b.close()
 REPORT['status']='PASS'
async def main():
 try:await run()
 except Exception as e:REPORT['status']='FAIL';REPORT['error']=str(e);raise
 finally:(ROOT/'qa-limiti-errori.json').write_text(json.dumps(REPORT,ensure_ascii=False,indent=2)+'\n')
asyncio.run(main())
