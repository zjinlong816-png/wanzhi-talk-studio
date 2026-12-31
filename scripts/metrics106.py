"""Offline paired measurements, no frames saved or sent to the terminal."""
import argparse, contextlib, json, os, sys
from pathlib import Path
from voice_ab import gate
import lip_preview as lip
lip.load_runtime()
cv, np = lip.cv2, lip.np

def decode(stack, path, start, n):
    return stack.enter_context(lip.pipe(lip.tool('ffmpeg','-nostdin',*lip.media_input(path),
        '-map','0:V:0','-an','-vf',f'setpts=PTS-STARTPTS,trim=start={start},setpts=PTS-STARTPTS,fps=25',
        '-frames:v',n,'-pix_fmt','gray','-f','rawvideo','pipe:1')))

def pair(g,k,output=None,source_start=10.25):
    # Use the same landmarks from the source for every variant. Motion compensation
    # is independent of the synthesis pipeline (LK on original face only).
    from prosody import levels
    source=g['media']['avatar']
    w,h,meta=lip.picture_info(g['clips'][k])
    n=int(meta['nb_frames'])
    assert lip.picture_info(source)[:2]==(w,h)
    wav=lip.read_audio(g['waves'][k])
    rms=levels(wav,640)
    quiet=rms<max(.002,float(np.percentile(rms,90))*.05)
    quiet=np.convolve(quiet.astype(int),[1,1,1],mode='same')==3
    paths=[source,g['clips'][k]]
    if output:
        info=lip.picture_info(output)
        assert info[:2]==(w,h) and abs(int(info[2]["nb_frames"])/float(info[2]["r_frame_rate"].split("/")[0])-n/25)<.001
        paths.append(output)
    detection=lip.Tracker(w,h)
    sharp=[]; travel=[]; rel=[]; still=[]; turning=[]; residual=[]
    moves=[]; loc=[]; last=None; prev=None
    with contextlib.ExitStack() as stack:
        readers=[decode(stack,path,source_start if j==0 else 0,n) for j,path in enumerate(paths)]
        for i in range(n):
            frames=[np.frombuffer(r.read(w*h),np.uint8).reshape(h,w) for r in readers]
            gray=frames[0]
            detection.previous=None
            x,y,fw,fh,lx,ly,rx,ry,nx,ny,ax,ay,bx,by=detection.locate(cv.cvtColor(gray,cv.COLOR_GRAY2BGR),i)
            center=np.array([(ax+bx)/2,(ay+by)/2],dtype='f')
            if last is not None:
                px,py,pw,ph=box
                start=np.mgrid[px+.16*pw:px+.84*pw:9j,py+.2*ph:py+.68*ph:8j].reshape(2,-1).T.astype('f')
                flow,good,err=cv.calcOpticalFlowPyrLK(last,gray,start,None,winSize=(21,21),maxLevel=2)
                hits=(good.ravel()>0)&(err.ravel()<18)
                shift=np.median((flow-start)[hits],axis=0) if hits.sum()>=8 else center-loc[-1]
                moves.append(float(np.linalg.norm(shift)))
                pos=pos+shift
                residual.append(float(np.linalg.norm(center-loc[-1]-shift)))
                pos+=.07*(center-pos)
            else:
                pos=center
                size=(int(fw*.39),int(fh*.135))
            box=(x,y,fw,fh);last=gray;loc.append(center)
            crops=np.stack([cv.getRectSubPix(f,size,tuple(pos)) for f in frames]).astype('f')
            # Identical 1-pixel low pass for all video streams to limit codec noise.
            soft=np.stack([cv.GaussianBlur(f,(5,5),.85) for f in crops])
            sharp.append([np.mean(cv.magnitude(cv.Sobel(f,5,1,0),cv.Sobel(f,5,0,1))) for f in soft])
            if prev is not None:
                travel.append(np.mean(abs(soft-prev),axis=(1,2)))
                if i>=2:
                    rel.append(np.mean(abs(soft-2*prev+prior),axis=(1,2)))
                    still.append(bool(i-1<len(quiet) and quiet[i-1]))
                    turning.append(abs(float((nx-x)/fw-.5))>.08 or moves[-1]>3)
            prior,prev=prev,soft
    def pct(x,q=50):
        return np.round(np.percentile(x,q,axis=0),3).tolist() if len(x) else None
    return dict(center=np.median(loc,axis=0).round().tolist(),size=size,frames=n,detector_residual_p95_px=pct(residual,95),head_p95_px=pct(moves,95),
                gradient=pct(sharp),delta=pct(travel),delta_p95=pct(travel,95),jerk_p95=pct(rel,95),
                quiet_n=sum(still),quiet_jerk=pct(np.array(rel)[still]),
                motion_n=sum(turning),motion_jerk=pct(np.array(rel)[turning]),
                active_delta=pct(np.array(travel)[1:][~np.array(still)]))

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--personal',required=True,action='store_true')
    parser.add_argument('folders',nargs=3)
    args=parser.parse_args()
    original=gate()
    root=Path(original['home'])/'个人预览'
    src=root/'V105-Vidu-单次'
    assert json.loads((src/'source.json').read_text())['stamp']==original['stamp']
    files=[root/('预览-'+x)/'仅个人预览.mp4' for x in args.folders if x.isalnum()]
    g=dict(original,clips=[files[0]],waves=[src/'本地配音.wav'])
    for f in files[1:]:
        assert gate()==original
        result=pair(g,0,f)
        assert gate()==original
        print(json.dumps(result))
