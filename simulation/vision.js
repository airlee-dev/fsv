'use strict';
const mountSpecs=[
 ['전방 광각',0,1.04,1.47,0,7,92],['전방 망원',.07,1.04,1.47,0,3,48],
 ['앞 범퍼',0,2.30,.72,0,13,114],['왼쪽 필러',-.92,-.08,1.27,-68,9,105],
 ['오른쪽 필러',.92,-.08,1.27,68,9,105],['왼쪽 펜더',-.93,1.2,.96,-132,8,101],
 ['오른쪽 펜더',.93,1.2,.96,132,8,101],['후방',0,-2.30,.94,180,9,116]
];
function makeRig(world,width,height){
  const FW=width,FH=height;
  const mounts=mountSpecs.map(([name,x,f,h,yaw,pitch,fov])=>({name,x,f,h,width,height,
    cy:Math.cos(yaw*RAD),sy:Math.sin(yaw*RAD),cp:Math.cos(pitch*RAD),sp:Math.sin(pitch*RAD),
    yaw,pitch,focal:width/(2*Math.tan(fov*RAD/2))}));
  const limit=world.renderer.capabilities.maxTextureSize;
  const columns=Math.min(4,Math.floor(limit/width));
  if(!columns||Math.ceil(mounts.length/columns)*height>limit)throw Error('이 장치에서 지원하지 않는 카메라 해상도입니다.');
  const atlasWidth=columns*width,atlasHeight=Math.ceil(mounts.length/columns)*height;
  // Every camera is drawn twice per scan: the picture a person would see, and the label
  // picture in which each pixel carries the kind of object it belongs to.
  const nearest={minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter};
  const labelTarget=new THREE.WebGLRenderTarget(atlasWidth,atlasHeight,nearest);
  const viewTarget=new THREE.WebGLRenderTarget(atlasWidth,atlasHeight,{...nearest,samples:4});
  for(const target of [labelTarget,viewTarget]){target.texture.colorSpace=THREE.SRGBColorSpace;target.scissorTest=true;}
  const atlas=new Uint8Array(atlasWidth*atlasHeight*4);
  const analyse=createPerception(width,height,mounts,{width:atlasWidth,height:atlasHeight,columns});
  // With the kernel loaded, the label atlas is read straight into its memory, so the label
  // pictures are not copied there again camera by camera.
  const labelAtlas=analyse.atlas||atlas;
  const cameras=mounts.map(m=>{
    const vFov=2*Math.atan(FH/(2*m.focal))/RAD;
    const camera=new THREE.PerspectiveCamera(vFov,FW/FH,.12,260);
    camera.position.set(m.x,m.h,-m.f);camera.rotation.order='YXZ';camera.rotation.y=-m.yaw*RAD;camera.rotation.x=-m.pitch*RAD;
    world.ego.add(camera);return camera;
  });
  const labels=cameras.map(()=>new ImageData(FW,FH)),frames=cameras.map(()=>new ImageData(FW,FH));
  function pass(target,layer,enabled,images,atlas){
    const r=world.renderer;
    for(let i=0;i<cameras.length;i++)if(enabled[i]){
      const x=(i%columns)*FW,y=Math.floor(i/columns)*FH;
      cameras[i].layers.set(layer);
      target.viewport.set(x,y,FW,FH);target.scissor.set(x,y,FW,FH);
      r.setRenderTarget(target);r.render(world.scene,cameras[i]);
    }
    r.readRenderTargetPixels(target,0,0,atlasWidth,atlasHeight,atlas);
    for(let i=0;i<cameras.length;i++)if(enabled[i]){
      const ox=i%columns*FW,oy=Math.floor(i/columns)*FH,output=images[i].data;
      for(let y=0;y<FH;y++){
        const start=((oy+FH-1-y)*atlasWidth+ox)*4;
        output.set(atlas.subarray(start,start+FW*4),y*FW*4);
      }
    }
  }
  const clear=new THREE.Color();
  function capture(enabled,withView=true){
    if(!enabled.some(Boolean))return {labels,frames};
    const r=world.renderer,scene=world.scene,background=scene.background,alpha=r.getClearAlpha();
    r.getClearColor(clear);world.ego.visible=false;scene.updateMatrixWorld(true);
    try{
      if(withView){r.shadowMap.needsUpdate=true;pass(viewTarget,VIEW,enabled,frames,atlas);}
      // Unlabelled pixels, the sky included, must read as black.
      scene.background=null;r.setClearColor(0x000000,1);
      pass(labelTarget,LABEL,enabled,labels,labelAtlas);analyse.held=labels;
    }finally{scene.background=background;r.setClearColor(clear,alpha);r.setRenderTarget(null);world.ego.visible=true;}
    return {labels,frames};
  }
  return {width,height,mounts,capture,analyse,
    dispose(){labelTarget.dispose();viewTarget.dispose();world.ego.remove(...cameras);}
  };
}
// All inputs below are label pictures and vehicle-relative camera calibration.
// Each label colour maps to one id. Every vehicle has its own id from CAR_ID upward,
// and every pedestrian one from PERSON_ID upward.
const PX={road:1,line:2,yellow:3,walk:4,car:5,person:6,red:7,amber:8,green:9,tree:10,foliage:11};
// Sidewalk slabs stand this far above the asphalt.
const KERB=.09;
function isSignal(cls){return cls>=PX.red&&cls<=PX.green;}
const lut=new Uint8Array(32768);
const swatches=[[ROAD_COLOUR,1,13],[MARK,2,12],[MEDIAN,3,13],[WALK,4,12],
 ...CAR_LABELS.map((c,i)=>[c,CAR_ID+i,12]),...PERSON_LABELS.map((c,i)=>[c,PERSON_ID+i,10]),...LIGHTS.map((c,i)=>[c,7+i,14]),
 [TREE_BARK,PX.tree,12],[LEAF_LABEL,PX.foliage,12]].map(([hex,id,t])=>{
  const n=parseInt(hex.slice(1),16);return [n>>16,n>>8&255,n&255,id,t*t];
});
for(let key=0;key<lut.length;key++){
  const r=((key>>10)&31)*8+4,g=((key>>5)&31)*8+4,b=(key&31)*8+4;
  for(const [R,G,B,id,t] of swatches)if((R-r)**2+(G-g)**2+(B-b)**2<=t){lut[key]=id;break;}
}
function classify(bytes,out){
  for(let i=0;i<out.length;i++){const j=i*4;out[i]=lut[((bytes[j]>>3)<<10)|((bytes[j+1]>>3)<<5)|(bytes[j+2]>>3)];}
}
// Buildings are read apart from everything else: where one is seen standing on the ground,
// the foot of the wall gives its distance, and the wall is followed up the picture from there.
const wallLut=new Uint8Array(32768),SOFT=255;
{
  const marks=[...BUILDING_LABELS.map((hex,i)=>[hex,i+1]),[LAWN,SOFT]].map(([hex,id])=>{const n=parseInt(hex.slice(1),16);return [n>>16,n>>8&255,n&255,id];});
  for(let key=0;key<wallLut.length;key++){
    const r=((key>>10)&31)*8+4,g=((key>>5)&31)*8+4,b=(key&31)*8+4;
    for(const [R,G,B,id] of marks)if((R-r)**2+(G-g)**2+(B-b)**2<=81){wallLut[key]=id;break;}
  }
}
const WALL_RANGE=46;
// Fills out with one entry per picture column that shows the foot of a wall:
// column, row of the foot, top row, and the place on the ground in vehicle coordinates.
function findWalls(bytes,map,m,out){
  const FW=m.width,FH=m.height,step=Math.max(1,Math.round(FW/320));out.length=0;
  const at=(u,v)=>{const j=(v*FW+u)*4;return wallLut[((bytes[j]>>3)<<10)|((bytes[j+1]>>3)<<5)|(bytes[j+2]>>3)];};
  for(let u=0;u<FW;u+=step){
    let ground=false;
    for(let v=FH-1;v>0;v--){
      const id=at(u,v);
      if(id&&id!==SOFT){
        if(!ground)break;
        const p=cameraHit(m,u,v+.5,KERB);
        if(!p||Math.hypot(p.x-m.x,p.f-m.f)>WALL_RANGE)break;
        let top=v;for(let y=v-1;y>=0;y--)if(at(u,y)===id)top=y;
        if(v-top>=2)out.push(u,v,top,p.x,p.f,id);
        break;
      }
      const g=map[v*FW+u];ground=g>=1&&g<=4||id===SOFT;
    }
  }
  // The foot of a wall is found to a whole picture row, which far away is metres. Along a run
  // of neighbouring columns the true foot is a line, so each row is replaced by the mean of
  // its neighbours' before it is placed on the ground.
  const rows=[];for(let k=0;k<out.length;k+=6)rows.push(out[k+1]);
  const joined=(a,b)=>out[a*6+5]===out[b*6+5]&&out[b*6]-out[a*6]===step&&Math.abs(rows[b]-rows[a])<=2;
  for(let i=0,start=0;i<rows.length;i++){
    if(i>0&&!joined(i-1,i))start=i;
    let end=i;while(end+1<rows.length&&end-i<8&&joined(end,end+1))end++;
    const half=Math.min(8,i-start,end-i);let sum=0;
    for(let j=i-half;j<=i+half;j++)sum+=rows[j];
    const row=sum/(2*half+1),p=cameraHit(m,out[i*6],row+.5,KERB);
    if(p){out[i*6+1]=row;out[i*6+3]=p.x;out[i*6+4]=p.f;}
  }
  return out;
}
function cameraHit(m,u,v,featureHeight){
  const FW=m.width,FH=m.height;
  const right=(u+.5-FW/2)/m.focal,down=(v+.5-FH/2)/m.focal;
  const drop=down*m.cp+m.sp;
  // A feature above the camera is hit by a rising ray, one below it by a falling ray.
  if(Math.abs(drop)<=.012)return null;
  const scale=(m.h-featureHeight)/drop, f=(m.cp-down*m.sp)*scale, x=right*scale;
  if(scale<=0||Math.hypot(f,x)>54)return null;
  return {x:m.x+x*m.cy+f*m.sy,f:m.f+f*m.cy-x*m.sy};
}
// Fit the painted lower body of a sedan to its observed RGB silhouette.
// Opposite headings describe the same cuboid. Scores are indexed in ego axes
// so two cameras can contribute evidence without agreeing on a viewing angle.
const BOX_ANGLES=60;
// Below this many rows of paint the lower edge is too coarse to tell one heading from another.
const MIN_FIT_ROWS=9;
function carAxisScores(b,m){
  const bottom=b.bottom;
  if(b.w<9||b.h<MIN_FIT_ROWS||!bottom||b.clipped||b.minX<=0||b.maxX>=m.width-1||b.maxY>=m.height-1)return null;
  const fx=m.focal,cx=m.width/2,cy=m.height/2,dims=b.dims,halfW=dims.w/2,halfL=dims.l/2,drop=m.h-dims.sill;
  const slope=(u,v)=>(u-cx)/(fx*m.cp-(v-cy)*m.sp);
  const left=slope(b.minX,bottom[0]+1),right=slope(b.maxX+1,bottom[b.w-1]+1);
  const samples=[];
  const stride=Math.max(1,Math.floor(b.w/20));
  for(let i=1;i<b.w-1;i+=stride)samples.push([b.minX+i+.5,bottom[i]+1]);
  const scores=new Float64Array(BOX_ANGLES),x=new Float64Array(BOX_ANGLES),f=new Float64Array(BOX_ANGLES);
  for(let a=0;a<BOX_ANGLES;a++){
    const angle=a*Math.PI/BOX_ANGLES-m.yaw*RAD,s=Math.sin(angle),c=Math.cos(angle);
    const span=t=>halfW*Math.abs(c+t*s)+halfL*Math.abs(s-t*c);
    // Both outer image rays are tangents to the horizontal rectangle.
    const depth=(span(left)+span(right))/(right-left),lateral=depth*left+span(left);
    // Centre of the fitted footprint in ego axes.
    x[a]=m.x+lateral*m.cy+depth*m.sy;f[a]=m.f+depth*m.cy-lateral*m.sy;
    const corners=[];
    for(const [w,l] of [[-halfW,-halfL],[halfW,-halfL],[halfW,halfL],[-halfW,halfL]]){
      const f=depth-w*s+l*c,z=f*m.cp+drop*m.sp;
      corners.push([cx+fx*(lateral+w*c+l*s)/z,cy+fx*(drop*m.cp-f*m.sp)/z]);
    }
    let loss=0;
    for(const [u,v] of samples){
      let base=-Infinity;
      for(let j=0;j<4;j++){
        const p=corners[j],q=corners[(j+1)%4];
        if((u-p[0])*(u-q[0])>0||Math.abs(q[0]-p[0])<1e-6)continue;
        base=Math.max(base,p[1]+(q[1]-p[1])*(u-p[0])/(q[0]-p[0]));
      }
      // Wheels can hide the painted sill, leaving the observed edge higher.
      const error=base-v;
      loss+=error>0?Math.min(error,Math.max(3,b.h*.18)):Math.min(-error,Math.max(6,b.h*.6));
    }
    scores[a]=loss/samples.length;
  }
  return {scores,x,f,weight:b.w};
}
function observedCarAxis(views){
  if(!views.length)return null;
  const scores=new Float64Array(BOX_ANGLES);
  for(const view of views)for(let a=0;a<BOX_ANGLES;a++)scores[a]+=view.scores[a];
  let best=0;
  for(let a=1;a<BOX_ANGLES;a++)if(scores[a]<scores[best])best=a;
  if(scores[best]/views.length>3)return null;
  // A subpixel tie between substantially different orientations is unresolved.
  for(let d=10;d<=BOX_ANGLES-10;d++){
    if(scores[(best+d)%BOX_ANGLES]-scores[best]<.45*views.length)return null;
  }
  return best;
}
// The per-pixel loops also exist in Rust (kernel/src/lib.rs), compiled to WebAssembly and
// embedded by pack.py as KERNEL_WASM. loadKernel() must finish before a perception is made
// for it to be used; without it the JavaScript loops below do the same work.
let kernel=null,kernelFloor;
function loadKernel(){
  if(typeof KERNEL_WASM!=='string'||typeof WebAssembly!=='object')return Promise.resolve(null);
  const bytes=Uint8Array.from(atob(KERNEL_WASM),c=>c.charCodeAt(0));
  return WebAssembly.instantiate(bytes,{}).then(made=>{kernel=made.instance.exports;return kernel;}).catch(()=>null);
}
const MOST_REGIONS=4096;
// Connected regions of object pixels. Pixels go to queue one region after another; regions
// receives nine numbers each: id, first place in the queue, count, least and greatest column,
// least and greatest row, sum of columns, sum of rows.
function floodRegions(labels,FW,FH,seen,queue,regions){
  const N=FW*FH;seen.fill(0);let count=0,base=0;
  for(let i=0;i<N&&count<MOST_REGIONS;i++){
    const sample=labels[i];if(sample<PX.car||sample===PX.foliage||seen[i])continue;
    let head=base,tail=base+1,minX=FW,maxX=0,minY=FH,maxY=0,sx=0,sy=0;
    queue[base]=i;seen[i]=1;
    while(head<tail){
      const p=queue[head++],x=p%FW,y=(p/FW)|0;
      if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y;sx+=x;sy+=y;
      let n;
      if(x>0&&!seen[n=p-1]&&labels[n]===sample){seen[n]=1;queue[tail++]=n;}
      if(x<FW-1&&!seen[n=p+1]&&labels[n]===sample){seen[n]=1;queue[tail++]=n;}
      if(y>0&&!seen[n=p-FW]&&labels[n]===sample){seen[n]=1;queue[tail++]=n;}
      if(y<FH-1&&!seen[n=p+FW]&&labels[n]===sample){seen[n]=1;queue[tail++]=n;}
    }
    regions.set([sample,base,tail-base,minX,maxX,minY,maxY,sx,sy],count++*9);base=tail;
  }
  return count;
}
function components(labels,workspace,slot,m){
  const FW=m.width,FH=m.height,N=labels.length;
  function hasCrown(left,right,top,bottom){
    const w=right-left+1,h=bottom-top+1;
    if(h<2||h<w*.75)return false;
    const range=Math.ceil(Math.max(3,w*2)),rise=Math.ceil(Math.max(3,h*.63));
    const x0=Math.max(0,left-range),x1=Math.min(FW-1,right+range);
    const y0=Math.max(0,top-rise),y1=Math.min(FH-1,top+Math.floor(h*.20));
    let green=0,count=0;
    for(let y=y0;y<=y1;y+=Math.max(1,Math.floor(rise/9)))for(let x=x0;x<=x1;x+=Math.max(1,Math.floor(range/7))){
      count++;if(labels[y*FW+x]===PX.foliage)green++;
    }
    return green>=2&&green>count*.15;
  }
  // The first ground pixel under the legs tells which surface a pedestrian stands on.
  // null means a vehicle, a tree or another person covers the feet.
  function onSidewalk(b){
    const u=Math.round(b.u),end=Math.min(FH-1,b.maxY+Math.ceil(b.h*2.5)+2);
    for(let y=b.maxY+1;y<=end;y++){
      const ground=labels[y*FW+u];
      if(ground>=PX.road&&ground<=PX.walk)return ground===PX.walk;
      if(ground>=PX.car)return null;
    }
    return null;
  }
  const {queue,regions}=workspace,found=workspace.flood(labels,slot),detections=[];
  for(let c=0;c<found;c++){
    const o=c*9,sample=regions[o],start=regions[o+1],tail=regions[o+2];
    const minX=regions[o+3],maxX=regions[o+4],minY=regions[o+5],maxY=regions[o+6],sx=regions[o+7],sy=regions[o+8];
    const cls=sample>=PERSON_ID?PX.person:sample>=CAR_ID?PX.car:sample;
    const light=isSignal(cls),w=maxX-minX+1,h=maxY-minY+1;
    if(light){if(tail<2 || w>h*2.2 || h>w*2.6)continue;}
    else if(cls===PX.tree){if(tail<3||!hasCrown(minX,maxX,minY,maxY))continue;}
    else if(tail<(cls===PX.car?8:4)||h<2||w<2)continue;
    const b={cls,slot,minX,maxX,minY,maxY,w,h,area:tail,u:sx/tail,v:sy/tail};
    if(cls===PX.person)b.paint=sample;
    if(cls===PX.car){
      b.paint=sample;
      b.bottom=new Int16Array(w);
      for(let k=start;k<start+tail;k++){
        const pixel=queue[k],col=pixel%FW-minX;
        b.bottom[col]=Math.max(b.bottom[col],Math.floor(pixel/FW));
      }
    }
    detections.push(b);
  }
  // A pole or tree trunk in front of a car cuts its paint into two pieces. Join pieces of one
  // paint that sit side by side across a narrow gap, so the car is measured once at full width.
  const gap=Math.max(2,Math.round(FW/64));
  const paints=detections.filter(b=>b.cls===PX.car).sort((a,b)=>a.minX-b.minX);
  for(let i=0;i<paints.length;i++){
    const a=paints[i];if(a.joined)continue;
    for(let j=i+1;j<paints.length;j++){
      const b=paints[j];
      if(b.joined||b.paint!==a.paint)continue;
      if(b.minX-a.maxX-1>gap)break;
      const overlap=Math.min(a.maxY,b.maxY)-Math.max(a.minY,b.minY)+1;
      if(b.minX<=a.maxX||overlap<Math.min(a.h,b.h)*.5)continue;
      const maxX=Math.max(a.maxX,b.maxX),bottom=new Int16Array(maxX-a.minX+1);
      bottom.set(a.bottom);bottom.set(b.bottom,b.minX-a.minX);
      const from=a.w-1,to=b.minX-a.minX;
      for(let k=from+1;k<to;k++)bottom[k]=Math.round(bottom[from]+(bottom[to]-bottom[from])*(k-from)/(to-from));
      const area=a.area+b.area;
      a.u=(a.u*a.area+b.u*b.area)/area;a.v=(a.v*a.area+b.v*b.area)/area;a.area=area;
      a.maxX=maxX;a.minY=Math.min(a.minY,b.minY);a.maxY=Math.max(a.maxY,b.maxY);
      a.w=maxX-a.minX+1;a.h=a.maxY-a.minY+1;a.bottom=bottom;b.joined=true;
    }
  }
  // Another vehicle or a pedestrian touching the side of a car hides part of it. The visible
  // width is then too short to fit a footprint against.
  for(const b of paints){
    if(b.joined)continue;
    let covered=0;
    for(const x of [b.minX-1,b.maxX+1]){
      if(x<0||x>=FW)continue;
      for(let y=b.minY;y<=b.maxY;y++){
        const other=labels[y*FW+x];
        if(other===PX.person||other===PX.car||other>=12)covered++;
      }
    }
    b.clipped=covered>=Math.max(2,b.h*.25);
  }
  // Windows separate the body and roof. Retain the lower connected body when
  // a smaller upper paint region has the same image footprint.
  const boxes=detections.filter(a=>{
    if(a.cls!==PX.car)return true;
    if(a.joined)return false;
    const body=detections.find(b=>b!==a&&b.cls===PX.car&&!b.joined&&b.paint===a.paint&&b.area>a.area*1.6&&
      b.maxY>a.maxY&&b.minY-a.maxY<Math.max(3,b.h)&&a.u>=b.minX-1&&a.u<=b.maxX+1);
    if(body)body.roofY=Math.min(body.roofY??body.minY,a.minY);
    return !body;
  });
  for(const b of boxes){
    if(b.cls===PX.car){
      b.dims=VEHICLES[vehicleOf(b.paint).type];
      // The sill is where paint meets the road seen under the car. A column whose paint ends
      // on a tyre, or on something standing in front of the car, says nothing about the sill.
      b.grounded=new Uint8Array(b.w);
      let hidden=0;
      for(let i=0;i<b.w;i++){
        const y=b.bottom[i]+1;if(y>=FH)continue;
        const under=labels[y*FW+b.minX+i];
        if(under>=PX.road&&under<=PX.walk)b.grounded[i]=1;
        else if(under===PX.person||under===PX.car||under>=12)hidden++;
      }
      // Paint that rests on another vehicle or a pedestrian is a fragment seen past them.
      let open=0;for(let i=0;i<b.w;i++)open+=b.grounded[i];
      if(hidden>b.w*.5||open<b.w*.2){delete b.bottom;continue;}
    }
    if(isSignal(b.cls)){
      // Signal height is fixed in this test city. Back-project the observed lamp pixel.
      const lampHeight=4.9+.42-(b.cls-PX.red)*.42;
      const down=(b.v+.5-FH/2)/m.focal,drop=down*m.cp+m.sp;
      if(drop>=-.015)continue;
      const q=(m.h-lampHeight)/drop,side=(b.u+.5-FW/2)/m.focal*q,f=(m.cp-down*m.sp)*q;
      if(q>0&&q<58){b.point={x:m.x+side*m.cy+f*m.sy,f:m.f+f*m.cy-side*m.sy};b.level=lampHeight;}
    }else{
      if(b.maxY>=FH-1||b.minX<=0||b.maxX>=FW-1){
        // A car cut by the image border is usually the closest one. Its full outline is
        // unknown, but each visible column of the sill still marks a point on the ground.
        if(b.cls===PX.car&&b.w>=6){
          const sill=[],stride=Math.max(1,Math.floor(b.w/24));
          for(let i=0;i<b.w;i+=stride){
            const x=b.minX+i;if(x<=0||x>=FW-1||!b.grounded[i])continue;
            const p=cameraHit(m,x,b.bottom[i]+.5,b.dims.sill);if(p)sill.push(p);
          }
          if(sill.length>=4)b.sill=sill;
        }
        delete b.bottom;continue;
      }
      // The silhouette ends on the boundary between two pixel rows, half a row past the last centre.
      const car=b.cls===PX.car,shift=car?(b.dims.w+b.dims.l)/5:b.cls===PX.tree?.18:.13;
      const locate=(height,row)=>{
        const p=cameraHit(m,(b.minX+b.maxX)/2,row,height);if(!p)return null;
        const dx=p.x-m.x,df=p.f-m.f,range=Math.max(.01,Math.hypot(dx,df));
        return {x:p.x+dx/range*shift,f:p.f+df/range*shift,dx,df,height};
      };
      // A coat spans 0.69 m to 1.40 m above the ground. Range from the edge farther from the
      // camera's own height: the other edge lies near the horizon, where one row is metres.
      const standing=lift=>Math.abs(m.h-1.40-lift)>Math.abs(m.h-.69-lift)?(b.minY<=0?null:locate(1.40+lift,b.minY-.5)):locate(.69+lift,b.maxY+.5);
      let hit;
      if(b.cls===PX.person){
        b.onWalk=onSidewalk(b);
        hit=standing(b.onWalk===false?0:KERB);
        // Feet hidden behind something: keep the road-level reading too and let the fused
        // ground map decide between the two.
        if(hit&&b.onWalk===null){const low=standing(0);if(low)b.other={x:low.x,f:low.f};}
      }else hit=locate(b.cls===PX.tree?.085:b.dims.sill,b.maxY+.5);
      if(!hit)continue;
      const dx=hit.dx,df=hit.df;
      b.point={x:hit.x,f:hit.f};b.level=hit.height;
      if(b.cls===PX.car){
        b.axisScores=carAxisScores(b,m);
        delete b.bottom;
        const frontDepth=dx*m.sy+df*m.cy;
        const row=(depth,drop)=>Math.round(FH/2+m.focal*(drop*m.cp-depth*m.sp)/(depth*m.cp+drop*m.sp));
        b.roofY=Math.max(0,Math.min(b.minY,b.roofY??row(frontDepth+shift,m.h-b.dims.height)));
        b.tyreY=Math.min(FH-1,Math.max(b.maxY,row(frontDepth,m.h)));
      }else b.heading=Math.atan2(dx,df);
    }
  }
  return boxes;
}
// Place the vehicle's footprint on sill points gathered from cameras that each saw
// only part of a car. The points lie on the sides facing the ego vehicle at the origin.
function fitFootprint(points,dims){
  const n=points.length,us=new Float64Array(n),vs=new Float64Array(n),fits=[];
  const at=(sorted,t)=>sorted[Math.min(n-1,Math.floor(n*t))];
  for(let a=0;a<BOX_ANGLES;a++){
    const angle=a*Math.PI/BOX_ANGLES,s=Math.sin(angle),c=Math.cos(angle);
    for(let i=0;i<n;i++){us[i]=points[i].x*c-points[i].f*s;vs[i]=points[i].x*s+points[i].f*c;}
    const su=Float64Array.from(us).sort(),sv=Float64Array.from(vs).sort();
    // Wheels hide the sill and throw some points inward, so the sides come from trimmed ranks.
    const uLo=at(su,.08),uHi=at(su,.92),vLo=at(sv,.04),vHi=at(sv,.96);
    const uEdge=Math.abs(uLo)<Math.abs(uHi)?uLo:uHi,vEdge=Math.abs(vLo)<Math.abs(vHi)?vLo:vHi;
    let cost=0,end=0;
    for(let i=0;i<n;i++){
      const du=Math.abs(us[i]-uEdge),dv=Math.abs(vs[i]-vEdge);
      cost+=Math.min(du,dv,.5);if(dv<.15&&du>.3)end++;
    }
    cost=cost/n+Math.max(0,vHi-vLo-dims.l-.4)+Math.max(0,uHi-uLo-dims.w-.5)*.5;
    const across=uLo<0&&uHi>0&&uHi-uLo>dims.w*.66?(uLo+uHi)/2:uEdge+Math.sign(uEdge)*dims.w/2;
    const along=vHi-vLo>dims.l*.85?(vLo+vHi)/2:end>=3?vEdge+Math.sign(vEdge)*dims.l/2:(vLo+vHi)/2;
    fits.push({cost,x:across*c+along*s,f:along*c-across*s,length:vHi-vLo});
  }
  let best=0;
  for(let a=1;a<BOX_ANGLES;a++)if(fits[a].cost<fits[best].cost)best=a;
  // Only a run longer than a car is wide proves which way the long side lies.
  let resolved=fits[best].cost<.2&&fits[best].length>dims.w+.6;
  for(let d=10;d<=BOX_ANGLES-10&&resolved;d++)if(fits[(best+d)%BOX_ANGLES].cost-fits[best].cost<.04)resolved=false;
  if(resolved)return {x:fits[best].x,f:fits[best].f,heading:best*Math.PI/BOX_ANGLES};
  // Axis unknown: put the centre one metre behind the visible points.
  let x=0,f=0;for(const p of points){x+=p.x/n;f+=p.f/n;}
  const range=Math.max(.01,Math.hypot(x,f));
  return {x:x+x/range,f:f+f/range,heading:null};
}
const PARTIAL_RANGE=14;
const MAP_W=486, MAP_H=600, STEP=.16, MAP_REAR=27;
// slack: how many pixels the sightings may have been shifted by measurement error put in on purpose.
function matchDistance(obj,b,m,slack=0){
  const FW=m.width,FH=m.height,dx=b.point.x-m.x,df=b.point.f-m.f;
  const range=Math.max(.15,Math.hypot(dx,df)),rx=dx/range,rf=df/range;
  const ex=obj.x-b.point.x,ef=obj.f-b.point.f;
  const side=Math.abs(ex*rf-ef*rx),along=Math.abs(ex*rx+ef*rf);
  const lamp=isSignal(b.cls),person=b.cls===PX.person,tree=b.cls===PX.tree;
  const lateralRadius=person ? .48 : (lamp || tree ? .70 : 1.60);
  const lateral=lateralRadius+(1+slack)*range/m.focal;
  const height=person?.68:lamp?4.9:tree?.085:.28;
  // One pixel of vertical quantization leads to metres of longitudinal error near the horizon.
  const depthError=range*range/(m.focal*Math.max(.35,Math.abs(m.h-height)));
  const longitudinal=(person?.60:lamp?1.2:2.0)+Math.min(6.2,depthError*1.4)+Math.min(12,depthError*slack);
  if(side>lateral || along>longitudinal)return Infinity;
  // The existing estimate must also land within the new visible image footprint.
  const x=obj.x-m.x,f=obj.f-m.f,forward=x*m.sy+f*m.cy;
  const drop=m.h-(person?1.04:lamp?4.9+.42-(b.cls-PX.red)*.42:tree?.68:.63);
  const depth=forward*m.cp+drop*m.sp;
  if(depth<=0)return Infinity;
  const u=FW/2+m.focal*(x*m.cy-f*m.sy)/depth;
  const v=FH/2+m.focal*(drop*m.cp-forward*m.sp)/depth;
  const pad=1+FW/176+slack;
  if(u<b.minX-pad || u>b.maxX+pad || v<b.minY-pad || v>b.maxY+pad)return Infinity;
  return side/lateral+along/longitudinal;
}
// sheet: the atlas the label pictures are read back into (width, height, pictures per row), if any.
function createPerception(FW,FH,mounts,sheet=null){
  const N=FW*FH;
  let maps=mounts.map(()=>new Uint8Array(N));
  const work={seen:new Uint8Array(N),queue:new Int32Array(N),regions:new Int32Array(MOST_REGIONS*9)};
  work.flood=labels=>floodRegions(labels,FW,FH,work.seen,work.queue,work.regions);
  // Precompute the projection of each ground cell into all cameras. This contains
  // mounting geometry only and remains valid at every intersection and heading.
  const indices=new Int32Array(MAP_W*MAP_H*8);indices.fill(-1);
  for(let j=0;j<MAP_H;j++)for(let i=0;i<MAP_W;i++){
    const x=(i+.5-MAP_W/2)*STEP,f=(j+.5)*STEP-MAP_REAR;
    const views=[];
    mounts.forEach((m,k)=>{
      const dx=x-m.x,df=f-m.f,forward=dx*m.sy+df*m.cy,depth=forward*m.cp+m.h*m.sp;
      if(depth<=.1 || Math.hypot(df,dx)>55)return;
      const u=Math.floor(FW/2+m.focal*(dx*m.cy-df*m.sy)/depth);
      const v=Math.floor(FH/2+m.focal*(m.h*m.cp-forward*m.sp)/depth);
      if(u>=0&&u<FW&&v>=0&&v<FH)views.push({k,p:v*FW+u,score:m.focal/depth*(1-.4*Math.abs(2*u/FW-1))});
    });
    views.sort((a,b)=>b.score-a.score);
    views.forEach((v,k)=>{indices[(j*MAP_W+i)*8+k]=v.k*N+v.p;});
  }
  let surface=new Uint8Array(MAP_W*MAP_H);
  // Which camera pixel each ground cell was read from, or -1.
  let source=new Int32Array(MAP_W*MAP_H);
  let sort=(i,bytes)=>classify(bytes,maps[i]),atlas=null;
  let lay=enabled=>{
    surface.fill(0);source.fill(-1);
    for(let i=0;i<surface.length;i++)for(let j=i*8;j<i*8+8;j++){
      const idx=indices[j];if(idx<0)break;
      const k=(idx/N)|0;if(!enabled[k])continue;
      const value=maps[k][idx%N];if(value>=1 && value<=4){surface[i]=value;source[i]=idx;break;}
    }
  };
  if(kernel){
    // The same three loops in WebAssembly. Everything they touch lives in the module's memory,
    // laid out once here so that the views below stay valid.
    // Blocks of an earlier perception are given back; whatever was laid out before the first one stays.
    const cells=MAP_W*MAP_H,K=mounts.length;
    if(kernelFloor===undefined)kernelFloor=kernel.mark();else kernel.release(kernelFloor);
    const at={rgba:kernel.alloc(N*4),lut:kernel.alloc(lut.length),maps:kernel.alloc(N*K),seen:kernel.alloc(N),queue:kernel.alloc(N*4),
      regions:kernel.alloc(MOST_REGIONS*36),indices:kernel.alloc(cells*32),surface:kernel.alloc(cells),source:kernel.alloc(cells*4),enabled:kernel.alloc(K)};
    const sheetAt=sheet&&kernel.classify_part?kernel.alloc(sheet.width*sheet.height*4):0;
    if(Object.values(at).every(Boolean)){
      const memory=kernel.memory.buffer,rgba=new Uint8Array(memory,at.rgba,N*4),on=new Uint8Array(memory,at.enabled,K);
      new Uint8Array(memory,at.lut,lut.length).set(lut);new Int32Array(memory,at.indices,cells*8).set(indices);
      maps=mounts.map((_,i)=>new Uint8Array(memory,at.maps+i*N,N));
      work.queue=new Int32Array(memory,at.queue,N);work.regions=new Int32Array(memory,at.regions,MOST_REGIONS*9);
      work.flood=(labels,slot)=>kernel.flood(at.maps+slot*N,FW,FH,at.seen,at.queue,at.regions,MOST_REGIONS);
      surface=new Uint8Array(memory,at.surface,cells);source=new Int32Array(memory,at.source,cells);
      if(sheetAt)atlas=new Uint8Array(memory,sheetAt,sheet.width*sheet.height*4);
      // Pictures that are the ones just read into the atlas are sorted where they lie; any others are copied in.
      sort=(i,bytes,held)=>{
        if(held)kernel.classify_part(sheetAt,sheet.width,i%sheet.columns*FW,Math.floor(i/sheet.columns)*FH,FW,FH,at.lut,at.maps+i*N);
        else{rgba.set(bytes);kernel.classify(at.rgba,N,at.lut,at.maps+i*N);}
      };
      lay=enabled=>{for(let k=0;k<K;k++)on[k]=enabled[k]?1:0;kernel.ground(at.indices,cells,at.maps,N,K,at.enabled,at.surface,at.source);};
    }
  }
  const walls=mounts.map(()=>[]);
  // Car axes seen in recent scans, kept in a frame that does not turn with the ego vehicle.
  // Only the axis is remembered: positions and the set of objects always come from this scan.
  let tracks=[];
  const HOLD=15,JUMP=30*RAD;
  const axisGap=(a,b)=>{const d=Math.abs(a-b)%Math.PI;return Math.min(d,Math.PI-d);};
  // Measurement error, switched on to see what it does: each sighting is placed as if its
  // outline lay a few pixels away from where it does. noise is the usual size of that shift,
  // in pixels of a picture 640 wide. A pixel covers more ground the farther away it looks,
  // so the same shift moves a far object much more than a near one.
  let noise=0,scan=0,seed=1;
  // The shifts are drawn afresh for each scan, but a scene that stands still (paused) keeps
  // the ones it has, so that looking at it again does not move anything.
  const chance=()=>{seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};
  const bell=()=>Math.sqrt(-2*Math.log(1-chance()))*Math.cos(2*Math.PI*chance());
  function displace(b,m){
    // level: the height the sighting was ranged at, which is where a pixel of error acts.
    const p=b.point||b.sill[0],z=b.level??(b.sill?b.dims.sill:0),size=noise*FW/640;
    const dx=p.x-m.x,df=p.f-m.f,forward=dx*m.sy+df*m.cy,depth=forward*m.cp+(m.h-z)*m.sp;
    if(depth<=.1)return;
    const u=FW/2+m.focal*(dx*m.cy-df*m.sy)/depth-.5,v=FH/2+m.focal*((m.h-z)*m.cp-forward*m.sp)/depth-.5;
    const q=cameraHit(m,u+bell()*size,v+bell()*size,z);
    // Near the horizon one pixel is tens of metres: the shift is held to 12 m. A shift that
    // leaves the ground altogether (past the horizon) counts as the full 12 m, straight away from the camera.
    const range=Math.max(.01,Math.hypot(dx,df));
    let mx=q?q.x-p.x:dx/range*12,mf=q?q.f-p.f:df/range*12;const far=Math.hypot(mx,mf);if(far>12){mx*=12/far;mf*=12/far;}
    const move=at=>{at.x+=mx;at.f+=mf;};
    if(b.point)move(b.point);if(b.other)move(b.other);if(b.sill)b.sill.forEach(move);
    if(b.axisScores)for(let k=0;k<b.axisScores.x.length;k++){b.axisScores.x[k]+=mx;b.axisScores.f[k]+=mf;}
  }
  function analyse(images,enabled,yaw=0){
    const held=!!atlas&&images===analyse.held;
    const boxes=mounts.map((m,i)=>{
      if(!enabled[i]){walls[i].length=0;return [];}
      sort(i,images[i].data,held);findWalls(images[i].data,maps[i],m,walls[i]);return components(maps[i],work,i,m);
    });
    if(!analyse.still)scan++;seed=scan*2654435761|0;
    if(noise>0)boxes.forEach((list,i)=>{for(const b of list)if(b.point||b.sill)displace(b,mounts[i]);});
    lay(enabled);
    for(const b of boxes.flat())if(b.other){
      const at=p=>{const i=Math.floor(p.x/STEP+MAP_W/2),j=Math.floor((p.f+MAP_REAR)/STEP);return i<0||i>=MAP_W||j<0||j>=MAP_H?0:surface[j*MAP_W+i];};
      const low=at(b.other);
      if(low>=PX.road&&low<=PX.yellow&&at(b.point)!==PX.walk)b.point=b.other;
      delete b.other;
    }
    // Fuse observations from distinct cameras in this capture only. One view
    // cannot vote twice for an object, and a vanished object leaves no old mesh.
    const objects=[];
    const points=boxes.flat().filter(b=>b.point).sort((a,b)=>b.area-a.area);
    for(const b of points){
      const p=b.point;
      let best=null,bestD=Infinity;
      // An id names one vehicle or one pedestrian, so its sightings always belong together.
      if(b.paint)best=objects.find(o=>o.paint===b.paint)||null;
      else for(const o of objects){
        if(o.cls!==b.cls||o.slots.includes(b.slot))continue;
        const d=matchDistance(o,b,mounts[b.slot],noise*FW/640*3);if(d<bestD){best=o;bestD=d;}
      }
      const weight=Math.min(75,Math.sqrt(b.area))*(b.minX>3 && b.maxX<FW-4?1:.5);
      if(best){
        best.x=(best.x*best.weight+p.x*weight)/(best.weight+weight);
        best.f=(best.f*best.weight+p.f*weight)/(best.weight+weight);
        best.weight+=weight;if(!best.slots.includes(b.slot))best.slots.push(b.slot);
      }else{
        // sight: the largest view of the object, for drawing it the way that camera saw it.
        best={cls:b.cls,paint:b.paint,x:p.x,f:p.f,weight,heading:b.heading,slots:[b.slot],sight:b};
        if(b.cls===PX.car)best.axisViews=[];
        objects.push(best);
      }
      if(b.axisScores)best.axisViews.push(b.axisScores);
    }
    for(const car of objects)if(car.cls===PX.car){
      const views=car.axisViews,best=observedCarAxis(views);delete car.axisViews;
      car.heading=best===null?null:best*Math.PI/BOX_ANGLES;
      if(best===null)continue;
      // With the axis resolved, the footprint whose outer edges match the silhouette
      // locates the centre better than one ground pixel pushed back by a fixed amount.
      let total=0,x=0,f=0;
      for(const v of views){total+=v.weight;x+=v.x[best]*v.weight;f+=v.f[best]*v.weight;}
      if(Math.hypot(x/total-car.x,f/total-car.f)<4){car.x=x/total;car.f=f/total;}
    }
    const partial=[];
    for(const b of boxes.flat())if(b.sill){
      let x=0,f=0;for(const p of b.sill){x+=p.x/b.sill.length;f+=p.f/b.sill.length;}
      let group=partial.find(g=>g.paint===b.paint);
      if(!group){group={paint:b.paint,x,f,points:[],slots:[]};partial.push(group);}
      group.points.push(...b.sill);group.slots.push(b.slot);
      group.x=group.f=0;for(const p of group.points){group.x+=p.x/group.points.length;group.f+=p.f/group.points.length;}
    }
    for(const group of partial){
      // Far cars cut by the border give a few coarse points. Only nearby ones are placed.
      // A sliver in a single camera is too little to place a car.
      if(group.points.length<(group.slots.length>1?8:14)||Math.hypot(group.x,group.f)>PARTIAL_RANGE)continue;
      if(objects.some(o=>o.cls===PX.car&&o.paint===group.paint))continue;
      const fit=fitFootprint(group.points,VEHICLES[vehicleOf(group.paint).type]);
      objects.push({cls:PX.car,paint:group.paint,x:fit.x,f:fit.f,weight:0,heading:fit.heading,slots:group.slots,partial:true});
    }
    const next=[];
    for(const car of objects)if(car.cls===PX.car){
      let track=null,near=3;
      for(const t of tracks){
        if(t.used||t.paint!==car.paint)continue;
        const d=Math.hypot(t.x-car.x,t.f-car.f);if(d<near){near=d;track=t;}
      }
      const seen=car.heading===null?null:car.heading+yaw;
      // hits counts the scans that agreed on the axis. One unconfirmed reading is never held.
      if(!track)track={paint:car.paint,axis:seen,hits:seen===null?0:1,pending:null,votes:0,age:0};
      else if(seen===null){if(track.hits<2||++track.age>HOLD){track.axis=null;track.hits=0;}}
      else if(track.axis===null||track.hits<2&&axisGap(seen,track.axis)>JUMP){track.axis=seen;track.hits=1;track.age=0;}
      else if(axisGap(seen,track.axis)<=JUMP){track.axis=seen;track.hits++;track.age=0;track.votes=0;}
      else{
        // A car does not swing round between two scans. Accept a contradicting axis
        // only once three scans in a row agree on it.
        track.votes=track.pending!==null&&axisGap(seen,track.pending)<=JUMP/2?track.votes+1:1;track.pending=seen;
        if(track.votes>=3||++track.age>HOLD){track.axis=seen;track.hits=1;track.age=0;track.votes=0;}
      }
      track.used=true;track.x=car.x;track.f=car.f;next.push(track);
      car.heading=track.axis===null?null:((track.axis-yaw)%Math.PI+Math.PI)%Math.PI;
    }
    for(const t of next)t.used=false;
    tracks=next;
    return {surface,source,walls,boxes,objects};
  }
  analyse.forget=()=>{tracks=[];};
  analyse.atlas=atlas;analyse.held=null;analyse.still=false;
  analyse.setNoise=pixels=>{noise=Math.max(0,Number(pixels)||0);};
  return analyse;
}
