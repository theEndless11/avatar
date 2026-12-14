"""Select varied source views for the local sculpt study. No camera poses assumed."""
from pathlib import Path
import json
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT/'tools/motion-test-deps'))
import numpy as np
from scipy import ndimage

video = ROOT.parent/'Screen Recording 2026-12-12 202300.mp4'
ff = next((ROOT/'tools/video-review-deps/imageio_ffmpeg/binaries').glob('ffmpeg*.exe'))
out = ROOT/'output/rotation-review'
out.mkdir(exist_ok=True,parents=True)
args = [str(ff),'-nostdin','-loglevel','error','-i',str(video),'-an']
# Fixed 30 Hz recording. Use the real decoded frame indices rather than assuming a uniform orbit.
proc = subprocess.Popen(args+['-vf','scale=274:254:flags=area','-pix_fmt','gray',
                              '-fps_mode','passthrough','-f','rawvideo','-'],stdout=subprocess.PIPE)
views = []
quality = []
count = 0
while True:
    data = proc.stdout.read(274*254)
    if not data:
        break
    img = np.frombuffer(data,dtype=np.uint8).reshape(254,274)
    # Exclude the counter, turntable and mouse movement in the margin from selection.
    roi = img[:174,41:233].astype(np.float32)
    quality.append(float(np.mean(np.abs(ndimage.laplace(roi)))))
    views.append(roi.reshape(29,6,32,6).mean((1,3)))
    count += 1
assert proc.wait()==0
features = np.asarray(views).reshape(count,-1)
quality = np.asarray(quality)
similar = np.sqrt(np.mean(np.diff(features,axis=0)**2,axis=1))<1.0
# Named anchors are visually checked positions, not measured camera angles.
marks = {0:'Three-quarter',3:'Facing right',5:'Near profile',9:'Rear',15:'Facing left',
         18:'Front',20:'Hairline',23:'High angle',28:'Crown',32:'Nape',35:'Raised view',
         37:'Front repeat',39:'Right profile',42:'Rear repeat',44:'Left profile',
         47:'Low front',51:'Below chin',53:'Low side',56:'Low rear'}
anchors = {30*s:name for s,name in marks.items()}
chosen = list(anchors)
distance = np.full(count,np.inf)
def update(i):
    np.minimum(distance,np.mean((features-features[i])**2,axis=1),out=distance)
for i in chosen:
    update(i)
# Prefer frames with crisp contours over moving frames with similar content.
while len(chosen)<96:
    score = np.sqrt(distance)*np.clip(quality/np.median(quality),.7,1.15)
    i = int(score.argmax())
    if score[i]<5:
        break
    chosen.append(i)
    update(i)
chosen.sort()
selection = '+'.join('eq(n\\,'+str(i)+')' for i in chosen)
subprocess.run(args+['-vf','select='+selection,'-fps_mode','passthrough','-threads','4',
                    '-y',str(out/'view-%03d.png')],check=True)
frames = [dict(frame=index,seconds=round(index/30,3),label=anchors.get(index,''),
               file='view-%03d.png'%(k+1)) for k,index in enumerate(chosen)]
assert all((out/f['file']).stat().st_size>1000 for f in frames)
info = dict(source=video.name,decoded=count,rate=30,resolution=[822,762],
            low_change_pairs=int(similar.sum()),selected=len(frames),frames=frames)
(out/'views.json').write_text(json.dumps(info,indent=2))
print({k:v for k,v in info.items() if k!='frames'})
print([(f['label'],f['file']) for f in frames if f['label']])
