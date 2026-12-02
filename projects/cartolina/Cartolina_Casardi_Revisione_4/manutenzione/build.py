"""Build the separate compact offline HTML, online creator and v2 receiver.
Only copied project code and precompressed local assets are used. No npm/CDN.
Usage: python build.py --assets PATH --output PATH
The frozen v1 directory is never read for writing or included in this output.
"""
from pathlib import Path
import argparse,base64,hashlib,html,json,re,shutil,zlib
ROOT=Path(__file__).resolve().parent;SRC=ROOT/'src'
def sha(b):return hashlib.sha256(b).hexdigest()
def j(x):return json.dumps(x,ensure_ascii=False,separators=(',',':')).replace('</','<\\/')
def data(raw,mime):return 'data:'+mime+';base64,'+base64.b64encode(raw).decode()
def replace(t,k,v):assert t.count(k)==1,(k,t.count(k));return t.replace(k,v)
def main(a):
 assets=a.assets;out=a.output;out.mkdir(parents=True,exist_ok=True);manifest=json.loads((assets/'asset-manifest.json').read_text());config=json.loads((ROOT/'version.json').read_text());version=config.pop('version');meta={r['path']:r for r in manifest['records']}
 for r in manifest['records']:assert sha((assets/r['path']).read_bytes())==r['sha256'],r['path']
 engine={n:(SRC/n).read_text() for n in ['sprites.js','composition.js','render.js','static-wire.js']};schema=json.loads((SRC/'static-qr-schema.json').read_text());schema.pop('revision',None)
 digest=hashlib.sha256((''.join(engine.values())+j(schema)+j(manifest)+(assets/'groups/core.json').read_text()+(assets/'groups/avatar.json').read_text()).encode()).digest();schema['revision']=list(digest[:4]);wire_revision=digest[:4].hex()
 constants='const APP_VERSION='+j(version)+';\nconst CASARDI_WIRE_SCHEMA='+j(schema)+';\nconst CASARDI_STATIC_CONFIG='+j(config)+';\n'
 def asset_config(online):return 'const CASARDI_ASSET_CONFIG='+j({'online':online,'assets':manifest['assets'],'cache':{}})+';\n'
 favicon='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="4" fill="#101426"/><path d="M5 7h22v18H5z" fill="#f1c675"/><path d="M7 9h18v14H7z" fill="#101426"/><path d="M10 12h6v6h-6zM19 12h4v2h-4zM19 16h4v2h-4zM10 20h13v1H10z" fill="#82e4c4"/></svg>'
 def head(canonical=None,image=None):
  title='Cartolina Casardi · Open Day 2026/27';desc='Dodici luoghi, fotografia o pixel art, uno o due personaggi. Crea un PNG 3000 × 2000 senza upload. La ricezione via QR richiede Internet.'
  s='<link rel="icon" type="image/svg+xml" href="'+html.escape(data(favicon.encode(),'image/svg+xml'),quote=True)+'"><meta name="description" content="'+desc+'"><meta property="og:type" content="website"><meta property="og:title" content="'+title+'"><meta property="og:description" content="'+desc+'">'
  ld={'@context':'https://schema.org','@type':'WebApplication','name':title,'description':desc,'applicationCategory':'DesignApplication','operatingSystem':'Browser aggiornato','isAccessibleForFree':True,'inLanguage':'it','creator':{'@type':'Person','name':'CARLO RELLA'}}
  if canonical:s+='<link rel="canonical" href="'+canonical+'"><meta property="og:url" content="'+canonical+'">';ld['url']=canonical
  if image:s+='<meta property="og:image" content="'+image+'"><meta property="og:image:alt" content="Esempio della cartolina Casardi in stile pixel art">';ld['image']={'@type':'ImageObject','contentUrl':image,'caption':'Esempio illustrativo · Cartolina Casardi'}
  return s+'<script type="application/ld+json">'+j(ld)+'</script>'
 def fonts(online):
  rows=[]
  for f in manifest['fonts']:
   uri='assets/'+f['path'] if online else data((assets/f['path']).read_bytes(),'font/woff2')
   rows.append('@font-face{font-family:"'+f['family']+'";src:url("'+uri+'") format("woff2");font-weight:'+f.get('weight','100 900')+';font-style:normal;font-display:swap;}')
  return '\n'.join(rows)
 creator=(SRC/'app.js').read_text();creator=replace(creator,'/*__EXTENSION__*/',(SRC/'app-extension.js').read_text());engine_code='\n'.join(engine[n] for n in ['sprites.js','composition.js','render.js'])
 loader=(SRC/'loader.js').read_text();transfer=(SRC/'transfer.js').read_text();wire=engine['static-wire.js'];qr=(SRC/'qrcode-generator.js').read_text()+'\n'+(SRC/'qr.js').read_text();editor=(SRC/'layout-editor.js').read_text()
 def bundle(online):
  error="e=>{const p=document.getElementById('boot-error');p.textContent=e.message||'Preparazione non riuscita. Apri il file completo in un browser aggiornato.';p.hidden=false;document.getElementById('start').textContent='Preparazione non riuscita';}"
  return constants+asset_config(online)+loader+'\nasync function CasardiStart(){\n'+engine_code+'\n'+editor+'\n'+wire+'\n'+transfer+'\n'+qr+'\n'+creator+'\n}\nCasardiAssets.boot().then(CasardiStart).catch('+error+');'
 commoncss=(SRC/'interface.css').read_text()+'\n'+(SRC/'layout-editor.css').read_text()+'\n'+(SRC/'revision.css').read_text()
 template=(SRC/'interface.html').read_text()
 for online in [False,True]:
  t=replace(template,'/*__CSS__*/',commoncss.replace('/*__FONTS__*/',fonts(online)));blocks=[]
  if not online:
   for name in ['core','thumbs','examples','avatar','legal']:
    group=json.loads((assets/'groups'/f'{name}.json').read_text())
    if name in ['thumbs','examples']:
     def convert(v):
      if isinstance(v,dict):return{k:convert(x) for k,x in v.items()}
      return data((assets/v).read_bytes(),meta[v]['mime'])
     group=convert(group)
    packed=base64.b64encode(zlib.compress(j(group).encode(),9)).decode();blocks.append('<script type="application/octet-stream" id="assets-'+name+'">'+packed+'</script>')
   for key,path in manifest['assets'].items():blocks.append('<script type="application/json" id="asset-'+key+'">'+j(data((assets/path).read_bytes(),meta[path]['mime']))+'</script>')
  t=replace(t,'<!--__ASSETS__-->','\n'.join(blocks));t=replace(t,'/*__BUNDLE__*/',bundle(online))
  canonical='https://dreamer2664.github.io/cartolina-casardi-ricezione/studio-v4/' if online and config['published'] else None
  t=replace(t,'<!--__HEAD__-->',head(canonical,canonical+'assets/examples/nes.webp' if canonical else None))
  if online:t=t.replace("img-src data: blob:; font-src data:; connect-src 'none'", "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'")
  assert '/*__' not in t and '<!--__' not in t
  target=out/'studio-v4/index.html' if online else out/'Cartolina_Casardi_Revisione_4.html';target.parent.mkdir(parents=True,exist_ok=True);target.write_text(t)
  if online:
   shutil.copytree(assets,target.parent/'assets',dirs_exist_ok=True)
   # Group values are assigned to DOM src attributes, relative to index.html,
   # not relative to the JSON file or the maintainers' asset directory.
   def browser_path(v):
    if isinstance(v,dict):return{k:browser_path(x) for k,x in v.items()}
    return 'assets/'+v
   for name in ['thumbs','examples']:
    group=json.loads((assets/'groups'/f'{name}.json').read_text())
    (target.parent/'assets/groups'/f'{name}.json').write_text(j(browser_path(group))+'\n')
 # Receiver has no creator UI, example art, gallery, full thumbnail download or service.
 v=out/'v2';v.mkdir(exist_ok=True);shutil.copytree(assets,v/'assets',dirs_exist_ok=True)
 for name in ['thumbs','examples']:
  shutil.rmtree(v/'assets'/name);(v/'assets/groups'/f'{name}.json').unlink()
 receiver_manifest={**manifest,'records':[r for r in manifest['records'] if (v/'assets'/r['path']).is_file()]}
 (v/'assets/asset-manifest.json').write_text(j(receiver_manifest)+'\n')
 shell="(()=>{const show=()=>document.getElementById('retry')?.addEventListener('click',()=>location.reload());addEventListener('DOMContentLoaded',show);addEventListener('error',e=>{if(!e.target?.matches?.('[data-casardi]'))return;const apply=()=>{document.getElementById('status').textContent='Caricamento incompleto. Controlla Internet e premi Riprova.';document.getElementById('failure').hidden=false;document.getElementById('recovery').hidden=false;document.getElementById('loading').hidden=true;};if(document.readyState==='loading')addEventListener('DOMContentLoaded',apply,{once:true});else apply();},true);})();"
 shellhash=base64.b64encode(hashlib.sha256(shell.encode()).digest()).decode();csp="default-src 'none'; script-src 'self' 'sha256-"+shellhash+"'; style-src 'self'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'"
 rt=(SRC/'receiver.html').read_text();rt=replace(rt,'/*__CSP__*/',csp);rt=replace(rt,'/*__SHELL__*/',shell);rt=replace(rt,'<!--__HEAD__-->',head(config['primary'] if config['published'] else None));(v/'index.html').write_text(rt)
 rx=(SRC/'receiver-v2.js').read_text();run='\nasync function startReceiver(){await CasardiAssets.group("core");await CasardiAssets.group("avatar");\n'+engine_code+'\n'+wire+'\n'+transfer+'\nfor(const n of document.querySelectorAll("[data-app-version]"))n.textContent="Studio "+APP_VERSION;\n'+rx+'\n}\nstartReceiver().catch(e=>{document.getElementById("status").textContent=e.message||"Caricamento incompleto";document.getElementById("failure").hidden=false;document.getElementById("recovery").hidden=false;document.getElementById("loading").hidden=true;});'
 (v/'app.js').write_text('const APP_VERSION='+j(version)+';\nconst CASARDI_WIRE_SCHEMA='+j(schema)+';\n'+asset_config(True)+loader+run);(v/'fonts.css').write_text(fonts(True))
 printcss=(SRC/'revision.css').read_text().split('@page{',1)[1];rxcss=(SRC/'receiver.css').read_text()+'''\ntextarea{display:block;width:100%;resize:vertical;min-height:90px;margin:12px 0;padding:12px;color:#f5efdd;background:#0b1224;border:2px solid #65738c;font:14px/1.7 ui-monospace,monospace}label{font-size:15px}button:focus-visible,textarea:focus-visible{outline:3px solid #f1c675;outline-offset:4px}#print-sheet{display:none}.eyebrow{font-size:12px}#code-error{color:#ffceb5}\n@page{'''+printcss
 (v/'receiver.css').write_text(rxcss);(out/'routing-v2.json').write_text(j({'primary':config['primary'],'backup':config['backup']})+'\n')
 (out/'_headers-v2.txt').write_text('/v2/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  Cache-Control: public, max-age=31536000, immutable\n/studio-v4/*\n  Referrer-Policy: no-referrer\n')
 result={'edition':version,'wire_format':2,'wire_revision':wire_revision,'baseline_sha256':manifest['baseline_sha256'],'offline_HTML_bytes':(out/'Cartolina_Casardi_Revisione_4.html').stat().st_size,'offline_HTML_sha256':sha((out/'Cartolina_Casardi_Revisione_4.html').read_bytes()),'offline_target_5000000':(out/'Cartolina_Casardi_Revisione_4.html').stat().st_size<=5000000,'online_initial_HTML_bytes':(out/'studio-v4/index.html').stat().st_size,'assets_bytes':sum(r['bytes'] for r in manifest['records']),'photograph_dimensions_preserved':True,'NES_pixels_preserved_exactly':True,'v1_written':False,'receiver_config':config,'files':[]}
 for p in sorted(out.rglob('*')):
  if p.is_file() and p.name!='build-report.json':result['files'].append({'path':p.relative_to(out).as_posix(),'bytes':p.stat().st_size,'sha256':sha(p.read_bytes())})
 (out/'build-report.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n');(ROOT/'build-report.json').write_text(json.dumps({k:v for k,v in result.items() if k!='files'},ensure_ascii=False,indent=2)+'\n');print(json.dumps({k:v for k,v in result.items() if k!='files'},ensure_ascii=False,indent=2))
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--assets',type=Path,required=True);p.add_argument('--output',type=Path,required=True);main(p.parse_args())
