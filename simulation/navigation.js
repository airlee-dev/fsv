'use strict';
function createNavigation(host){
  const renderer=displayRenderer(host),scene=new THREE.Scene();
  renderer.setPixelRatio(Math.min(3,Math.max(2,window.devicePixelRatio||1)));
  scene.background=new THREE.Color('#162631');scene.fog=new THREE.FogExp2('#162631',.013);
  const camera=new THREE.PerspectiveCamera(53,1,.1,180);
  const overhead=new THREE.OrthographicCamera(-30,30,33,-33,.1,160);
  let top=false;
  // What the view draws beyond the bare measurements. All on to begin with.
  const options={pixels:true,memory:true,walls:true,boxes:true,blink:true};
  function resize(){
    renderInto(host,renderer,camera);
    const pixels=document.getElementById('navPixels');
    if(pixels)pixels.textContent=renderer.domElement.width+' × '+renderer.domElement.height;
    const a=host.clientWidth/Math.max(1,host.clientHeight);
    const h=Math.max(28,17/a);overhead.left=-h*a;overhead.right=h*a;overhead.top=h;overhead.bottom=-h;
    overhead.position.set(0,80,-9);overhead.up.set(0,0,-1);overhead.lookAt(0,0,-9);overhead.updateProjectionMatrix();
    aim();
  }
  // The 3D view can be turned round the car by dragging: sideways turns it, up and down tilts it.
  // A double click puts it back behind the car.
  const BEHIND={turn:0,tilt:Math.atan2(7.5,11.6)},REACH=Math.hypot(7.5,11.6),orbit={...BEHIND};
  function aim(){
    const sin=Math.sin(orbit.turn),cos=Math.cos(orbit.turn),flat=REACH*Math.cos(orbit.tilt);
    camera.position.set(flat*sin,REACH*Math.sin(orbit.tilt),flat*cos);
    // Looking at a point past the car, on the far side from the camera, keeps the car low in the picture.
    camera.lookAt(-12*sin,.2,-12*cos);
  }
  {
    const pad=renderer.domElement;let held=null;
    pad.style.cursor='grab';pad.style.touchAction='pan-y';
    if(typeof L==='function')pad.title=L('끌어서 돌리기 · 두 번 눌러 처음으로');
    pad.addEventListener('pointerdown',e=>{if(top||e.button)return;held={x:e.clientX,y:e.clientY};pad.setPointerCapture(e.pointerId);pad.style.cursor='grabbing';});
    pad.addEventListener('pointermove',e=>{
      if(!held)return;
      orbit.turn-=(e.clientX-held.x)*.008;
      orbit.tilt=Math.min(1.45,Math.max(.12,orbit.tilt+(e.clientY-held.y)*.006));
      held={x:e.clientX,y:e.clientY};aim();
    });
    const let_go=()=>{held=null;pad.style.cursor='grab';};
    pad.addEventListener('pointerup',let_go);pad.addEventListener('pointercancel',let_go);
    pad.addEventListener('dblclick',()=>{Object.assign(orbit,BEHIND);aim();});
  }
  new ResizeObserver(resize).observe(host);resize();
  const pix=new Uint8Array(MAP_W*MAP_H*4),texture=new THREE.DataTexture(pix,MAP_W,MAP_H);
  texture.colorSpace=THREE.SRGBColorSpace;texture.magFilter=THREE.LinearFilter;texture.minFilter=THREE.LinearFilter;
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(MAP_W*STEP,MAP_H*STEP),new THREE.MeshBasicMaterial({map:texture,toneMapped:false}));
  ground.rotation.x=-Math.PI/2;ground.position.z=MAP_REAR-MAP_H*STEP/2;scene.add(ground);
  const palette=[[24,40,50],[64,85,97],[199,228,221],[236,190,101],[82,107,109]];
  // Ground the cameras saw earlier is remembered in street coordinates and shown, darker, where
  // no camera sees the ground now. The town does not change, so the memory is never cleared.
  const TOWN={across:1100,down:1100,left:-110,top:-110,grain:.2},BACK=palette[0][0]<<16|palette[0][1]<<8|palette[0][2];
  let memory=null,recall=null;
  function remembering(){
    if(recall)return recall;
    const bytes=TOWN.across*TOWN.down*4;
    // Float32 arithmetic, as in the Rust kernel, so that both give the same picture.
    const f=Math.fround;
    if(typeof kernel==='object'&&kernel&&kernel.recall){
      const at={pix:kernel.alloc(pix.length),memory:kernel.alloc(bytes)};
      if(at.pix&&at.memory){
        new Uint8Array(kernel.memory.buffer,at.memory,bytes).fill(0);
        return recall=(pose,fill)=>{
          const view=new Uint8Array(kernel.memory.buffer,at.pix,pix.length);view.set(pix);
          kernel.recall(at.pix,MAP_W,MAP_H,STEP,MAP_REAR,pose.x,pose.z,Math.sin(pose.yaw),Math.cos(pose.yaw),at.memory,TOWN.across,TOWN.down,TOWN.left,TOWN.top,TOWN.grain,BACK,fill?1:0);
          pix.set(new Uint8Array(kernel.memory.buffer,at.pix,pix.length));
        };
      }
    }
    memory=new Uint8Array(bytes);
    return recall=(pose,fill)=>{
      const step=f(STEP),rear=f(MAP_REAR),x=f(pose.x),z=f(pose.z),sin=f(Math.sin(pose.yaw)),cos=f(Math.cos(pose.yaw)),left=f(TOWN.left),top=f(TOWN.top),grain=f(TOWN.grain);
      for(let j=0;j<MAP_H;j++){
        const ahead=f(f(f(j+.5)*step)-rear);
        for(let i=0;i<MAP_W;i++){
          const side=f(f(i+.5-MAP_W*.5)*step);
          const mx=f(f(f(f(x+f(side*cos))+f(ahead*sin))-left)/grain),mz=f(f(f(f(z+f(side*sin))-f(ahead*cos))-top)/grain);
          const p=(j*MAP_W+i)*4,inside=mx>=0&&mz>=0&&Math.trunc(mx)<TOWN.across&&Math.trunc(mz)<TOWN.down;
          const q=inside?(Math.trunc(mz)*TOWN.across+Math.trunc(mx))*4:0;
          if(pix[p+3]){if(inside){memory[q]=pix[p];memory[q+1]=pix[p+1];memory[q+2]=pix[p+2];memory[q+3]=255;}}
          else if(!fill)continue;
          else if(inside&&memory[q+3]){pix[p]=memory[q]*11>>4;pix[p+1]=memory[q+1]*11>>4;pix[p+2]=memory[q+2]*11>>4;}
          else{pix[p]=BACK>>16;pix[p+1]=BACK>>8&255;pix[p+2]=BACK&255;}
          pix[p+3]=255;
        }
      }
    };
  }
  // Laid out now, before any perception takes its own blocks from the kernel: memory that
  // grows later would otherwise cut those off.
  remembering();
  // The map is a drawing, not a camera view: plain light is enough for the car models.
  scene.add(new THREE.HemisphereLight('#eef4ff','#6b7078',1.5));
  const lamp=new THREE.DirectionalLight('#ffffff',1.6);lamp.position.set(-6,14,8);scene.add(lamp);
  const ego=vehicle('#d9d6cd','sedan');ego.position.y=.02;scene.add(ego);
  const grid=new THREE.GridHelper(140,28,0x526069,0x2a414c);grid.position.y=-.025;scene.add(grid);
  const box=new THREE.Group();box.name='frame';
  const shell=new THREE.Mesh(boxGeo,new THREE.MeshBasicMaterial({
    color:0x43cfe9,transparent:true,opacity:.17,depthWrite:false
  }));
  shell.position.y=.5;box.add(shell);
  const edges=new THREE.LineSegments(new THREE.EdgesGeometry(boxGeo),new THREE.LineBasicMaterial({color:0x79edff}));
  edges.position.y=.5;box.add(edges);
  const proto={};
  // People and trees are shown as the camera saw them: the pixels of the best view, cut out
  // along the label outline and stood up where the object was measured. The overhead map
  // cannot show an upright picture, so it keeps a plain model.
  const rgb=hex=>{const n=parseInt(hex.slice(1),16);return [n>>16,n>>8&255,n&255];};
  const LIMB_RGB=rgb(LIMB),POLE_RGB=rgb(HOUSING),TREE_RGB=[rgb(TREE_BARK),rgb(LEAF_LABEL)];
  function picturePlane(W,H,wide,tall,floor=-.1){
    const data=new Uint8Array(W*H*4),map=new THREE.DataTexture(data,W,H);
    map.colorSpace=THREE.SRGBColorSpace;map.magFilter=map.minFilter=THREE.LinearFilter;
    const geo=new THREE.PlaneGeometry(wide,tall);geo.translate(0,tall/2+floor,0);
    const picture=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({map,alphaTest:.45,side:THREE.DoubleSide,toneMapped:false}));
    return {picture,cut:{W,H,wide,tall,floor,data,map}};
  }
  function seenMarker(model,W,H,wide,tall,floor){
    const {picture,cut}=picturePlane(W,H,wide,tall,floor),marker=new THREE.Group();marker.add(model,picture);
    marker.userData={model,picture,cut};return marker;
  }
  const GROUND_RGB=[ROAD_COLOUR,MARK,MEDIAN,WALK].map(rgb);
  // Each cell of the upright picture is a point in space: on the plane through the object that
  // faces the camera, so far to the side and so high. The cell takes the colour the camera saw
  // at that point, and is kept only where the label picture says the object is.
  function cutOut(marker,obj,mounts,shot){
    const s=obj.sight,car=obj.cls===PX.car,person=obj.cls===PX.person,at=car||!s?obj:s.point;
    let slot=-1,best=.25;
    for(const k of car?obj.slots:[s.slot]){
      const q=mounts[k],dx=at.x-q.x,df=at.f-q.f,ahead=dx*q.sy+df*q.cy,facing=ahead/Math.max(.01,Math.hypot(dx,df));
      if(ahead>.8&&facing>best){best=facing;slot=k;}
    }
    if(slot<0)return false;
    const m=mounts[slot],{W,H,wide,tall,floor,data,map}=marker.userData.cut,FW=m.width,FH=m.height;
    const lab=shot.labels[slot].data,pic=shot.frames[slot].data;
    const keys=car?[rgb(CAR_LABELS[obj.paint-CAR_ID])]:person?[rgb(PERSON_LABELS[obj.paint-PERSON_ID]),LIMB_RGB]
      :obj.cls===PX.tree?TREE_RGB:[rgb(LIGHTS[obj.cls-PX.red]),POLE_RGB];
    const among=(list,p)=>{
      const r=lab[p],g=lab[p+1],b=lab[p+2];
      for(let i=0;i<list.length;i++){const k=list[i];if(r-k[0]<14&&k[0]-r<14&&g-k[1]<14&&k[1]-g<14&&b-k[2]<14&&k[2]-b<14)return true;}
      return false;
    };
    const dx=at.x-m.x,df=at.f-m.f,range=Math.hypot(dx,df),rx=df/range,rf=-dx/range;
    // Wheels and the shadow under a car have no label: the ground just below the paint is kept too.
    const under=car?Math.ceil(marker.userData.dims.sill*1.5*H/tall)+1:0;let any=0;
    // A car's picture stays inside its box: the upright picture passes through the middle of the
    // box, and is kept only as far to each side, and as high, as the box reaches.
    let reach=Infinity,roof=Infinity;
    if(car){
      const d=marker.userData.dims,known=Number.isFinite(obj.heading),h=known?obj.heading:0,square=Math.max(2.8,d.w+.5);
      const halfWide=(known?d.w+.14:square)/2,halfLong=(known?d.l+.1:square)/2,sin=Math.sin(h),cos=Math.cos(h);
      reach=Math.min(halfLong/Math.max(1e-6,Math.abs(rx*sin+rf*cos)),halfWide/Math.max(1e-6,Math.abs(rx*cos-rf*sin)));
      roof=d.height+.07;
    }
    for(let i=0;i<W;i++){
      const a=((i+.5)/W-.5)*wide;
      if(a>reach||-a>reach){for(let j=0;j<H;j++)data[(j*W+i)*4+3]=0;continue;}
      const px=at.x+rx*a-m.x,pf=at.f+rf*a-m.f,side=px*m.cy-pf*m.sy,ahead=px*m.sy+pf*m.cy;
      let carry=0;
      for(let j=H-1;j>=0;j--){
        const up=floor+(j+.5)/H*tall,drop=m.h-up,zc=ahead*m.cp+drop*m.sp,o=(j*W+i)*4;
        if(car&&(up<0||up>roof)){data[o+3]=0;carry=0;continue;}
        const u=zc>.2?Math.floor(FW/2+m.focal*side/zc):-1,v=zc>.2?Math.floor(FH/2+m.focal*(drop*m.cp-ahead*m.sp)/zc):-1;
        if(u<0||u>=FW||v<0||v>=FH){data[o]=data[o+1]=data[o+2]=data[o+3]=0;carry=0;continue;}
        const p=(v*FW+u)*4;data[o]=pic[p];data[o+1]=pic[p+1];data[o+2]=pic[p+2];
        // Arms have no label of their own: they lie within a pixel or two of the coat.
        if(among(keys,p)||person&&(u>0&&among(keys,p-4)||u<FW-1&&among(keys,p+4))){data[o+3]=255;carry=under;any++;}
        else if(carry>0&&among(GROUND_RGB,p)){data[o+3]=255;carry--;}
        else{data[o+3]=0;carry=0;}
      }
    }
    map.needsUpdate=true;
    marker.userData.picture.rotation.y=Math.atan2(m.x-obj.x,obj.f-m.f)-marker.rotation.y;
    return any>0;
  }
  // The camera that looks most squarely at an object, of those that saw it.
  function facingSlot(slots,at,mounts){
    let slot=-1,best=.25;
    for(const k of slots){
      const q=mounts[k],dx=at.x-q.x,df=at.f-q.f,ahead=dx*q.sy+df*q.cy,facing=ahead/Math.max(.01,Math.hypot(dx,df));
      if(ahead>.8&&facing>best){best=facing;slot=k;}
    }
    return slot;
  }
  // A car keeps its shape: the model stands where it was measured, and each point of its surface
  // that faces the camera takes the colour the camera saw there. Where the label picture shows
  // something else at that point, the model's own paint stays.
  const SEEN_VERTEX='vSeenAt=(modelMatrix*vec4(transformed,1.)).xyz;vSeenN=mat3(modelMatrix)*objectNormal;';
  const SEEN_FRAGMENT=`if(seenOn>.5){
    float px=vSeenAt.x-seenCam.x,pf=-vSeenAt.z-seenCam.z,drop=seenCam.y-vSeenAt.y;
    float side=px*seenTurn.y-pf*seenTurn.x,ahead=px*seenTurn.x+pf*seenTurn.y,zc=ahead*seenTurn.w+drop*seenTurn.z;
    if(zc>.2&&dot(vSeenN,vec3(-px,drop,pf))>0.){
      vec2 at=vec2(.5+seenLens.x*side/zc/seenLens.y,.5+seenLens.x*(drop*seenTurn.w-ahead*seenTurn.z)/zc/seenLens.z);
      if(at.x>0.&&at.x<1.&&at.y>0.&&at.y<1.){
        vec3 off=abs(texture2D(seenLabel,at).rgb-seenKey);
        if(max(off.r,max(off.g,off.b))<.055){
          vec3 c=texture2D(seenView,at).rgb;
          gl_FragColor.rgb=mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));
        }
      }
    }
  }`;
  function seenPatch(shader){
    Object.assign(shader.uniforms,this.seenUniforms);
    shader.vertexShader='varying vec3 vSeenAt;varying vec3 vSeenN;\n'+shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\n'+SEEN_VERTEX);
    shader.fragmentShader='uniform sampler2D seenView,seenLabel;uniform vec3 seenCam,seenLens,seenKey;uniform vec4 seenTurn;uniform float seenOn;varying vec3 vSeenAt;varying vec3 vSeenN;\n'
      +shader.fragmentShader.replace('#include <dithering_fragment>',SEEN_FRAGMENT+'\n#include <dithering_fragment>');
  }
  function seenSurface(body){
    const uniforms={seenView:{value:null},seenLabel:{value:null},seenCam:{value:new THREE.Vector3()},seenLens:{value:new THREE.Vector3(1,1,1)},
      seenKey:{value:new THREE.Vector3()},seenTurn:{value:new THREE.Vector4()},seenOn:{value:0}};
    const own=material=>{const copy=material.clone();copy.seenUniforms=uniforms;copy.onBeforeCompile=seenPatch;return copy;};
    body.traverse(part=>{if(part.isMesh&&part.layers.mask&1)part.material=Array.isArray(part.material)?part.material.map(own):own(part.material);});
    return uniforms;
  }
  const labelMaps=[];
  function project(marker,obj,mounts,shot){
    const u=marker.userData.surface;u.seenOn.value=0;u.seenView.value=u.seenLabel.value=null;
    if(!Number.isFinite(obj.heading))return false;
    const slot=facingSlot(obj.slots,obj,mounts),sheet=slot<0?null:sheets[slot];
    if(!sheet||sheet.buffer!==shot.frames[slot].data.buffer)return false;
    const m=mounts[slot],labels=shot.labels[slot].data;let held=labelMaps[slot];
    if(!held||held.buffer!==labels.buffer){
      if(held)held.map.dispose();
      const map=new THREE.DataTexture(new Uint8Array(labels.buffer,labels.byteOffset,m.width*m.height*4),m.width,m.height);
      map.magFilter=map.minFilter=THREE.NearestFilter;held=labelMaps[slot]={buffer:labels.buffer,map};
    }
    held.map.needsUpdate=true;
    const key=rgb(CAR_LABELS[obj.paint-CAR_ID]);
    u.seenView.value=sheet.map;u.seenLabel.value=held.map;u.seenCam.value.set(m.x,m.h,m.f);u.seenLens.value.set(m.focal,m.width,m.height);
    u.seenKey.value.set(key[0]/255,key[1]/255,key[2]/255);u.seenTurn.value.set(m.sy,m.cy,m.sp,m.cp);u.seenOn.value=1;
    return true;
  }
  // Where each pedestrian stood over the last second, in street coordinates.
  const trails=new Map();
  // A car marker is the measured box with the labelled vehicle drawn inside it.
  function carMarker(paint){
    const info=vehicleOf(paint),marker=new THREE.Group(),body=vehicle(info.colour,info.type);
    const d=VEHICLES[info.type],wide=Math.hypot(d.l,d.w)*1.25,tall=d.height+.5;
    const {picture,cut}=picturePlane(192,Math.max(24,Math.round(192*tall/wide)),wide,tall);
    body.name='body';marker.userData={dims:d,model:body,picture,cut,surface:seenSurface(body)};marker.add(box.clone(),body,picture);return marker;
  }
  for(let i=0;i<3;i++){
    const m=new Model();m.box(0,2.15,0,.085,4.3,.085,'#6a848d');
    m.box(0,4.9,0,.57,1.44,.38,'#293c49');
    for(let j=0;j<3;j++)m.add(crownGeo,0,5.32-j*.42,0,.22,.21,.30,i===j?LIGHTS[i]:'#455762',true);
    proto[7+i]=m.mesh();
  }
  // Walls: one sheet per camera, hung from the foot of each wall that camera saw and painted
  // with that camera's own picture.
  const WALL_ROWS=5,sheets=[];
  function hangWalls(result,mounts,shot){
    mounts.forEach((m,slot)=>{
      const frame=shot.frames[slot],FW=m.width,FH=m.height;let sheet=sheets[slot];
      if(!sheet||sheet.buffer!==frame.data.buffer){
        if(sheet){scene.remove(sheet.mesh);sheet.mesh.geometry.dispose();sheet.map.dispose();sheet.mesh.material.dispose();}
        const most=Math.ceil(FW/Math.max(1,Math.round(FW/320)))*WALL_ROWS*6;
        const map=new THREE.DataTexture(new Uint8Array(frame.data.buffer),FW,FH);
        map.colorSpace=THREE.SRGBColorSpace;map.magFilter=map.minFilter=THREE.LinearFilter;
        const geo=new THREE.BufferGeometry(),xyz=new Float32Array(most*3),uv=new Float32Array(most*2);
        geo.setAttribute('position',new THREE.BufferAttribute(xyz,3));geo.setAttribute('uv',new THREE.BufferAttribute(uv,2));
        const mesh=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({map,side:THREE.DoubleSide,toneMapped:false}));
        mesh.frustumCulled=false;scene.add(mesh);
        sheet=sheets[slot]={buffer:frame.data.buffer,map,mesh,xyz,uv};
      }
      const list=result.walls[slot],{xyz,uv}=sheet;let n=0;
      // The corner of a wall strip: a row of the picture, at the distance of the wall's foot.
      const corner=(k,t)=>{
        const u=list[k],foot=list[k+1]+1,row=foot+(list[k+2]-foot)*t;
        const height=r=>{const down=(r-FH/2)/m.focal;return [down*m.cp+m.sp,m.cp-down*m.sp];};
        const [drop0,ahead0]=height(foot),[drop,ahead]=height(row);
        const y=m.h-drop*(m.h-KERB)/drop0*ahead0/Math.max(.05,ahead);
        xyz[n*3]=list[k+3];xyz[n*3+1]=y;xyz[n*3+2]=-list[k+4];uv[n*2]=(u+.5)/FW;uv[n*2+1]=row/FH;n++;
      };
      for(let k=0;k+6<list.length;k+=6){
        const j=k+6,gap=Math.hypot(list[j+3]-list[k+3],list[j+4]-list[k+4]);
        // Neighbouring columns of one building join into a wall. A jump in distance is a corner or another wall.
        if(list[k+5]!==list[j+5]||list[j]-list[k]>FW/20||gap>3)continue;
        for(let r=0;r<WALL_ROWS;r++){
          const a=r/WALL_ROWS,b=(r+1)/WALL_ROWS;
          corner(k,a);corner(j,a);corner(j,b);corner(k,a);corner(j,b);corner(k,b);
        }
      }
      sheet.mesh.geometry.setDrawRange(0,n);sheet.mesh.geometry.attributes.position.needsUpdate=true;sheet.mesh.geometry.attributes.uv.needsUpdate=true;
      sheet.map.needsUpdate=true;sheet.mesh.visible=n>0;
    });
  }
  const markers=[];
  function update(result,pose={x:0,z:0,yaw:0},now=0,shot=null,mounts=null){
    const sin=Math.sin(pose.yaw),cos=Math.cos(pose.yaw),seen=new Set();
    ego.userData.blink(options.blink?pose.blink||0:0,!!pose.flash);
    if(!options.pixels)shot=null;
    // The ground is coloured from the camera pictures too: each cell takes the pixel it was read from.
    const frames=shot&&result.source?shot.frames:null,count=frames?frames[0].width*frames[0].height:1;
    for(let i=0;i<result.surface.length;i++){
      const p=i*4,from=frames?result.source[i]:-1;
      if(from>=0){const d=frames[(from/count)|0].data,q=(from%count)*4;pix[p]=d[q];pix[p+1]=d[q+1];pix[p+2]=d[q+2];pix[p+3]=255;}
      else{const col=palette[frames?0:result.surface[i]];pix[p]=col[0];pix[p+1]=col[1];pix[p+2]=col[2];pix[p+3]=frames?0:255;}
    }
    // The ground seen now is always remembered; the option only decides whether memory is shown.
    if(frames)recall(pose,options.memory);
    texture.needsUpdate=true;
    // The sheets also hold the camera pictures that cars wear, so they are refreshed even when walls are hidden.
    if(shot&&mounts&&result.walls)hangWalls(result,mounts,shot);
    if(!(shot&&mounts&&result.walls&&options.walls))for(const sheet of sheets)if(sheet)sheet.mesh.visible=false;
    // All markers are placed exclusively from this scan's fused label observations.
    // Reuse meshes, including when one class temporarily disappears.
    markers.forEach(m=>m.visible=false);
    for(const obj of result.objects){
      const car=obj.cls===PX.car,person=obj.cls===PX.person,kind=car?'car'+obj.paint:person?'person'+obj.paint:obj.cls;
      let mesh=markers.find(m=>m.userData.kind===kind&&!m.visible);
      if(!mesh){
        mesh=car?carMarker(obj.paint):person?seenMarker(pedestrian(crowd.get(obj.paint)||1),48,96,1.1,1.9)
          :obj.cls===PX.tree?seenMarker(treeMarker(),96,128,5.4,7.2):seenMarker(proto[obj.cls].clone(),40,64,1.3,2.1,3.85);
        mesh.userData.kind=kind;markers.push(mesh);scene.add(mesh);
      }
      mesh.visible=true;mesh.position.set(obj.x,.02,-obj.f);
      if(car||!mesh.userData.cut)mesh.rotation.y=-(obj.heading||0);
      // A car whose axis is known is drawn as its model wearing the camera picture; anything else as an upright cut-out.
      const worn=car&&!!(shot&&mounts)&&project(mesh,obj,mounts,shot);
      if(mesh.userData.cut)mesh.userData.seen=!worn&&!!(shot&&mounts&&(obj.sight||car))&&cutOut(mesh,obj,mounts,shot);
      if(person){
        // A pedestrian who moved over the last second is drawn walking, facing that way.
        const X=pose.x+obj.x*cos+obj.f*sin,Z=pose.z+obj.x*sin-obj.f*cos;
        let trail=trails.get(obj.paint);if(!trail){trail=[];trails.set(obj.paint,trail);}
        trail.push({now,X,Z});while(trail.length>1&&now-trail[1].now>=900)trail.shift();
        const from=trail[0],moved=Math.hypot(X-from.X,Z-from.Z),span=(now-from.now)/1000;
        mesh.userData.walking=span>.5&&moved/span>.55;
        if(mesh.userData.walking)mesh.userData.facing=Math.atan2(X-from.X,-(Z-from.Z))-pose.yaw;
        mesh.userData.model.rotation.y=-(mesh.userData.facing||0);seen.add(obj.paint);
      }
      if(car){
        // The car is drawn only when its axis is known. The axis does not tell front from
        // rear, so the drawn car may face the opposite way.
        const knownAxis=Number.isFinite(obj.heading),d=mesh.userData.dims,side=Math.max(2.8,d.w+.5);
        mesh.getObjectByName('frame').scale.set(knownAxis?d.w+.14:side,d.height+.07,knownAxis?d.l+.1:side);
        mesh.userData.known=knownAxis;mesh.getObjectByName('frame').visible=options.boxes||!knownAxis;
        if(!worn){const u=mesh.userData.surface;u.seenOn.value=0;u.seenView.value=u.seenLabel.value=null;}
      }
    }
    for(const id of trails.keys())if(!seen.has(id))trails.delete(id);
  }
  function draw(now=0){
    for(const m of markers)if(m.visible&&m.userData.cut){
      const {model,picture,seen}=m.userData;picture.visible=seen&&!top;model.visible=!picture.visible&&m.userData.known!==false;
      if(model.visible&&model.userData.walk)model.userData.walk(m.userData.walking?now/1000*7.5:0);
    }
    renderer.render(scene,top?overhead:camera);
  }
  return {update,draw,setTop:v=>{top=v;},setOption:(name,on)=>{if(name in options)options[name]=!!on;},debugPix:()=>pix};
}
