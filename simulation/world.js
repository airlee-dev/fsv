'use strict';
function createWorld(host){
  const renderer=displayRenderer(host),scene=new THREE.Scene();
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=false;
  const sky=skyTexture(),pmrem=new THREE.PMREMGenerator(renderer);
  scene.background=sky.texture;scene.environment=pmrem.fromEquirectangular(sky.texture).texture;pmrem.dispose();
  scene.fog=new THREE.Fog(sky.haze,90,360);
  scene.add(new THREE.HemisphereLight('#dfeaff','#7d7666',.45));
  const sun=new THREE.DirectionalLight('#fff0d4',2.5),sunOffset=sky.sun.clone().multiplyScalar(130);
  sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.bias=-.0005;sun.shadow.normalBias=.05;
  Object.assign(sun.shadow.camera,{left:-75,right:75,top:75,bottom:-75,near:1,far:320});sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun,sun.target);
  const chase=new THREE.PerspectiveCamera(54,1,.15,420);
  new ResizeObserver(()=>renderInto(host,renderer,chase)).observe(host);
  const town=new Batch(),materials=makeMaterials(),random=seeded(4123);
  const centres=[-64,0,64],closeRoad=v=>Math.min(...centres.map(c=>Math.abs(v-c)));
  town.box(0,-.19,0,560,.28,560,'grass');
  town.box(0,-.070,0,198,.11,198,'asphalt',ROAD_COLOUR);

  // The curved street cuts one block in two. Samples run from its south end to its north end.
  const curve=new THREE.CatmullRomCurve3([[22,-2],[22,-12],[23.5,-21],[32,-32],[40.5,-43],[42,-52],[42,-62]].map(([x,z])=>new V3(x,0,z)));
  const HALF=5.4,bend=[];
  for(let i=0;i<=120;i++){const p=curve.getPointAt(i/120),t=curve.getTangentAt(i/120);bend.push({x:p.x,z:p.z,tx:t.x,tz:t.z});}
  // side: 1 is the west side of the street, -1 the east side.
  const beside=(q,side,d)=>[q.x+side*q.tz*d,q.z-side*q.tx*d];
  const bendDistance=(x,z)=>{let best=Infinity;for(const q of bend)best=Math.min(best,Math.hypot(q.x-x,q.z-z));return best;};
  function rail(side,d,south,north){
    const points=bend.filter(q=>q.z<south&&q.z>north).map(q=>beside(q,side,d));
    return [[points[0][0],south],...points,[points[points.length-1][0],north]];
  }
  function roundedSquare(cx,cz,half,r){
    const points=[];
    for(const [sx,sz,start] of [[1,1,0],[-1,1,90],[-1,-1,180],[1,-1,270]])for(let k=0;k<=6;k++){
      const a=(start+k*15)*RAD;points.push([cx+sx*(half-r)+Math.cos(a)*r,cz+sz*(half-r)+Math.sin(a)*r]);
    }
    return points;
  }
  const trees=[];
  function tree(x,z,scale=1){
    addTree(town,x,z,scale,['leafA','leafB','leafC'][Math.floor(random()*3)]);
    trees.push([x,z]);
  }
  function lamp(x,z,dx,dz){
    town.add(roundGeo,x,3.7,z,.075,7.4,.075,'darkMetal');
    town.box(x+dx*.85,7.35,z+dz*.85,dx?1.8:.09,.09,dz?1.8:.09,'darkMetal');
    town.box(x+dx*1.7,7.28,z+dz*1.7,dx?.62:.26,.10,dz?.62:.26,'lampGlass');
  }
  let built=0;
  function building(x,z,w,d,h,style,shop=false){
    const base=.085,label=BUILDING_LABELS[built++%BUILDING_LABELS.length];
    town.box(x,base+h/2,z,w,h,d,style,label);
    town.box(x,base+h+.22,z,w+.45,.44,d+.45,'concrete',label);
    town.box(x,base+h+.46,z,w-.7,.05,d-.7,'roof');
    town.box(x+w*.16,base+h+1.05,z-d*.12,w*.26,1.2,d*.24,'steel');
    if(shop)town.box(x,base+2,z,w+.26,4,d+.26,'shop',label);
    return label;
  }
  const plan={'-2,-2':'shops','-1,-2':'office','0,-2':'apartment','1,-2':'park','-2,-1':'apartment','-1,-1':'office','0,-1':'curve','1,-1':'shops',
    '-2,0':'park','-1,0':'shops','0,0':'office','1,0':'apartment','-2,1':'office','-1,1':'apartment','0,1':'park','1,1':'shops'};
  for(let ix=-2;ix<2;ix++)for(let iz=-2;iz<2;iz++){
    const cx=ix*64+32,cz=iz*64+32,kind=plan[ix+','+iz];
    if(kind==='curve'){
      const south=cz+25.2,north=cz-25.2;
      town.slab([[cx-25.2,south],...rail(1,HALF,south,north),[cx-25.2,north]],-.02,.085,'paving',WALK,'kerb');
      town.slab([[cx+25.2,south],...rail(-1,HALF,south,north),[cx+25.2,north]],-.02,.085,'paving',WALK,'kerb');
      town.slab([[cx-21.8,south-3.4],...rail(1,HALF+3.2,south-3.4,north+3.4),[cx-21.8,north+3.4]],.07,.097,'grass');
      town.slab([[cx+21.8,south-3.4],...rail(-1,HALF+3.2,south-3.4,north+3.4),[cx+21.8,north+3.4]],.07,.097,'grass');
      for(let n=0,placed=0;placed<16&&n<400;n++){
        const x=cx+(random()-.5)*40,z=cz+(random()-.5)*40;
        if(bendDistance(x,z)<HALF+5||trees.some(t=>Math.hypot(t[0]-x,t[1]-z)<5))continue;
        tree(x,z,.85+random()*.4);placed++;
      }
      for(const q of bend.filter((_,i)=>i%2===0&&i>8&&i<112)){
        const turn=Math.atan2(q.tx,q.tz);
        town.box(q.x,.003,q.z,.16,.022,1.12,'yellow',MEDIAN,turn);
        for(const side of [-1,1]){const [x,z]=beside(q,side,HALF-.45);town.box(x,.003,z,.14,.022,1.12,'white',MARK,turn);}
      }
    }else{
      town.slab(roundedSquare(cx,cz,25.2,3.2),-.02,.085,'paving',WALK,'kerb');
      if(kind==='office'){
        const tall=44+Math.floor(random()*6)*3.4;
        const tower=building(cx-9,cz-8,22,22,tall,'curtainA');building(cx+12,cz+11,16,14,20.4,random()<.5?'curtainB':'concrete',true);
        town.box(cx-9,.085+1.6,cz-8,25,3.2,25,'concrete',tower);
        for(const [dx,dz] of [[12,-12],[-12,13],[4,2]]){town.box(cx+dx,.35,cz+dz,5,.5,1.6,'concrete');town.box(cx+dx,.78,cz+dz,4.6,.6,1.2,'hedge');}
      }else if(kind==='apartment'){
        town.slab(roundedSquare(cx,cz,21.8,2),.07,.097,'grass',LAWN);
        for(const [dz,style] of [[-14,'apartmentA'],[0,'apartmentB'],[14,'apartmentA']])building(cx,cz+dz,34,10.5,23.2+Math.floor(random()*4)*2.9,style);
        for(const dz of [-7,7])town.box(cx,.5,cz+dz,30,.8,.9,'hedge');
      }else if(kind==='shops'){
        const styles=['brick','stucco','concrete','brick'];
        for(const s of [-1,1]){
          for(const dx of [-11,11])building(cx+dx,cz+s*15.5,20,11,6.2+Math.floor(random()*3)*3.1,styles[Math.floor(random()*4)],true);
          building(cx+s*15.5,cz,11,15,6.2+Math.floor(random()*3)*3.1,styles[Math.floor(random()*4)],true);
        }
      }else{
        town.slab(roundedSquare(cx,cz,21.8,2),.07,.097,'grass',LAWN);
        town.box(cx,.10,cz,2.4,.02,43,'paving');town.box(cx,.10,cz,43,.02,2.4,'paving');
        town.add(roundGeo,cx+9,.10,cz-9,5.5,.03,4.2,'water');
        for(const [dx,dz] of [[3,6],[-3,-8],[6,-2.4]]){town.box(cx+dx,.5,cz+dz,1.7,.07,.5,'wood');town.box(cx+dx,.3,cz+dz,1.5,.34,.08,'darkMetal');}
        for(let n=0,placed=0;placed<14&&n<300;n++){
          const x=cx+(random()-.5)*38,z=cz+(random()-.5)*38;
          if(Math.abs(x-cx)<2.6||Math.abs(z-cz)<2.6||Math.hypot(x-cx-9,z-cz+9)<7||trees.some(t=>Math.hypot(t[0]-x,t[1]-z)<4.5))continue;
          tree(x,z,.85+random()*.45);placed++;
        }
      }
    }
    // Street trees and lamps stand on the sidewalk ring of every block.
    for(const s of [-1,1]){
      for(const k of [-12,4,17]){
        if(bendDistance(cx+s*23,cz+k)>HALF+3.5)tree(cx+s*23,cz+k,.9+random()*.25);
        if(bendDistance(cx+k-2,cz+s*23)>HALF+3.5)tree(cx+k-2,cz+s*23,.9+random()*.25);
      }
      for(const k of [-6,20]){
        if(bendDistance(cx+s*24.4,cz+k)>HALF+3)lamp(cx+s*24.4,cz+k,s,0);
        if(bendDistance(cx+k,cz+s*24.4)>HALF+3)lamp(cx+k,cz+s*24.4,0,s);
      }
    }
  }
  // Lane paint stops at junctions. Traffic keeps to the right on both road directions.
  for(const axis of [0,1]){
    const paint=(across,along,w,d,key,label)=>axis===0?town.box(across,.003,along,w,.022,d,key,label):town.box(along,.007,across,d,.022,w,key,label);
    for(const c of centres){
      for(let n=-98;n<=98;n+=1){
        if(closeRoad(n)<9)continue;
        if(axis===1&&((c===0&&Math.abs(n-22)<7.6)||(c===-64&&Math.abs(n-42)<7.6)))continue;
        paint(c,n,.18,1.02,'yellow',MEDIAN);
        if((n+100)%7<3)for(const s of [-1,1])paint(c+s*3.25,n,.15,1.02,'white',MARK);
      }
      for(const j of centres)for(const s of [-1,1]){
        for(let k=-5.8;k<6.2;k+=1.12)paint(c+k,j+s*7.9,.55,1.65,'white',MARK);
        paint(c+s*3,j+(axis?-s:s)*10.1,5.9,.24,'white',MARK);
      }
    }
  }
  // One instanced mesh per lamp colour and road direction, with a twin in the label layer.
  const signals=[],sphere=new THREE.SphereGeometry(.17,10,8),transform=new THREE.Matrix4();
  for(let axis=0;axis<2;axis++){
    const count=centres.length**2*2;
    const lamps=LIGHTS.map(()=>({view:new THREE.InstancedMesh(sphere,new THREE.MeshBasicMaterial({toneMapped:false}),count),
      label:new THREE.InstancedMesh(sphere,new THREE.MeshBasicMaterial({fog:false,toneMapped:false}),count)}));
    let instance=0;
    for(const x of centres)for(const z of centres)for(const s of [1,-1]){
      const bx=axis===0?x+s*2.6:x+s*7,bz=axis===0?z-s*7:z+s*2.6;
      town.box(bx,4.9,bz,axis===0?.54:.46,1.45,axis===0?.46:.54,'darkMetal',HOUSING);
      const px=axis===0?x+s*6.9:x+s*7,pz=axis===0?z-s*7:z+s*6.9;
      town.add(roundGeo,px,2.8,pz,.12,5.6,.12,'darkMetal');
      if(axis===0)town.box(x+s*3.45,5.6,z-s*7,6.9,.15,.15,'darkMetal');else town.box(x+s*7,5.6,z+s*3.45,.15,.15,6.9,'darkMetal');
      lamps.forEach((lamp,i)=>{
        transform.makeTranslation(bx-(axis?s*.23:0),4.9+.42-i*.42,bz+(axis?0:s*.23));
        lamp.view.setMatrixAt(instance,transform);lamp.label.setMatrixAt(instance,transform);
      });
      instance++;
    }
    for(const lamp of lamps){lamp.label.layers.set(LABEL);scene.add(lamp.view,lamp.label);}
    signals.push(lamps);
  }
  scene.add(town.view(materials),town.labels.label());

  const ego=vehicle('#d9d6cd','sedan');scene.add(ego);
  // What each camera covers, as a see-through pyramid from its lens. It is drawn on a layer of
  // its own that only the city view shows, so no vehicle camera ever sees it.
  const SHOW=2,beams=new THREE.Group();ego.add(beams);chase.layers.enable(SHOW);
  mountSpecs.forEach(([name,x,f,h,yaw,pitch,fov],i)=>{
    // Short enough that the city view, which looks from behind the car, stays outside them.
    const reach=Math.abs(yaw)===180?4:yaw?5.5:fov<60?20:fov>110?5.5:10,wide=Math.tan(fov*Math.PI/360)*reach,high=wide*9/16;
    const xyz=[0,0,0,-wide,high,-reach,wide,high,-reach,wide,-high,-reach,-wide,-high,-reach];
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
    geo.setIndex([0,1,2,0,2,3,0,3,4,0,4,1]);
    const colour=new THREE.Color().setHSL(i/mountSpecs.length,.85,.6);
    const cone=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({color:colour,transparent:true,opacity:.09,side:THREE.DoubleSide,depthWrite:false,fog:false}));
    const rim=new THREE.BufferGeometry();rim.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
    rim.setIndex([0,1,0,2,0,3,0,4,1,2,2,3,3,4,4,1]);
    const lines=new THREE.LineSegments(rim,new THREE.LineBasicMaterial({color:colour,transparent:true,opacity:.75,fog:false}));
    const beam=new THREE.Group();beam.add(cone,lines);cone.layers.set(SHOW);lines.layers.set(SHOW);
    beam.position.set(x,h,-f);beam.rotation.order='YXZ';beam.rotation.y=-yaw*Math.PI/180;beam.rotation.x=-pitch*Math.PI/180;
    beams.add(beam);
  });
  // on: whether the pyramids are shown at all; used: which cameras are switched on.
  function showBeams(on,used){beams.visible=!!on;beams.children.forEach((beam,i)=>{beam.visible=!used||!!used[i];});}
  fleet.clear();crowd.clear();
  const cars=[];
  function car(type,colour){
    const index=cars.length,mesh=vehicle(colour,type,CAR_LABELS[index]);
    fleet.set(CAR_ID+index,{type,colour});mesh.userData.id=CAR_ID+index;scene.add(mesh);cars.push(mesh);return mesh;
  }
  const crossA=car('sedan','#17181b'),crossB=car('bus','#2d5ea6'),front=car('suv','#eceef0'),rear=car('hatch','#8a1f28');
  const parked=car('sedan','#b4b8bd'),taxi=car('sedan','#e0862a'),van=car('van','#e6e7e4'),lead=car('sedan','#5d6166');
  const bendCar=car('hatch','#1c2f4f'),parkedSuv=car('suv','#3a3d42'),parkedHatch=car('hatch','#d7d9db');
  // Routes are measured in metres, so corners, gait and resets share one travelled distance.
  const people=[];
  function addWalker(points,speed,start,crossing=0){
    crowd.set(PERSON_ID+people.length,people.length+3);
    const mesh=pedestrian(people.length+3,PERSON_LABELS[people.length]),lengths=points.map(([x,z],i)=>{
      const next=points[(i+1)%points.length];return Math.hypot(next[0]-x,next[1]-z);
    });
    scene.add(mesh);people.push({mesh,points,lengths,total:lengths.reduce((a,b)=>a+b,0),speed,start,crossing,distance:start});
  }
  function blockWalk(x,z,dir,start,speed){
    const points=[[x,z],[x,z+48],[x+48,z+48],[x+48,z]];
    if(dir<0)points.reverse();
    addWalker(points,speed,start);
  }
  blockWalk(8,8,1,13,1.34);blockWalk(-56,8,-1,8,1.14);blockWalk(8,-56,1,39,1.53);blockWalk(-56,-56,-1,65,1.26);
  blockWalk(8,8,-1,112,1.16);blockWalk(-56,8,1,111,1.42);blockWalk(72,8,1,25,1.21);blockWalk(8,-120,1,85,1.40);
  blockWalk(-56,-56,1,150,1.31);blockWalk(8,-56,-1,96,1.22);blockWalk(-120,-56,1,60,1.37);blockWalk(72,-56,-1,140,1.18);
  blockWalk(-56,-120,-1,30,1.29);blockWalk(8,-120,-1,160,1.45);
  addWalker([[11,-12],[11,-50],[15,-50],[15,-12]],1.05,20);
  // crossing 1 walks across the north-south road, crossing 2 across the east-west road.
  addWalker([[-7.7,7.9],[7.7,7.9]],1.58,0,1);addWalker([[7.7,-7.9],[-7.7,-7.9]],1.30,0,1);
  addWalker([[-7.9,-7.7],[-7.9,7.7]],1.42,0,2);addWalker([[7.9,7.7],[7.9,-7.7]],1.36,0,2);
  crowd.set(PERSON_ID+people.length,41);
  const dasher=pedestrian(41,PERSON_LABELS[people.length]);scene.add(dasher);

  const state={x:2,z:31,yaw:0,speed:0,time:0,paused:false,auto:true,scenario:'roam',signal:0,crossSignal:0};
  const script={};
  let route,routeLength=1,progress=0,prevSignal=-1,prevCross=-1;
  const mod=(a,b)=>(a%b+b)%b,clamp=THREE.MathUtils.clamp;
  const straight=[[2,31],[2,16],[2,4],[2,-12],[2,-32],[2,-52]];
  const routes={
    cross:[...straight,[2.6,-58.4],[6,-62],[12,-62],[30,-62]],
    walk:[...straight,[2.6,-58.4],[6,-62],[12,-62],[30,-62]],
    left:[[2,31],[2,16],[2,6],[1,2],[-2,-1.6],[-6,-2],[-21,-2],[-43,-2],[-57,-2],[-61.4,-3.6],[-62,-9],[-62,-23]],
    dash:[...straight,[2,-58]],brake:[...straight,[2,-58]],cutin:[...straight,[2,-58]],
    curve:[[11,2],[16,2],[20.6,.6],[23.2,-3.6],[23.7,-9],...bend.filter((_,i)=>i%10===0&&i>=20&&i<=100).map(q=>beside(q,-1,1.7)),
      [43.7,-55],[44.6,-59.6],[48,-62],[53,-62]]
  };
  // A closed tour of the town, driven round and round: through the main junction three times,
  // up the curved street, and round the outer blocks. Every corner but the one into the curved
  // street is a right turn.
  routes.roam=[[-50,2],[-30,2],[-10,2],[6,2],...routes.curve,
    [57,-62],[61.4,-60.4],[62,-55],[62,-40],[62,-22],[62,-7],[60.4,-2.6],[55,-2],[40,-2],[20,-2],[6,-2],[-6,-2],[-30,-2],[-50,-2],
    [-57,-2],[-61.4,-3.6],[-62,-9],[-62,-30],[-62,-50],[-62,-57],[-60.4,-61.4],[-55,-62],[-30,-62],[-12,-62],
    [-7,-62],[-2.6,-60.4],[-2,-55],[-2,-30],[-2,-12],[-2,12],[-2,30],[-2,50],[-2,57],[-3.6,61.4],[-9,62],[-30,62],[-50,62],
    [-57,62],[-61.4,60.4],[-62,55],[-62,30],[-62,12],[-62,7],[-60.4,2.6],[-55,2]];
  const touring=()=>state.scenario==='roam';
  // ---- The tour. Every moving vehicle, the ego car included, is a driver on a closed route.
  // A driver stops for signals, keeps a gap to whatever stands on its path, and gives way to
  // vehicles that are about to cross that path. Nothing else keeps two cars apart.
  const lap=points=>{
    const c=new THREE.CatmullRomCurve3(points.map(([x,z])=>new V3(x,0,z)),true);c.arcLengthDivisions=1600;c.updateArcLengths();return c;
  };
  const down=bend.filter((_,i)=>i%10===0&&i>=20&&i<=100).reverse().map(q=>beside(q,1,1.7));
  // The ego tour, a clockwise lap of each of the four central blocks, and a lap down the curved street.
  const laps=[routes.roam,
    [[2,-12],[2,-30],[2,-50],[2,-57],[3.6,-61.4],[9,-62],[30,-62],[50,-62],[57,-62],[61.4,-60.4],[62,-55],[62,-30],[62,-7],[60.4,-2.6],[55,-2],[30,-2],[9,-2],[3.6,-3.6],[2,-9]],
    [[-62,50],[-62,30],[-62,12],[-62,7],[-60.4,2.6],[-55,2],[-30,2],[-9,2],[-3.6,3.6],[-2,9],[-2,30],[-2,50],[-2,57],[-3.6,61.4],[-9,62],[-30,62],[-50,62],[-57,62],[-61.4,60.4],[-62,55]],
    [[-62,-12],[-62,-30],[-62,-50],[-62,-57],[-60.4,-61.4],[-55,-62],[-30,-62],[-12,-62],[-7,-62],[-2.6,-60.4],[-2,-55],[-2,-30],[-2,-12],[-2,-7],[-3.6,-2.6],[-9,-2],[-30,-2],[-50,-2],[-57,-2],[-61.4,-3.6],[-62,-9]],
    [[2,50],[2,30],[2,12],[2,9],[3.6,3.6],[9,2],[30,2],[50,2],[57,2],[61.4,3.6],[62,9],[62,30],[62,50],[62,57],[60.4,61.4],[55,62],[30,62],[9,62],[3.6,60.4],[2,55]],
    [[22,-62],[34,-62],[38.7,-60.4],[40.3,-56],...down,[20.3,-7],[18.7,-2.6],[14,-2],[9,-2],[3.6,-3.6],[2,-9],[2,-30],[2,-50],[2,-57],[3.6,-61.4],[9,-62]]
  ].map(lap);
  // Earlier in this list means right of way: a driver gives way only to those listed before it.
  const drivers=[[crossA,0,.47,5.6],[crossB,4,.12,4.6],[front,1,.42,5.2],[van,1,.78,5.0],[rear,3,.6,5.4],[taxi,2,.2,5.6],[lead,5,.55,5.3],[bendCar,5,.02,5.0]]
    .map(([mesh,k,start,cruise],rank)=>({mesh,rank,curve:laps[k],length:laps[k].getLength(),start,cruise,half:mesh.userData.dims.l/2,progress:0,speed:0}));
  const egoDriver={mesh:null,rank:99,curve:laps[0],length:laps[0].getLength(),start:0,cruise:6.1,half:ego.userData.dims.l/2,progress:0,speed:0};
  drivers.push(egoDriver);
  // ---- What the ego car knows of the others when it drives itself. Once the perception has
  // reported (see()), the ego car stops and gives way for the vehicles and pedestrians its
  // cameras found, where they were found, and no longer for where they really are. Signals and
  // the route are still simply known. Each object is followed by its id for up to a second, which
  // gives its speed; one that is not found again is forgotten after 0.6 s.
  const sense={on:false,sighted:true,tracks:new Map()};
  function see(objects,sighted=true){
    sense.on=true;sense.sighted=!!sighted;
    const sin=Math.sin(state.yaw),cos=Math.cos(state.yaw),now=state.time;
    for(const o of objects){
      const car=o.cls===PX.car;if(!car&&o.cls!==PX.person)continue;
      const key=(car?'car':'person')+o.paint,x=state.x+o.x*cos+o.f*sin,z=state.z+o.x*sin-o.f*cos;
      let t=sense.tracks.get(key);if(!t){t={car,trail:[]};sense.tracks.set(key,t);}
      t.trail.push({at:now,x,z});while(t.trail.length>2&&now-t.trail[1].at>=1)t.trail.shift();
      t.x=x;t.z=z;t.seen=now;
      if(car){t.half=VEHICLES[vehicleOf(o.paint).type].l/2;t.axis=Number.isFinite(o.heading)?o.heading+state.yaw:null;}
    }
    for(const [key,t] of sense.tracks)if(now-t.seen>.6)sense.tracks.delete(key);
  }
  // The same as obstacles() and the others' coming places, from what was seen.
  function sensed(){
    const hazards=[],moving=[];
    for(const t of sense.tracks.values()){
      const first=t.trail[0],last=t.trail[t.trail.length-1],span=last.at-first.at;
      const vx=span>=.4?(last.x-first.x)/span:0,vz=span>=.4?(last.z-first.z)/span:0,speed=Math.hypot(vx,vz);
      if(t.car){
        // A car whose axis is not known is taken as a disc as wide as it is long.
        if(t.axis===null)hazards.push([t.x,t.z,Math.max(1.9,t.half)]);
        else{const reach=t.half-.9,ax=Math.sin(t.axis),az=-Math.cos(t.axis);for(const k of [-1,0,1])hazards.push([t.x+ax*reach*k,t.z+az*reach*k,1.9]);}
        if(speed>.8)moving.push({x:t.x,z:t.z,vx,vz});
      }else{
        // Someone who has stood still for a second is waiting for the car: only the place where they stand counts.
        const waiting=span>=.9&&speed<.25;
        hazards.push([t.x,t.z,waiting?1:2.1]);
        if(!waiting&&speed>.25)hazards.push([t.x+vx*1.3,t.z+vz*1.3,2.1]);
      }
    }
    return {hazards,moving};
  }
  // Metres along the ego path to the nearest thing seen, or to where a moving car seen will cross it.
  function seenGap(d){
    const view=sensed();let gap=firstHit(d.path,view.hazards);
    for(const c of view.moving){
      const rx=c.x-d.x,rz=c.z-d.z;
      if(rx*d.tx+rz*d.tz<0&&Math.abs(rx*d.tz-rz*d.tx)<2.5)continue;
      const coming=[];for(let t=.5;t<=4;t+=.5)coming.push([c.x+c.vx*t,c.z+c.vz*t,1.9]);
      gap=Math.min(gap,firstHit(d.path,coming));
    }
    return gap;
  }
  function place(d){
    const u=d.progress/d.length,p=d.curve.getPointAt(u),v=d.curve.getTangentAt(u);
    d.x=p.x;d.z=p.z;d.tx=v.x;d.tz=v.z;d.yaw=Math.atan2(v.x,-v.z);
    if(d.mesh){d.mesh.position.set(p.x,0,p.z);d.mesh.rotation.y=-d.yaw;}
  }
  // Metres to the stop line of a signal that is not green, on the road the driver is on.
  function redAhead(d){
    const ns=Math.abs(d.tz)>.93;
    if(!ns&&Math.abs(d.tx)<=.93||closeRoad(ns?d.x:d.z)>5.6)return Infinity;
    const light=ns?state.signal:state.crossSignal;
    if(light===2)return Infinity;
    const at=ns?d.z:d.x,dir=Math.sign(ns?d.tz:d.tx);
    for(const c of centres){
      const gap=(c-at)*dir-10.5-d.half;
      // Amber is run only when the car can no longer stop comfortably.
      if(gap>-.6&&gap<26&&(light===0||gap>d.speed*d.speed/8))return gap;
    }
    return Infinity;
  }
  // What stands in the way: vehicle bodies, parked cars, and people where they are and where
  // their next steps take them.
  function obstacles(d){
    const hazards=[];
    for(const o of drivers)if(o!==d){
      const span=o.half-.9;
      for(const k of [-1,0,1])hazards.push([o.x+o.tx*span*k,o.z+o.tz*span*k,1.9]);
    }
    for(const c of [parked,parkedSuv,parkedHatch]){
      const span=c.userData.dims.l/2-.9,sin=Math.sin(c.rotation.y),cos=Math.cos(c.rotation.y);
      for(const k of [-1,0,1])hazards.push([c.position.x+sin*span*k,c.position.z+cos*span*k,1.9]);
    }
    for(const p of people){
      // Someone who has stopped to let a vehicle by is not waited for in turn.
      if(p.held>1)continue;
      const x=p.mesh.position.x,z=p.mesh.position.z;hazards.push([x,z,2.1]);
      if(p.vx||p.vz)hazards.push([x+p.vx*1.3,z+p.vz*1.3,2.1]);
    }
    return hazards;
  }
  const firstHit=(path,hazards)=>{
    for(const [px,pz,s] of path)for(const [x,z,r] of hazards)if(Math.hypot(x-px,z-pz)<r)return s;
    return Infinity;
  };
  // Each driver looks at where the others will be over the next four seconds. If such a place
  // lies on its path it gives way, unless the other must give way to it too: then the one
  // earlier in the list goes first. A car following in the same lane is not given way to.
  function lookAhead(){
    for(const d of drivers){
      const reach=d.speed*d.speed/8+15+d.half;d.path=[];d.coming=[];
      for(let s=d.half+.7;s<=reach;s+=1){
        const p=d.mesh||state.auto?d.curve.getPointAt(mod(d.progress+s,d.length)/d.length):{x:d.x+d.tx*s,z:d.z+d.tz*s};
        d.path.push([p.x,p.z,s]);
      }
      if(d.speed>.6)for(let t=.5;t<=4;t+=.5){
        const s=d.speed*t,p=d.mesh||state.auto?d.curve.getPointAt(mod(d.progress+s,d.length)/d.length):{x:d.x+d.tx*s,z:d.z+d.tz*s};
        d.coming.push([p.x,p.z,1.9]);
      }
    }
    const meets=drivers.map(d=>drivers.map(o=>{
      if(o===d||!o.coming.length)return Infinity;
      const rx=o.x-d.x,rz=o.z-d.z;
      if(rx*d.tx+rz*d.tz<0&&Math.abs(rx*d.tz-rz*d.tx)<2.5)return Infinity;
      return firstHit(d.path,o.coming);
    }));
    drivers.forEach((d,i)=>{
      d.give=Infinity;
      drivers.forEach((o,j)=>{if(meets[i][j]<Infinity&&!(meets[j][i]<Infinity&&d.rank<o.rank))d.give=Math.min(d.give,meets[i][j]);});
    });
  }
  // Which way a route turns just ahead: -1 left, 1 right, 0 straight on. A bend in the curved
  // street is too gentle to count; a junction corner is not.
  function turning(path,length,at,closed){
    const u=s=>{const k=at+s;return (closed?mod(k,length):clamp(k,0,length))/length;};
    const now=path.getTangentAt(u(0));
    for(const [from,to,least] of [[0,12,.7],[0,24,.9],[-4,5,.62]]){
      const a=from?path.getTangentAt(u(from)):now,b=path.getTangentAt(u(to)),cross=a.x*b.z-a.z*b.x;
      if(Math.abs(cross)>least||a.x*b.x+a.z*b.z<0)return cross>0?1:-1;
    }
    return 0;
  }
  const flash=()=>mod(state.time*1.4,1)<.5;
  function drive(d,dt){
    const L=d.length,soon=d.curve.getTangentAt(mod(d.progress+7,L)/L);
    // Slower into corners.
    let target=d.tx*soon.x+d.tz*soon.z<.86?Math.min(3.8,d.cruise):d.cruise;
    const stop=redAhead(d);if(stop<Infinity)target=Math.min(target,Math.sqrt(2*3*Math.max(0,stop)));
    const seeing=!d.mesh&&sense.on,gap=seeing?seenGap(d):Math.min(d.give,firstHit(d.path,obstacles(d)));
    if(gap<Infinity)target=Math.min(target,Math.sqrt(2*4.5*Math.max(0,gap-d.half-3.5)));
    // With no camera looking forward the ego car does not move.
    if(seeing&&!sense.sighted)target=0;
    d.speed+=clamp(target-d.speed,-8*dt,2.4*dt);
    d.progress=mod(d.progress+d.speed*dt,L);place(d);
    d.turn=turning(d.curve,L,d.progress,true);
    if(d.mesh){d.mesh.userData.brake(d.speed<.3||target<d.speed-.5);d.mesh.userData.blink(d.turn,flash());}
  }
  function tourTraffic(dt){
    // The ego car may be driven by hand: the others see it where it actually is.
    egoDriver.x=state.x;egoDriver.z=state.z;egoDriver.tx=Math.sin(state.yaw);egoDriver.tz=-Math.cos(state.yaw);egoDriver.speed=state.speed;
    lookAhead();
    if(dt>0)for(const d of drivers)if(d.mesh)drive(d,dt);
  }
  function reset(mode){
    if(!routes[mode])mode='cross';
    state.scenario=mode;
    route=new THREE.CatmullRomCurve3(routes[mode].map(([x,z])=>new V3(x,0,z)),mode==='roam');routeLength=route.getLength();
    const origin=route.getPointAt(0),aim=route.getTangentAt(0);
    Object.assign(state,{x:origin.x,z:origin.z,yaw:Math.atan2(aim.x,-aim.z),speed:0,time:0,signal:0,crossSignal:0});
    progress=0;prevSignal=-1;prevCross=-1;sense.tracks.clear();
    Object.assign(script,{lead:0,stage:0,hold:0,merge:0,cruise:6,run:false,bend:.93});
    const starts=mode==='cross'?[-17,23]:[-28,28];
    crossA.position.set(starts[0],0,2.05);crossB.position.set(starts[1],0,-2.05);
    crossA.visible=crossB.visible=mode!=='curve';
    front.position.set(4.95,0,mode==='cutin'?26:13.4);front.rotation.y=0;front.visible=mode!=='dash';
    rear.position.set(4.9,0,45);rear.visible=mode!=='dash';
    parked.position.set(-5.05,0,-18);parked.rotation.y=-Math.PI;
    parkedSuv.position.set(-5.1,0,-40);parkedSuv.rotation.y=-Math.PI;
    parkedHatch.position.set(-30,0,5.1);parkedHatch.rotation.y=-Math.PI/2;
    taxi.position.set(-2,0,-38);taxi.rotation.y=Math.PI;taxi.visible=mode!=='left';
    van.position.set(5.35,0,-26);van.visible=mode==='dash';
    lead.position.set(2,0,19);lead.visible=mode==='brake';
    bendCar.visible=mode==='curve';
    dasher.visible=mode==='dash';dasher.position.set(7.7,.09,-29.7);dasher.rotation.y=Math.PI/2;dasher.userData.walk(0);
    rear.rotation.y=van.rotation.y=lead.rotation.y=0;
    if(mode==='roam'){
      for(const d of drivers){d.progress=d.start*d.length;d.speed=0;place(d);if(d.mesh)d.mesh.visible=true;}
      dasher.visible=false;
    }
    for(const c of cars){c.userData.brake(false);c.userData.blink(0,false);}
    state.blink=0;ego.userData.blink(0,false);
    for(const w of people){w.distance=w.start;w.held=0;}
    updateActors(0);placeEgo();
  }
  function placeEgo(){
    ego.position.set(state.x,0,state.z);ego.rotation.y=-state.yaw;
    sun.target.position.set(state.x,0,state.z);sun.position.copy(sun.target.position).add(sunOffset);
  }
  // Feet rest on the asphalt inside a roadway and on the raised sidewalk elsewhere.
  const footing=(x,z)=>Math.min(closeRoad(x),closeRoad(z))<6.8||bendDistance(x,z)<HALF?.015:.09;
  // A walker does not step into the side of a vehicle.
  function blocked(w,dt){
    const m=w.mesh,fx=-Math.sin(m.rotation.y),fz=-Math.cos(m.rotation.y),x=m.position.x+fx*.7,z=m.position.z+fz*.7;
    let near=false;
    // On the tour the vehicles are the drivers; in a scripted scene, every visible car and the ego car.
    const bodies=touring()?drivers:[...cars.filter(c=>c.visible).map(c=>({x:c.position.x,z:c.position.z,tx:-Math.sin(c.rotation.y),tz:-Math.cos(c.rotation.y),half:c.userData.dims.l/2})),
      {x:state.x,z:state.z,tx:Math.sin(state.yaw),tz:-Math.cos(state.yaw),half:egoDriver.half}];
    for(const d of bodies){
      const span=d.half-.3;
      for(let k=-1;k<=1&&!near;k+=.25)near=Math.hypot(d.x+d.tx*span*k-x,d.z+d.tz*span*k-z)<1.25;
      if(near)break;
    }
    w.held=near?(w.held||0)+dt:0;
    return near;
  }
  function updateWalkers(dt){
    for(const w of people){
      const mesh=w.mesh;
      const atKerb=w.crossing&&(w.distance===0||w.distance===w.lengths[0]);
      const wait=w.crossing===1?state.signal!==0:state.crossSignal!==0;
      let delta=atKerb&&wait?0:w.speed*dt;
      if(w.crossing){
        // Finish a crossing already started and wait at the next kerb.
        const toKerb=w.distance<w.lengths[0]?w.lengths[0]-w.distance:w.total-w.distance;
        delta=Math.min(delta,toKerb);
      }
      if(delta>0&&blocked(w,dt))delta=0;
      w.distance=(w.distance+delta)%w.total;
      let index=0,d=w.distance;
      while(index<w.lengths.length-1&&d>=w.lengths[index])d-=w.lengths[index++];
      const [x,z]=w.points[index],[nx,nz]=w.points[(index+1)%w.points.length];
      const t=d/w.lengths[index];
      const px=x+(nx-x)*t,pz=z+(nz-z)*t;
      mesh.position.set(px,footing(px,pz),pz);
      mesh.rotation.y=Math.atan2(x-nx,z-nz);
      const pace=delta>0&&dt>0?w.speed/w.lengths[index]:0;w.vx=(nx-x)*pace;w.vz=(nz-z)*pace;
      mesh.userData.walk(delta>0?w.distance*5.4:0);
    }
    if(dasher.visible){
      // Hidden behind the parked van until the ego car is close, then runs across the road.
      if(!script.run&&state.z<-9)script.run=true;
      if(script.run&&dasher.position.x>-7.7){
        dasher.position.x-=3.4*dt;dasher.position.y=footing(dasher.position.x,dasher.position.z);
        dasher.userData.walk(dasher.position.x*4.2,.85);
      }else dasher.userData.walk(0);
    }
  }
  // True while the nose of a vehicle, this far from the junction centre, is at the stop line.
  const atLine=(distance,c)=>{const nose=distance-c.userData.dims.l/2;return nose>10.4&&nose<12.2;};
  // A scripted car moves only while nobody walks, and no vehicle stands, just ahead of it.
  function free(c){
    const fx=-Math.sin(c.rotation.y),fz=-Math.cos(c.rotation.y),half=c.userData.dims.l/2;
    const ahead=(x,z,reach,wide)=>{const dx=x-c.position.x,dz=z-c.position.z,along=dx*fx+dz*fz-half;return along>-.4&&along<reach&&Math.abs(dx*fz-dz*fx)<wide;};
    // A walker who has stood waiting for a vehicle is not waited for in turn.
    for(const w of people)if(!(w.held>1)&&ahead(w.mesh.position.x,w.mesh.position.z,4.5,1.8))return false;
    for(const o of cars)if(o!==c&&o.visible&&ahead(o.position.x,o.position.z,o.userData.dims.l/2+2.6,1.7))return false;
    return !ahead(state.x,state.z,5,1.7);
  }
  function updateActors(dt){
    const mode=state.scenario,sudden=mode==='dash'||mode==='brake'||mode==='cutin';
    const phase=mod(state.time+(mode==='left'?8:sudden?6.5:0),14);
    const signal=phase<6.4?0:phase<12.4?2:phase<13.6?1:0;
    const crossSignal=phase<4.8?2:phase<5.9?1:0;
    state.signal=signal;state.crossSignal=crossSignal;
    if(signal!==prevSignal||crossSignal!==prevCross){
      signals.forEach((lamps,axis)=>lamps.forEach((lamp,i)=>{
        const on=i===(axis?crossSignal:signal);
        lamp.view.material.color.set(on?LIGHTS[i]:'#2a302f');lamp.label.material.color.set(on?LIGHTS[i]:HOUSING);
      }));
      prevSignal=signal;prevCross=crossSignal;
    }
    if(touring()){tourTraffic(dt);updateWalkers(dt);return;}
    [crossA,crossB].forEach((c,i)=>{
      if(!c.visible)return;
      const dir=i?-1:1;
      c.rotation.y=-dir*Math.PI/2;
      if((crossSignal===2||!atLine(-dir*c.position.x,c))&&free(c))c.position.x+=dir*dt*(i?4.3:5.3);
      if(c.position.x*dir>58)c.position.x=-dir*54;
    });
    const waiting=c=>signal!==2&&atLine(c.position.z,c);
    if(mode==='cutin'){
      // Passes in the next lane, then pulls in close ahead and slows down.
      if(script.stage===0&&front.position.z<-13)script.stage=1;
      if(script.stage===1){
        script.merge=Math.min(1,script.merge+dt/1.6);
        const t=script.merge*script.merge*(3-2*script.merge),side=-(4.95-2)*6*script.merge*(1-script.merge)/1.6;
        front.position.x=4.95-(4.95-2)*t;front.rotation.y=-Math.atan2(side,script.cruise);
        if(script.merge>=1){script.stage=2;script.hold=3.2;front.rotation.y=0;}
      }
      const target=script.stage===2?4.2:6;
      if(script.stage===2&&(script.hold-=dt)<=0)script.stage=3;
      script.cruise+=clamp(target-script.cruise,-3*dt,1.6*dt);front.userData.brake(script.stage===2);
      // Pulling in to the left, with the indicator on from a little before.
      front.userData.blink(script.stage===1||script.stage===0&&front.position.z<-4?-1:0,flash());
      if(!waiting(front)&&free(front))front.position.z-=dt*script.cruise;
    }else if(front.visible&&!waiting(front)&&free(front))front.position.z-=dt*3.7;
    if(front.position.z<-84)front.position.z=49;
    if(rear.visible&&!waiting(rear)&&free(rear))rear.position.z-=dt*3.65;
    if(rear.position.z<-70)rear.position.z=59;
    if(taxi.visible){
      if((signal===2||!atLine(-taxi.position.z,taxi))&&free(taxi))taxi.position.z+=dt*4.6;
      if(taxi.position.z>70)taxi.position.z=-80;
    }
    if(lead.visible){
      // Drives ahead in the ego lane, then brakes to a stop without warning.
      let target=6.3;
      if(waiting(lead)||!free(lead))target=0;
      if(script.stage===0&&lead.position.z<-22){script.stage=1;script.hold=2.6;}
      if(script.stage===1){target=0;if(script.lead<.05&&(script.hold-=dt)<=0)script.stage=2;}
      script.lead+=clamp(target-script.lead,-(script.stage===1?8.5:6)*dt,2.6*dt);
      lead.position.z-=script.lead*dt;lead.userData.brake(target===0);
    }
    if(bendCar.visible){
      // Oncoming traffic on the curved street. It waits at the south end to turn out.
      script.bend=Math.max(.12,script.bend-5*dt/curve.getLength());
      const p=curve.getPointAt(script.bend),t=curve.getTangentAt(script.bend);
      bendCar.position.set(p.x+t.z*1.7,0,p.z-t.x*1.7);bendCar.rotation.y=-Math.atan2(-t.x,t.z);
      bendCar.userData.brake(script.bend<=.12);
    }
    updateWalkers(dt);
  }
  // Distance along the route to the nearest vehicle or pedestrian standing in the ego path.
  function clearance(){
    const reach=Math.min(routeLength-progress,state.speed*state.speed/8+17),hazards=sense.on?sensed().hazards:[];
    if(!sense.on)for(const c of cars)if(c.visible){
      const span=c.userData.dims.l/2-.9,sin=Math.sin(c.rotation.y),cos=Math.cos(c.rotation.y);
      for(const k of [-1,0,1])hazards.push([c.position.x+sin*span*k,c.position.z+cos*span*k,1.9]);
    }
    if(!sense.on)for(const w of people)if(!(w.held>1))hazards.push([w.mesh.position.x,w.mesh.position.z,2.1]);
    if(!sense.on&&dasher.visible)hazards.push([dasher.position.x,dasher.position.z,2.3]);
    for(let s=3;s<=reach;s+=1){
      const p=route.getPointAt((progress+s)/routeLength);
      for(const [x,z,r] of hazards)if(Math.hypot(x-p.x,z-p.z)<r)return s;
    }
    return Infinity;
  }
  const onRoad=(x,z)=>Math.min(closeRoad(x),closeRoad(z))<6.65&&Math.max(Math.abs(x),Math.abs(z))<97||bendDistance(x,z)<HALF-.9;
  function step(dt,keys){
    if(state.paused)return;
    state.time+=dt;updateActors(dt);
    if(state.auto&&touring()){
      drive(egoDriver,dt);
      state.x=egoDriver.x;state.z=egoDriver.z;state.yaw=egoDriver.yaw;state.speed=egoDriver.speed;state.blink=egoDriver.turn;
    }else if(state.auto){
      const point=route.getPointAt(progress/routeLength);
      const stopLine=point.z-12.8,approaching=point.z>10&&point.z<33&&point.x>0&&state.scenario!=='curve';
      let target=state.scenario==='left'?5.4:state.scenario==='curve'?5.2:6.1;
      if(approaching&&state.signal!==2)target=Math.min(target,Math.sqrt(2*3*Math.max(0,stopLine)));
      const gap=clearance();
      if(gap<Infinity)target=Math.min(target,Math.sqrt(2*4.5*Math.max(0,gap-5.8)));
      if(sense.on&&!sense.sighted)target=0;
      state.speed+=clamp(target-state.speed,-8*dt,2.4*dt);
      progress=Math.min(routeLength,progress+state.speed*dt);
      const p=route.getPointAt(progress/routeLength),v=route.getTangentAt(progress/routeLength);
      state.x=p.x;state.z=p.z;state.yaw=Math.atan2(v.x,-v.z);state.blink=turning(route,routeLength,progress,false);
      if(progress>=routeLength-.01){reset(state.scenario);return;}
    }else{
      const throttle=(keys.has('up')?1:0)-(keys.has('down')?1:0);
      if(keys.has('brake'))state.speed*=Math.exp(-5.5*dt);
      else if(throttle)state.speed=clamp(state.speed+throttle*(state.speed*throttle<0?8:4)*dt,-5.5,15);
      else state.speed*=Math.exp(-.70*dt);
      const steer=Number(keys.has('right'))-Number(keys.has('left'));
      state.yaw+=steer*state.speed*dt*.14/(1+Math.abs(state.speed)*.052);state.blink=steer;
      const x=state.x+Math.sin(state.yaw)*state.speed*dt,z=state.z-Math.cos(state.yaw)*state.speed*dt;
      if(onRoad(x,z)){state.x=x;state.z=z;}else state.speed=0;
    }
    ego.userData.brake(state.auto&&state.speed<.3);ego.userData.blink(state.blink,flash());state.flash=flash();
    placeEgo();
  }
  function draw(){
    const f=Math.sin(state.yaw),c=Math.cos(state.yaw);
    // Low enough to pass under the signal heads that hang over each lane.
    chase.position.set(state.x-f*8.2,3.55,state.z+c*8.2);
    chase.lookAt(state.x+f*12,1.1,state.z-c*12);
    renderer.shadowMap.needsUpdate=true;
    renderer.render(scene,chase);
  }
  // What is really there, for checking the perception against.
  function truth(){
    return {cars:cars.filter(c=>c.visible).map(c=>({x:c.position.x,z:c.position.z,yaw:c.rotation.y,id:c.userData.id,type:c.userData.type})),
      people:[...people.map(w=>w.mesh),dasher].filter(m=>m.visible).map(m=>({x:m.position.x,z:m.position.z})),trees};
  }
  reset('roam');
  return {renderer,scene,ego,state,step,draw,reset,truth,showBeams,see};
}
