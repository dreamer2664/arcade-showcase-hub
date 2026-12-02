"""Build compact assets without changing photograph dimensions or NES pixels.
Maintainer dependency: Pillow >= 11.3 (AVIF), fonttools[woff]. No runtime dependency.
"""
from pathlib import Path
import argparse,base64,concurrent.futures,copy,hashlib,io,json,math,re
from PIL import Image,ImageChops,ImageStat
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
ROOT=Path(__file__).resolve().parent
SHA='1d4787bb43b284288924469bfaf26053325bdc3d4891959252617412da6ea063'
def sha(b):return hashlib.sha256(b).hexdigest()
def dump(p,x):p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(x,ensure_ascii=False,separators=(',',':'))+'\n')
def main(a):
 text=a.html.read_text();assert sha(text.encode())==SHA,'Not the exact released baseline'
 data=json.loads(re.search(r'<script id="embedded-data" type="application/json">(.*?)</script>',text,re.S)[1]);out=a.output;out.mkdir(parents=True,exist_ok=True);records=[];assets={};fonts=[]
 def save(name,raw,mime,extra=None):
  p=out/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(raw);r={'path':name,'bytes':len(raw),'sha256':sha(raw),'mime':mime};r.update(extra or {});records.append(r);return name
 def unuri(u):return base64.b64decode(u.split(',',1)[1])
 def encode(im,fmt,**opts):
  b=io.BytesIO();im.save(b,fmt,**opts);return b.getvalue()
 def photo(it):
  sid,m=it;raw=unuri(m['photo']);im=Image.open(io.BytesIO(raw)).convert('RGB');cached=a.avif_cache/(sid+'-q35-s4.avif') if a.avif_cache else None
  b=cached.read_bytes() if cached and cached.is_file() else encode(im,'AVIF',quality=35,speed=4,max_threads=2)
  dec=Image.open(io.BytesIO(b)).convert('RGB');assert dec.size==im.size
  delta=ImageChops.difference(im,dec);rms=ImageStat.Stat(delta).rms;mse=sum(x*x for x in rms)/3
  path=save('images/'+sid+'-photo.avif',b,'image/avif',{'dimensions':im.size,'source_sha256':sha(raw),'source_bytes':len(raw),'source_dimensions':im.size,'downscaled':False,'lossy':True,'quality':35,'speed':4,'PSNR_dB':round(10*math.log10(255**2/max(mse,1e-12)),2)})
  print(sid,len(raw),'->',len(b),'dimensions unchanged',flush=True);return sid,path
 with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:photos=dict(pool.map(photo,data['images'].items()))
 for sid,modes in data['images'].items():
  raw=unuri(modes['nes']);im=Image.open(io.BytesIO(raw)).convert('RGBA');b=encode(im,'WEBP',lossless=True,method=6);assert Image.open(io.BytesIO(b)).convert('RGBA').tobytes()==im.tobytes();assert im.size==(600,400)
  assets['scene-'+sid+'-nes']=save('images/'+sid+'-nes.webp',b,'image/webp',{'dimensions':im.size,'source_sha256':sha(raw),'source_bytes':len(raw),'pixels_exact':True,'lossy':False});assets['scene-'+sid+'-photo']=photos[sid]
 for sid,modes in data['stickerImages'].items():
  for mode,u in modes.items():
   raw=unuri(u);im=Image.open(io.BytesIO(raw)).convert('RGBA');b=encode(im,'WEBP',lossless=True,method=6);assert Image.open(io.BytesIO(b)).convert('RGBA').tobytes()==im.tobytes();assets['sticker-'+sid+'-'+mode]=save('stickers/'+sid+'-'+mode+'.webp',b,'image/webp',{'dimensions':im.size,'source_sha256':sha(raw),'pixels_exact':True})
 thumbs={}
 for sid,m in data['thumbs'].items():
  thumbs[sid]={}
  for mode,u in m.items():
   im=Image.open(io.BytesIO(unuri(u))).convert('RGB');im=im.resize((200,133),Image.Resampling.NEAREST if mode=='nes' else Image.Resampling.LANCZOS)
   b=encode(im,'WEBP',lossless=True,method=6) if mode=='nes' else encode(im,'WEBP',quality=76,method=6)
   thumbs[sid][mode]=save('thumbs/'+sid+'-'+mode+'.webp',b,'image/webp',{'dimensions':im.size,'thumbnail_only':True})
 examples={}
 for mode,u in data['examples'].items():
  im=Image.open(io.BytesIO(unuri(u))).convert('RGB');im.thumbnail((450,300),Image.Resampling.NEAREST if mode=='nes' else Image.Resampling.LANCZOS)
  b=encode(im,'WEBP',lossless=True,method=6) if mode=='nes' else encode(im,'WEBP',quality=80,method=6)
  examples[mode]=save('examples/'+mode+'.webp',b,'image/webp',{'dimensions':im.size,'preview_only':True})
 for i,rule in enumerate(re.findall(r'@font-face\{[^}]*\}',text)):
  raw=base64.b64decode(re.search(r'data:font/woff;base64,([A-Za-z0-9+/=]+)',rule)[1]);f=TTFont(io.BytesIO(raw),recalcTimestamp=False)
  if i==1:f=instantiateVariableFont(f,{'wght':400},inplace=True)
  f.flavor='woff2';buf=io.BytesIO();f.save(buf);b=buf.getvalue();path=save('fonts/'+['cinzel','garamond','casardi-pixel'][i]+'.woff2',b,'font/woff2',{'source_sha256':sha(raw),'glyphs_preserved':True,'used_weight_preserved':400,'static_instance':i==1});fonts.append({'family':['Cinzel','Garamond','Pixel'][i],'path':path,'weight':'400' if i==1 else '100 900'})
 core={k:v for k,v in data.items() if k not in ['version','date','lpc','lpcCredits','licenses','images','thumbs','examples','stickerImages','nesArt']}
 core['catalogue'].pop('ttl_seconds',None);core['catalogue'].pop('asset_revision',None)
 dump(out/'groups/core.json',core);dump(out/'groups/avatar.json',{'lpc':data['lpc']});dump(out/'groups/legal.json',{'lpcCredits':data['lpcCredits'],'licenses':data['licenses']});dump(out/'groups/thumbs.json',{'thumbs':thumbs});dump(out/'groups/examples.json',{'examples':examples})
 manifest={'baseline_sha256':SHA,'records':sorted(records,key=lambda x:x['path']),'assets':assets,'fonts':fonts,'source_photograph_dimensions_preserved':True,'NES_pixels_preserved_exactly':True,'photograph_compression':'AVIF quality 35 / speed 4 from the verified released JPEGs; lossy, no downscaling. Historical Casardi remains 707×491. Output remains 3000×2000; no claim that a larger output recovers lost photographic detail.'}
 dump(out/'asset-manifest.json',manifest);dump(ROOT/'compressione-verificata.json',manifest);print('TOTAL ASSET BYTES',sum(r['bytes'] for r in records))
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--html',type=Path,required=True);p.add_argument('--output',type=Path,required=True);p.add_argument('--avif-cache',type=Path);main(p.parse_args())
