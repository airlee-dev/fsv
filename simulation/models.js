'use strict';
const V3 = THREE.Vector3;
const RAD = Math.PI / 180;
// The cameras draw the city twice. Layer VIEW holds what a person sees. Layer LABEL holds the
// same shapes painted in one flat colour per kind of object, and perception reads only that.
const VIEW = 0, LABEL = 1;
const ROAD_COLOUR = '#455967', MARK = '#f4eed3', MEDIAN = '#f0c35c', WALK = '#bdc5bc';
const TREE_BARK = '#805b40', LEAF_LABEL = '#518568', UNLABELLED = '#000000';
// Legs and heads: perception reads this colour as nothing, the map uses it to cut a person out of the picture.
const LIMB = '#18e020';
// Signal housings and unlit lamps, read the same way.
const HOUSING = '#20d8e8';
// Lawns: not a surface the map draws, but ground a building can be seen standing on.
const LAWN = '#98f0a0';
// Buildings take turns with these, so that two standing side by side read as two.
const BUILDING_LABELS = [];
for (const r of [16,56,96,136]) for (const g of [112,152,192]) for (const b of [8,40])
  BUILDING_LABELS.push('#' + [r,g,b].map(v => v.toString(16).padStart(2,'0')).join(''));
const LIGHTS = ['#ff3338','#ffcc32','#32f78b'];
// One label colour per vehicle, so two cars of the same paint stay separate objects.
const CAR_LABELS = [];
for (const g of [4,44]) for (const r of [36,92,148,212]) for (const b of [132,188,252])
  CAR_LABELS.push('#' + [r,g,b].map(v => v.toString(16).padStart(2,'0')).join(''));
// Likewise one label colour per pedestrian, so two people side by side are not read as one.
const PERSON_LABELS = [];
for (const r of [180,220,252]) for (const g of [84,124,164]) for (const b of [140,180,220])
  PERSON_LABELS.push('#' + [r,g,b].map(v => v.toString(16).padStart(2,'0')).join(''));
// Lengths in metres. x runs from the rear (negative) to the nose (positive).
const VEHICLES = {
  sedan:{l:4.60,w:1.82,height:1.45,sill:.24,belt:.98,nose:.80,cabR:-1.30,cabF:.80,rs:.55,fs:.78,roof:.06,wheel:.33,axles:[1.40,-1.36]},
  suv:{l:4.72,w:1.92,height:1.72,sill:.30,belt:1.12,nose:1.00,cabR:-2.22,cabF:.72,rs:.26,fs:.62,roof:.07,wheel:.38,axles:[1.44,-1.42]},
  hatch:{l:4.02,w:1.76,height:1.50,sill:.24,belt:.98,nose:.82,cabR:-1.86,cabF:.70,rs:.42,fs:.66,roof:.06,wheel:.31,axles:[1.25,-1.22]},
  van:{l:5.20,w:1.98,height:2.05,sill:.30,belt:1.16,nose:1.02,cabR:-2.52,cabF:1.86,rs:.06,fs:.52,roof:.08,wheel:.36,axles:[1.62,-1.50]},
  bus:{l:10.5,w:2.50,height:3.05,sill:.34,belt:1.22,nose:1.22,cabR:-5.18,cabF:5.16,rs:.05,fs:.10,roof:.55,wheel:.50,axles:[3.35,-3.05]}
};
// Label ids: vehicles count up from CAR_ID and pedestrians from PERSON_ID.
const CAR_ID = 12, PERSON_ID = 40;
// Label id to what that vehicle or pedestrian looks like. Filled when a world is built.
const fleet = new Map(), crowd = new Map();
const vehicleOf = paint => fleet.get(paint) || {type:'sedan',colour:'#b4b8bd'};
const boxGeo = new THREE.BoxGeometry(1,1,1);
const roundGeo = new THREE.CylinderGeometry(1,1,1,20);
const crownGeo = new THREE.IcosahedronGeometry(1,0);
const blobGeo = new THREE.IcosahedronGeometry(1,2);
const ballGeo = new THREE.SphereGeometry(1,14,10);
const bakedSurface = new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,fog:false,toneMapped:false});
const coverSurface = new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,fog:false,toneMapped:false,depthWrite:false});
const face = new THREE.Color(), vertex = new V3(), normal = new V3();
function seeded(seed){return()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};}
// Flat-coloured triangles: label twins and the navigation markers.
class Model {
  constructor(){this.xyz=[];this.rgb=[];}
  add(geo,x,y,z,sx,sy,sz,hex,flat=false,rz=0,ry=0){
    const quat=new THREE.Quaternion().setFromEuler(new THREE.Euler(0,ry,rz));
    const matrix=new THREE.Matrix4().compose(new V3(x,y,z),quat,new V3(sx,sy,sz));
    const nm=new THREE.Matrix3().getNormalMatrix(matrix);
    const pos=geo.attributes.position,n=geo.attributes.normal,idx=geo.index;
    face.set(hex);
    for(let i=0;i<(idx?idx.count:pos.count);i++){
      const key=idx?idx.getX(i):i;vertex.fromBufferAttribute(pos,key).applyMatrix4(matrix);
      normal.fromBufferAttribute(n,key).applyMatrix3(nm).normalize();
      const light=flat?1:.79+.21*(normal.y*.81-normal.x*.42+normal.z*.40);
      this.xyz.push(vertex.x,vertex.y,vertex.z);this.rgb.push(face.r*light,face.g*light,face.b*light);
    }
  }
  box(x,y,z,w,h,d,c,flat=false){this.add(boxGeo,x,y,z,w,h,d,c,flat);}
  triangles(xyz,hex){face.set(hex);for(let i=0;i<xyz.length;i+=3){this.xyz.push(xyz[i],xyz[i+1],xyz[i+2]);this.rgb.push(face.r,face.g,face.b);}}
  mesh(){
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(this.xyz,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(this.rgb,3));
    geo.computeBoundingSphere();
    return new THREE.Mesh(geo,bakedSurface);
  }
  label(){const mesh=this.mesh();mesh.layers.set(LABEL);return mesh;}
}
// Lit, textured triangles grouped by material, with a label twin of every shape. A shape
// with no label is still drawn black in the twin so that it hides what stands behind it.
class Batch {
  constructor(){this.parts=new Map();this.labels=new Model();}
  part(key){let p=this.parts.get(key);if(!p){p={xyz:[],nrm:[]};this.parts.set(key,p);}return p;}
  add(geo,x,y,z,sx,sy,sz,key,label=UNLABELLED,ry=0,rz=0,rx=0){
    const quat=new THREE.Quaternion().setFromEuler(new THREE.Euler(rx,ry,rz));
    const matrix=new THREE.Matrix4().compose(new V3(x,y,z),quat,new V3(sx,sy,sz));
    const nm=new THREE.Matrix3().getNormalMatrix(matrix);
    const pos=geo.attributes.position,n=geo.attributes.normal,idx=geo.index,p=this.part(key);
    const colour=label===null?null:face.set(label).clone();
    for(let i=0;i<(idx?idx.count:pos.count);i++){
      const k=idx?idx.getX(i):i;vertex.fromBufferAttribute(pos,k).applyMatrix4(matrix);
      normal.fromBufferAttribute(n,k).applyMatrix3(nm).normalize();
      p.xyz.push(vertex.x,vertex.y,vertex.z);p.nrm.push(normal.x,normal.y,normal.z);
      if(colour){this.labels.xyz.push(vertex.x,vertex.y,vertex.z);this.labels.rgb.push(colour.r,colour.g,colour.b);}
    }
  }
  box(x,y,z,w,h,d,key,label,ry=0){this.add(boxGeo,x,y,z,w,h,d,key,label,ry);}
  // A flat-topped slab over an outline of [x,z] points, from height y0 up to y1.
  slab(points,y0,y1,key,label=UNLABELLED,sideKey=key){
    let area=0;
    for(let i=0;i<points.length;i++){const a=points[i],b=points[(i+1)%points.length];area+=a[0]*b[1]-b[0]*a[1];}
    const ring=area>0?points.slice().reverse():points;
    const flat=ring.map(([x,z])=>new THREE.Vector2(x,z)),top=this.part(key),side=this.part(sideKey),xyz=[];
    for(const tri of THREE.ShapeUtils.triangulateShape(flat,[])){
      // Wind each triangle so that it faces up.
      const [a,b,c]=tri.map(i=>ring[i]),up=(b[1]-a[1])*(c[0]-a[0])-(b[0]-a[0])*(c[1]-a[1])>0;
      for(const q of up?[a,b,c]:[a,c,b]){top.xyz.push(q[0],y1,q[1]);top.nrm.push(0,1,0);xyz.push(q[0],y1,q[1]);}
    }
    for(let i=0;i<ring.length;i++){
      const a=ring[i],b=ring[(i+1)%ring.length],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz)||1;
      const nx=-dz/len,nz=dx/len;
      for(const q of [[a,y0],[a,y1],[b,y1],[a,y0],[b,y1],[b,y0]]){
        side.xyz.push(q[0][0],q[1],q[0][1]);side.nrm.push(nx,0,nz);xyz.push(q[0][0],q[1],q[0][1]);
      }
    }
    this.labels.triangles(xyz,label);
  }
  // Textures repeat in world metres, so a wall of any size shows windows of one size.
  view(materials,shadows=true){
    const group=new THREE.Group();
    for(const [key,p] of this.parts){
      const material=materials[key];if(!material)throw Error('재질이 없습니다: '+key);
      const [tu,tv]=material.userData.tile||[1,1],uv=new Float32Array(p.xyz.length/3*2);
      for(let i=0,j=0;i<p.xyz.length;i+=3,j+=2){
        const ax=Math.abs(p.nrm[i]),ay=Math.abs(p.nrm[i+1]),az=Math.abs(p.nrm[i+2]);
        if(ay>=ax&&ay>=az){uv[j]=p.xyz[i]/tu;uv[j+1]=p.xyz[i+2]/tu;}
        else{uv[j]=(ax>az?p.xyz[i+2]:p.xyz[i])/tu;uv[j+1]=p.xyz[i+1]/tv;}
      }
      const geo=new THREE.BufferGeometry();
      geo.setAttribute('position',new THREE.Float32BufferAttribute(p.xyz,3));
      geo.setAttribute('normal',new THREE.Float32BufferAttribute(p.nrm,3));
      geo.setAttribute('uv',new THREE.BufferAttribute(uv,2));
      geo.computeBoundingSphere();
      const mesh=new THREE.Mesh(geo,material);mesh.castShadow=shadows&&!material.userData.noShadow;mesh.receiveShadow=shadows;group.add(mesh);
    }
    return group;
  }
}
// Foliage carries a mottled texture so a crown reads as leaves and not as a smooth ball.
const foliage=(colour)=>{
  const random=seeded(colour.charCodeAt(2)*31+7);
  const texture=canvasTexture(256,(c,s)=>{
    c.fillStyle='#8f8f8f';c.fillRect(0,0,s,s);
    speckle(c,s,random,5200,['#ffffff','#e6e6e6','#3a3a3a','#1f1f1f','#6a6a6a'],.75,7);
  },[1.6,1.6]);
  return surface(texture,{color:colour,roughness:1});
};
const flora={bark:plain('#4f3d2f',{roughness:1}),leafA:foliage('#6fa350'),leafB:foliage('#86b458'),leafC:foliage('#5a9050')};
// Crowns start above head height, as street trees are pruned, so they do not hide walkers.
function addTree(batch,x,z,scale,leaf,labelled=true){
  const bark=labelled?TREE_BARK:null,leaves=labelled?LEAF_LABEL:null;
  batch.add(roundGeo,x,1.3*scale,z,.15*scale,2.6*scale,.15*scale,'bark',bark);
  batch.add(blobGeo,x,3.9*scale,z,1.5*scale,1.6*scale,1.45*scale,leaf,leaves);
  batch.add(blobGeo,x+.6*scale,4.6*scale,z-.4*scale,1.05*scale,1.15*scale,1.05*scale,leaf,leaves);
  batch.add(blobGeo,x-.65*scale,4.35*scale,z+.45*scale,1.0*scale,1.05*scale,1.0*scale,leaf,leaves);
  batch.add(blobGeo,x+.2*scale,5.1*scale,z+.5*scale,.85*scale,.85*scale,.85*scale,leaf,leaves);
  batch.add(blobGeo,x-.3*scale,3.5*scale,z-.75*scale,.9*scale,.8*scale,.9*scale,leaf,leaves);
}
// Photographs of real surfaces and a real sky, when photos.js is present. Without them the
// drawn textures below are used instead.
const photos={};
function loadPhotos(){
  const data=typeof PHOTO_DATA==='undefined'?{}:PHOTO_DATA;
  return Promise.all(Object.entries(data).map(([name,url])=>new Promise(done=>{
    const image=new Image();image.onload=()=>{photos[name]=image;done();};image.onerror=()=>done();image.src=url;
  })));
}
function photoTexture(name,tile){
  const texture=new THREE.Texture(photos[name]);
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=8;
  texture.userData.tile=tile;texture.needsUpdate=true;return texture;
}
function canvasTexture(size,draw,tile){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=size;draw(canvas.getContext('2d'),size);
  const texture=new THREE.CanvasTexture(canvas);
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=8;
  texture.userData.tile=tile;return texture;
}
function speckle(c,size,random,count,shades,alpha,max=2.2){
  for(let i=0;i<count;i++){
    c.fillStyle=shades[Math.floor(random()*shades.length)];c.globalAlpha=alpha*(.4+random()*.6);
    const r=.4+random()*max;c.fillRect(random()*size,random()*size,r,r);
  }
  c.globalAlpha=1;
}
function surface(texture,options={}){
  const material=new THREE.MeshStandardMaterial({map:texture,roughness:.92,metalness:0,...options});
  material.userData.tile=texture.userData.tile;return material;
}
function plain(colour,options={}){return new THREE.MeshStandardMaterial({color:colour,roughness:.85,metalness:0,...options});}
// One texture holds four bays by four floors, so neighbouring windows differ.
function facadeTexture(seed,style){
  const random=seeded(seed);
  return canvasTexture(1024,(c,size)=>{
    const cell=size/4;
    c.fillStyle=style.wall;c.fillRect(0,0,size,size);
    if(style.photo&&photos[style.photo]){
      // The photograph covers about 1.6 m of wall. A tint keeps each building its own colour.
      const step=size*1.6/style.tile[0];
      for(let y=0;y<size;y+=step)for(let x=0;x<size;x+=step)c.drawImage(photos[style.photo],x,y,step+.5,step+.5);
      if(style.tint){c.fillStyle=style.tint;c.fillRect(0,0,size,size);}
    }else if(style.brick){
      for(let y=0;y<size;y+=8)for(let x=(y/8%2)*8-8;x<size;x+=16){
        const t=random();c.fillStyle=t<.33?style.brick[0]:t<.66?style.brick[1]:style.wall;c.fillRect(x+.5,y+.5,15,7);
      }
    }else speckle(c,size,random,2600,['#ffffff','#000000'],.05);
    for(let fy=0;fy<4;fy++)for(let fx=0;fx<4;fx++){
      const x=fx*cell,y=fy*cell,[mx,top,bottom]=style.window.map(v=>v*2),w=cell-mx*2,h=cell-top-bottom;
      const glass=c.createLinearGradient(0,y+top,0,y+top+h),tone=random();
      glass.addColorStop(0,tone<.5?style.glass[0]:style.glass[1]);glass.addColorStop(1,style.glass[2]);
      c.fillStyle=style.frame;c.fillRect(x+mx-6,y+top-6,w+12,h+12);
      c.fillStyle=glass;c.fillRect(x+mx,y+top,w,h);
      if(random()<.38){c.fillStyle=style.blind;c.globalAlpha=.75;c.fillRect(x+mx,y+top,w,h*(.25+random()*.5));c.globalAlpha=1;}
      c.fillStyle=style.frame;
      for(let k=1;k<style.panes;k++)c.fillRect(x+mx+w*k/style.panes-2,y+top,4,h);
      if(style.balcony){
        c.fillStyle=style.balcony;c.fillRect(x+mx-16,y+cell-bottom-8,w+32,bottom-4);
        c.fillStyle='rgba(0,0,0,.22)';c.fillRect(x+mx-16,y+cell-12,w+32,8);
      }else{c.fillStyle='rgba(0,0,0,.18)';c.fillRect(x+mx-6,y+top+h+6,w+12,6);}
    }
  },style.tile);
}
function shopTexture(seed){
  const random=seeded(seed),awnings=['#7a2e2e','#2e5a47','#2b4a73','#8a6a2c','#4a4a4f','#6b3b63'];
  return canvasTexture(512,(c,size)=>{
    c.fillStyle='#5b5650';c.fillRect(0,0,size,size);
    for(let i=0;i<4;i++){
      const x=i*size/4,w=size/4;
      const glass=c.createLinearGradient(0,size*.34,0,size*.94);
      glass.addColorStop(0,'#6f8894');glass.addColorStop(.5,'#31434c');glass.addColorStop(1,'#1c262b');
      c.fillStyle=glass;c.fillRect(x+8,size*.36,w-16,size*.56);
      c.fillStyle='#22282b';c.fillRect(x+w*.62,size*.36,3,size*.56);c.fillRect(x+8,size*.92,w-16,size*.08);
      c.fillStyle=awnings[Math.floor(random()*awnings.length)];c.fillRect(x+4,size*.24,w-8,size*.12);
      c.fillStyle='rgba(255,255,255,.16)';for(let k=0;k<6;k++)c.fillRect(x+4+k*(w-8)/6,size*.24,(w-8)/12,size*.12);
      c.fillStyle=['#e9e4d6','#d8c9a4','#2a2f33','#c9d3d6'][Math.floor(random()*4)];c.fillRect(x+10,size*.06,w-20,size*.14);
      c.fillStyle='rgba(0,0,0,.45)';for(let k=0;k<5;k++)c.fillRect(x+18+k*(w-36)/5,size*.11,(w-36)/8,size*.045);
    }
  },[16,4]);
}
function makeMaterials(){
  const r=seeded(77);
  const asphalt=canvasTexture(512,(c,s)=>{
    c.fillStyle='#3d4043';c.fillRect(0,0,s,s);
    speckle(c,s,r,9000,['#5a5d60','#2b2d30','#4a4c4f','#6b6d6f'],.5,1.6);
    c.strokeStyle='rgba(20,21,23,.55)';c.lineWidth=1.2;
    for(let i=0;i<7;i++){c.beginPath();let x=r()*s,y=r()*s;c.moveTo(x,y);for(let k=0;k<6;k++){x+=(r()-.5)*70;y+=(r()-.5)*70;c.lineTo(x,y);}c.stroke();}
    c.fillStyle='rgba(30,31,33,.28)';for(let i=0;i<5;i++)c.fillRect(r()*s,r()*s,40+r()*90,30+r()*60);
  },[9,9]);
  const paving=canvasTexture(512,(c,s)=>{
    const n=8,cell=s/n;
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const t=150+Math.floor(r()*26);c.fillStyle='rgb('+t+','+(t-3)+','+(t-10)+')';c.fillRect(x*cell,y*cell,cell,cell);
    }
    speckle(c,s,r,3500,['#ffffff','#3a3a38'],.10,1.4);
    c.strokeStyle='rgba(70,68,62,.75)';c.lineWidth=2;
    for(let i=0;i<=n;i++){c.beginPath();c.moveTo(i*cell,0);c.lineTo(i*cell,s);c.moveTo(0,i*cell);c.lineTo(s,i*cell);c.stroke();}
  },[3.2,3.2]);
  const grass=canvasTexture(512,(c,s)=>{
    c.fillStyle='#4c7335';c.fillRect(0,0,s,s);
    speckle(c,s,r,12000,['#5f8a3f','#3c5f2b','#6f9a4a','#456b31','#587a36'],.6,2.4);
  },[7,7]);
  const roofing=canvasTexture(256,(c,s)=>{c.fillStyle='#77787a';c.fillRect(0,0,s,s);speckle(c,s,r,5000,['#8d8e90','#5c5d5f'],.5,1.6);},[5,5]);
  const water=canvasTexture(256,(c,s)=>{c.fillStyle='#3f6f86';c.fillRect(0,0,s,s);speckle(c,s,r,900,['#6f9db0','#2f5a70'],.35,6);},[6,6]);
  const styles={
    curtainA:{wall:'#3c4a55',frame:'#27323a',glass:['#8fb2c8','#7396ad','#3f5e73'],blind:'#b9c7cf',window:[5,6,6],panes:2,tile:[10.8,13.6]},
    curtainB:{wall:'#54606a',frame:'#39434b',glass:['#a9c4d2','#8eaabb','#56707f'],blind:'#cfd8dc',window:[7,8,8],panes:3,tile:[12.8,14]},
    concrete:{photo:'concrete',wall:'#b9b4aa',frame:'#8d897f',glass:['#6d8794','#587482','#33454f'],blind:'#e3dfd2',window:[30,26,34],panes:2,tile:[13.6,12.4]},
    apartmentA:{photo:'concrete',tint:'rgba(236,230,216,.45)',wall:'#d9d4c8',frame:'#f2efe8',glass:['#62798a','#4e6676','#2d3d49'],blind:'#e8e2cf',window:[20,22,34],panes:2,balcony:'#c2bdb1',tile:[14.4,11.6]},
    apartmentB:{photo:'concrete',tint:'rgba(196,170,138,.38)',wall:'#c9b8a2',frame:'#efe6d8',glass:['#5d7281','#49606f','#2b3944'],blind:'#ddd3bd',window:[22,22,34],panes:2,balcony:'#a99a85',tile:[14.4,11.6]},
    brick:{photo:'brick',wall:'#8b4f3c',brick:['#7b4334','#9a5a45'],frame:'#e7e0d2',glass:['#5c7280','#48606d','#2a3842'],blind:'#d9cfb8',window:[34,28,36],panes:2,tile:[12.8,12.8]},
    stucco:{photo:'concrete',tint:'rgba(226,214,188,.5)',wall:'#d6cbb6',frame:'#6f6a60',glass:['#657c8a','#506876','#2e3d48'],blind:'#efe9da',window:[32,28,36],panes:2,tile:[12.8,12.4]}
  };
  const materials={
    asphalt:surface(photos.asphalt?photoTexture('asphalt',[2.6,2.6]):asphalt,{roughness:.95,color:photos.asphalt?'#b6b6b6':'#ffffff'}),
    paving:surface(photos.pavers?photoTexture('pavers',[2.2,2.2]):paving,{roughness:.9,color:photos.pavers?'#f3f0ea':'#ffffff'}),
    grass:surface(photos.grass?photoTexture('grass',[3.5,3.5]):grass,{roughness:1,color:photos.grass?'#b9d79a':'#ffffff'}),
    roof:surface(roofing),water:surface(water,{roughness:.15,metalness:.3}),shop:surface(shopTexture(31),{roughness:.5}),
    kerb:plain('#9a978f'),concrete:plain('#a6a299'),darkMetal:plain('#2c3236',{roughness:.55,metalness:.6}),
    steel:plain('#8b9196',{roughness:.4,metalness:.8}),white:plain('#e9e7df',{roughness:.7}),yellow:plain('#d9a93a',{roughness:.7}),
    ...flora,
    wood:plain('#7a5a3c',{roughness:.9}),hedge:plain('#35592f',{roughness:1}),lampGlass:plain('#f4efdc',{roughness:.4,emissive:'#6b6650'})
  };
  let seed=101;
  for(const [name,style] of Object.entries(styles)){
    const glassy=name.startsWith('curtain');
    materials[name]=surface(facadeTexture(seed++,style),{roughness:glassy?.28:.86,metalness:glassy?.55:0});
  }
  for(const key of ['white','yellow'])materials[key].userData.noShadow=true;
  return materials;
}
const carTrim={
  glass:new THREE.MeshPhysicalMaterial({color:'#1b2a33',roughness:.05,metalness:.9,clearcoat:1}),
  tyre:plain('#131416',{roughness:.95}),rim:plain('#b5b9be',{roughness:.3,metalness:.9}),
  plastic:plain('#1b1d20',{roughness:.7}),lamp:plain('#f3f1e6',{roughness:.25,emissive:'#8c8773'}),
  plate:plain('#e8e8e2',{roughness:.6})
};
function paintMaterial(colour){
  const tone=new THREE.Color(colour),bright=(tone.r+tone.g+tone.b)/3;
  return new THREE.MeshPhysicalMaterial({color:tone,metalness:bright>.6?.25:.6,roughness:.36,clearcoat:1,clearcoatRoughness:.08});
}
// A vehicle faces -z. Its label twin is the body without wheels: a box up to the window line
// and a narrower box for the cabin, so the lowest painted row is the sill all the way round.
function vehicle(colour='#b4b8bd',type='sedan',labelColour=null){
  const d=VEHICLES[type]||VEHICLES.sedan,half=d.l/2,root=new THREE.Group(),batch=new Batch();
  const lower=new THREE.Shape();
  lower.moveTo(-half+.12,d.sill);lower.lineTo(-half,d.sill+.22);lower.lineTo(-half+.04,d.belt);lower.lineTo(d.cabF,d.belt);
  lower.lineTo(half-.08,d.nose);lower.lineTo(half,Math.max(d.sill+.26,d.nose-.24));lower.lineTo(half-.14,d.sill);lower.closePath();
  const bevel={bevelEnabled:true,bevelSize:.035,bevelThickness:.035,bevelOffset:-.035,bevelSegments:2};
  const body=new THREE.ExtrudeGeometry(lower,{depth:d.w-.07,...bevel});
  batch.add(body,-(d.w-.07)/2,0,0,1,1,1,'paint',null,Math.PI/2);body.dispose();
  const top=d.height-d.roof,cabin=new THREE.Shape();
  cabin.moveTo(d.cabR,d.belt);cabin.lineTo(d.cabR+d.rs,top);cabin.lineTo(d.cabF-d.fs,top);cabin.lineTo(d.cabF,d.belt);cabin.closePath();
  const glassWidth=d.w-.16,glass=new THREE.ExtrudeGeometry(cabin,{depth:glassWidth,bevelEnabled:false});
  batch.add(glass,-glassWidth/2,0,0,1,1,1,'glass',null,Math.PI/2);glass.dispose();
  const roofBack=d.cabR+d.rs-.04,roofFront=d.cabF-d.fs+.04;
  batch.box(0,top+d.roof/2,-(roofBack+roofFront)/2,glassWidth+.03,d.roof,roofFront-roofBack,'paint',null);
  // Pillars keep the glass from reading as one dark block.
  const posts=type==='bus'?[-3.6,-2.2,-.8,.6,2,3.4]:type==='van'?[-1.2,.5]:[(d.cabR+d.cabF)/2-.05];
  for(const x of posts)batch.box(0,(d.belt+top)/2,-x,glassWidth+.035,top-d.belt,.10,'paint',null);
  for(const side of [-1,1]){
    for(const [x0,x1] of [[d.cabR,d.cabR+d.rs],[d.cabF,d.cabF-d.fs]]){
      const length=Math.hypot(x1-x0,top-d.belt),tilt=Math.atan2(top-d.belt,x1-x0);
      batch.add(boxGeo,side*(glassWidth/2+.004),(d.belt+top)/2,-(x0+x1)/2,.03,.075,length,'paint',null,0,0,tilt);
    }
    for(const x of d.axles){
      batch.add(roundGeo,side*(d.w/2-.11),d.wheel,-x,d.wheel,.23,d.wheel,'tyre',null,0,Math.PI/2);
      batch.add(roundGeo,side*(d.w/2-.005),d.wheel,-x,d.wheel*.6,.03,d.wheel*.6,'rim',null,0,Math.PI/2);
    }
    batch.box(side*(d.w/2-.34),d.nose-.14,-half+.02,.46,.13,.07,'lamp',null);
    batch.box(side*(d.w/2-.33),d.belt-.16,half-.02,.44,.14,.07,'tail',null);
    if(type!=='bus')batch.box(side*(d.w/2+.07),d.belt+.07,-(d.cabF-.12),.14,.10,.17,'plastic',null);
  }
  batch.box(0,d.sill+.07,0,d.w+.012,.15,d.l-.5,'plastic',null);
  batch.box(0,d.sill+.2,-half+.03,d.w*.5,.16,.05,'plastic',null);
  batch.box(0,d.sill+.32,half-.005,.50,.12,.03,'plate',null);
  if(type==='bus'){
    batch.box(0,d.belt-.42,0,d.w+.014,.20,d.l-.08,'band',null);
    batch.box(0,d.height-.33,-half+.02,1.7,.30,.05,'plate',null);
  }
  const tail=plain('#7a0f14',{roughness:.3,emissive:'#5a0a0d'});
  const materials={paint:paintMaterial(colour),band:plain('#eceae4',{roughness:.5}),tail,...carTrim};
  root.add(batch.view(materials));
  // Wheels are left out of the label on purpose (see above).
  if(labelColour){
    const twin=new Model();
    twin.box(0,(d.sill+d.belt)/2,0,d.w,d.belt-d.sill,d.l,labelColour,true);
    twin.box(0,(d.belt+d.height)/2,-(d.cabR+d.cabF)/2,d.w-.1,d.height-d.belt,d.cabF-d.cabR,labelColour,true);
    root.add(twin.label());
  }
  root.userData.type=type;root.userData.dims=d;
  root.userData.brake=on=>{tail.emissive.set(on?'#ff2a2a':'#5a0a0d');tail.color.set(on?'#ff4a45':'#7a0f14');};
  // Turn indicators at the four corners, one material a side. They are in the view only.
  const amber=[-1,1].map(()=>plain('#6b4a12',{roughness:.35,emissive:'#2a1c05'}));
  amber.forEach((material,i)=>{
    const side=i?1:-1;
    for(const [y,z,deep] of [[d.nose-.14,-half+.02,.10],[d.belt-.16,half-.02,.10]]){
      const corner=new THREE.Mesh(boxGeo,material);
      corner.position.set(side*(d.w/2-.07),y,z);corner.scale.set(.15,.14,deep);root.add(corner);
    }
  });
  // side: -1 left, 1 right, 0 off. lit is the flash phase.
  root.userData.blink=(side,lit)=>amber.forEach((material,i)=>{
    const on=lit&&side===(i?1:-1);
    material.emissive.set(on?'#ff9a1a':'#2a1c05');material.color.set(on?'#ffb340':'#6b4a12');
  });
  return root;
}
const SKIN=['#e2b99a','#c99a7a','#f0cdb2','#a9805f'],HAIR=['#1d1a18','#2c221c','#4a3628','#6a6a6c'];
const TOPS=['#2f3a4a','#7a2f33','#d9d5cb','#3d5a47','#c9b48a','#4a4f58','#1f2226','#5a6f8c','#a3552f','#e8e6e1'];
const TROUSERS=['#23272e','#3a4250','#5a544a','#1a1c20','#6b6f76'];
// The label twin is the torso alone: 0.69 m to 1.39 m above the feet for every pedestrian.
function pedestrian(seed=1,labelColour=null){
  const random=seeded(seed*7919+13),pick=list=>list[Math.floor(random()*list.length)];
  const skin=plain(pick(SKIN),{roughness:.8}),hair=plain(pick(HAIR),{roughness:.9}),top=plain(pick(TOPS),{roughness:.85});
  const trousers=plain(pick(TROUSERS),{roughness:.9}),shoe=plain('#1b1c1e',{roughness:.8});
  const root=new THREE.Group(),materials={skin,hair,top,trousers,shoe};
  const torso=new Batch();
  torso.add(roundGeo,0,1.06,0,.19,.64,.125,'top',null);
  torso.add(ballGeo,0,1.36,0,.20,.07,.13,'top',null);
  const outline=labelColour?LIMB:null;
  torso.add(roundGeo,0,1.46,0,.05,.10,.05,'skin',outline);
  torso.add(ballGeo,0,1.60,0,.105,.125,.115,'skin',outline);
  torso.add(ballGeo,0,1.635,.012,.112,.105,.122,'hair',outline);
  torso.add(roundGeo,0,.76,0,.18,.16,.12,'trousers',null);
  const body=torso.view(materials);root.add(body);
  const limbs={};
  for(const side of [-1,1]){
    const leg=new Batch();
    leg.add(roundGeo,0,-.31,0,.075,.64,.08,'trousers',outline);
    leg.add(boxGeo,0,-.635,-.045,.105,.085,.26,'shoe',outline);
    const legMesh=leg.view(materials);legMesh.position.set(side*.10,.70,0);
    if(outline){const twin=leg.labels.label();twin.renderOrder=2;legMesh.add(twin);}
    const arm=new Batch();
    arm.add(roundGeo,0,-.24,0,.05,.52,.055,'top',null);
    arm.add(ballGeo,0,-.54,0,.045,.06,.05,'skin',null);
    const armMesh=arm.view(materials);armMesh.position.set(side*.245,1.34,0);
    limbs[side<0?'legL':'legR']=legMesh;limbs[side<0?'armL':'armR']=armMesh;root.add(legMesh,armMesh);
  }
  if(labelColour){
    // Legs and head carry no label but still hide the ground behind them: black boxes do that.
    // They are drawn after the scene without writing depth, and the true outlines of legs and
    // head are drawn over them in the LIMB colour.
    const twin=new Model();twin.box(0,1.04,0,.43,.70,.30,labelColour,true);root.add(twin.label());
    const cover=new Model();cover.box(0,.345,0,.38,.69,.26,UNLABELLED,true);
    cover.box(0,1.56,0,.22,.34,.22,UNLABELLED,true);
    const hide=cover.label();hide.material=coverSurface;hide.renderOrder=1;root.add(hide);
    const head=torso.labels.label();head.renderOrder=2;body.add(head);
  }
  root.userData.walk=(phase,stride=.49)=>{
    const swing=stride*Math.sin(phase);
    limbs.legL.rotation.x=swing;limbs.legR.rotation.x=-swing;limbs.armL.rotation.x=-swing*.82;limbs.armR.rotation.x=swing*.82;
    body.position.y=.024*Math.sin(phase)**2;
  };
  return root;
}
// The navigation map draws a tree the way the city does.
function treeMarker(){const batch=new Batch();addTree(batch,0,0,1,'leafB',false);return batch.view(flora,false);}
function paintedSky(){
  const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=512;
  const c=canvas.getContext('2d'),random=seeded(5),sky=c.createLinearGradient(0,0,0,512);
  sky.addColorStop(0,'#3f78bd');sky.addColorStop(.30,'#74a5d6');sky.addColorStop(.47,'#c3d9e8');sky.addColorStop(.5,'#d9e4e8');
  sky.addColorStop(.51,'#8f9288');sky.addColorStop(1,'#6f7268');
  c.fillStyle=sky;c.fillRect(0,0,1024,512);
  const sun=c.createRadialGradient(330,120,0,330,120,150);
  sun.addColorStop(0,'rgba(255,250,232,1)');sun.addColorStop(.08,'rgba(255,246,220,.9)');sun.addColorStop(1,'rgba(255,240,210,0)');
  c.fillStyle=sun;c.fillRect(0,0,1024,256);
  for(let i=0;i<26;i++){
    const x=random()*1024,y=70+random()*150,w=60+random()*130;
    for(let k=0;k<14;k++){
      const px=x+(random()-.5)*w,py=y+(random()-.5)*w*.16,r=14+random()*30,puff=c.createRadialGradient(px,py,0,px,py,r);
      puff.addColorStop(0,'rgba(255,255,255,.34)');puff.addColorStop(1,'rgba(255,255,255,0)');
      c.fillStyle=puff;c.fillRect(px-r,py-r,r*2,r*2);
    }
  }
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;texture.mapping=THREE.EquirectangularReflectionMapping;return texture;
}
// The sky picture, the direction of its sun and the colour of its horizon haze, so the
// sunlight, the shadows and the fog agree with what the picture shows.
function skyTexture(){
  if(!photos.sky)return {texture:paintedSky(),sun:new V3(-.48,.75,.45).normalize(),haze:'#c6d6e0'};
  const texture=new THREE.Texture(photos.sky);
  texture.colorSpace=THREE.SRGBColorSpace;texture.mapping=THREE.EquirectangularReflectionMapping;texture.needsUpdate=true;
  const w=256,h=128,canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const c=canvas.getContext('2d',{willReadFrequently:true});c.drawImage(photos.sky,0,0,w,h);
  const px=c.getImageData(0,0,w,h).data;
  let best=-1,bu=0,bv=0;
  for(let y=2;y<h/2-4;y++)for(let x=0;x<w;x++){
    // Average a small patch so a bright cloud edge does not pass for the sun.
    let sum=0;for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const i=((y+dy)*w+(x+dx+w)%w)*4;sum+=px[i]+px[i+1]+px[i+2];}
    if(sum>best){best=sum;bu=(x+.5)/w;bv=1-(y+.5)/h;}
  }
  const lat=(bv-.5)*Math.PI,lon=(bu-.5)*2*Math.PI;
  const sun=new V3(Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon));
  let r=0,g=0,b=0;const row=Math.floor(h*.47);
  for(let x=0;x<w;x++){const i=(row*w+x)*4;r+=px[i];g+=px[i+1];b+=px[i+2];}
  return {texture,sun,haze:'#'+new THREE.Color(r/w/255,g/w/255,b/w/255).getHexString()};
}
function renderInto(host,renderer,camera){
  const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight);
  renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();
}
function displayRenderer(host){
  const renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5));
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  host.prepend(renderer.domElement);return renderer;
}
