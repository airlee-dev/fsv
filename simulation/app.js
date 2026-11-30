'use strict';
const $=id=>document.getElementById(id);
function startSimulator(){
  const world=createWorld($('city')),nav=createNavigation($('nav'));
  const widthSelect=$('resolution'),formats=new Map([[176,100],[320,180],[640,360],[1280,720]]);
  const limit=world.renderer.capabilities.maxTextureSize;
  for(const option of widthSelect.options){
    const w=Number(option.value),columns=Math.min(4,Math.floor(limit/w));
    option.disabled=!columns||Math.ceil(mountSpecs.length/columns)*formats.get(w)>limit;
  }
  // ?w=320 in the address starts at that camera width.
  const asked=new URLSearchParams(location.search).get('w');
  if(asked&&formats.has(Number(asked)))widthSelect.value=String(Number(asked));
  if(!widthSelect.selectedOptions[0]||widthSelect.selectedOptions[0].disabled)widthSelect.value='320';
  const initialWidth=Number(widthSelect.value);
  let rig=makeRig(world,initialWidth,formats.get(initialWidth));
  const keys=new Set(),enabled=rig.mounts.map(()=>true);
  let big=0,last=0,scanTime=-1000,force=true,lastResult=null,lastImages=null,captures=0,rate=0;
  const beamBox=$('beams');
  function showBeams(){world.showBeams(beamBox.checked,enabled);}
  beamBox.onchange=()=>{showBeams();beamBox.blur();};showBeams();
  // Measurement error put in on purpose: see setNoise in vision.js.
  const noiseSelect=$('noise');
  noiseSelect.onchange=()=>{rig.analyse.setNoise(noiseSelect.value);force=true;noiseSelect.blur();};
  const labelView=$('labelView');
  labelView.onchange=()=>{force=true;labelView.blur();};
  const colours={5:'#4be6ff',6:'#fb96c9',7:'#ff5259',8:'#ffca47',9:'#54f48e',10:'#b0ed7c'};
  const names={5:L('차량'),6:L('보행자'),7:L('빨간불'),8:L('노란불'),9:L('초록불'),10:L('나무')};
  const cards=rig.mounts.map((m,i)=>{
    const tile=document.createElement('div');tile.className='tile';
    const preview=document.createElement('button');preview.className='preview';preview.title=L(m.name)+L(' 확대');
    const canvas=document.createElement('canvas');canvas.width=rig.width;canvas.height=rig.height;
    preview.append(canvas);
    const foot=document.createElement('div');foot.className='tilefoot';
    const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=true;
    check.setAttribute('aria-label',L(m.name)+L(' 카메라 사용'));
    label.append(check,document.createTextNode(L(m.name)));foot.append(label);tile.append(preview,foot);$('cameras').append(tile);
    check.onchange=()=>{enabled[i]=check.checked;tile.classList.toggle('off',!check.checked);showBeams();force=true;check.blur();};
    preview.onclick=()=>{big=i;$('zoom').showModal();drawBig();};
    return {canvas,ctx:canvas.getContext('2d'),check};
  });
  function drawBig(){
    if(!$('zoom').open)return;
    const canvas=$('zoomImage');
    if(canvas.width!==rig.width||canvas.height!==rig.height){canvas.width=rig.width;canvas.height=rig.height;}
    $('zoomTitle').textContent=L(rig.mounts[big].name)+' · '+rig.width+' × '+rig.height;
    const c=canvas.getContext('2d');c.drawImage(cards[big].canvas,0,0);
    const font=Math.max(9,Math.round(rig.width/55));
    c.font='600 '+font+'px sans-serif';
    if(enabled[big])for(const b of lastResult?.boxes[big]||[]){
      if(!b.point&&b.cls!==PX.car)continue;
      const label=names[b.cls],w=c.measureText(label).width+6,y=Math.max(font+4,b.roofY??b.minY);
      c.fillStyle='#152530';c.fillRect(b.minX,y-font-3,w,font+3);
      c.fillStyle=colours[b.cls];c.fillText(label,b.minX+3,y-2);
    }
  }
  widthSelect.onchange=()=>{
    const width=Number(widthSelect.value);
    if(width===rig.width)return;
    const updated=makeRig(world,width,formats.get(width));rig.dispose();rig=updated;rig.analyse.setNoise(noiseSelect.value);
    for(const {canvas} of cards){canvas.width=rig.width;canvas.height=rig.height;}
    lastResult=null;lastImages=null;rate=0;scanTime=-1000;force=true;
  };
  $('close').onclick=()=>$('zoom').close();
  function paintFeeds(images,boxes){
    for(let i=0;i<cards.length;i++){
      const ctx=cards[i].ctx;
      if(!enabled[i]){ctx.fillStyle='#25343b';ctx.fillRect(0,0,rig.width,rig.height);continue;}
      ctx.putImageData(images[i],0,0);
      for(const b of boxes[i]){
        if(!b.point&&b.cls!==PX.car)continue;
        ctx.strokeStyle=colours[b.cls];ctx.lineWidth=Math.max(1,rig.width/240);
        const top=b.roofY??b.minY,bottom=b.tyreY??b.maxY;
        ctx.strokeRect(b.minX-.5,top-.5,b.w+1,bottom-top+2);
      }
    }
    drawBig();
  }
  function hud(){
    $('auto').textContent=world.state.auto?L('직접 운전'):L('자동 주행 재시작');
    $('auto').setAttribute('aria-pressed',String(!world.state.auto));
    $('mode').textContent=world.state.auto?L('자동 주행'):L('직접 운전');
    $('pause').textContent=world.state.paused?L('다시 재생'):L('일시정지');
  }
  function reset(mode){
    keys.clear();world.reset(mode);rig.analyse.forget();force=true;scanTime=-1000;hud();
  }
  $('scenario').onchange=()=>reset($('scenario').value);
  $('reset').onclick=()=>reset(world.state.scenario);
  $('auto').onclick=()=>{world.state.auto=!world.state.auto;if(world.state.auto)reset(world.state.scenario);hud();};
  $('pause').onclick=()=>{world.state.paused=!world.state.paused;keys.clear();force=true;hud();};
  function setTop(value){nav.setTop(value);$('top').setAttribute('aria-pressed',String(value));$('chase').setAttribute('aria-pressed',String(!value));}
  $('top').onclick=()=>setTop(true);$('chase').onclick=()=>setTop(false);
  // The options of the navigation view. Each takes effect at the next scan.
  $('navOptions').onclick=()=>{const menu=$('navMenu');menu.hidden=!menu.hidden;$('navOptions').setAttribute('aria-expanded',String(!menu.hidden));};
  for(const box of $('navMenu').querySelectorAll('input'))box.onchange=()=>{nav.setOption(box.dataset.option,box.checked);force=true;box.blur();};
  function press(action){
    if(world.state.paused)return;
    if(world.state.auto){world.state.auto=false;hud();}
    keys.add(action);
  }
  const codes={KeyW:'up',ArrowUp:'up',KeyS:'down',ArrowDown:'down',KeyA:'left',ArrowLeft:'left',KeyD:'right',ArrowRight:'right',Space:'brake'};
  window.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey||$('zoom').open||/^(INPUT|SELECT)$/.test(e.target.tagName))return;
    if(e.code==='Space'&&e.target.tagName==='BUTTON')return;
    const action=codes[e.code];if(action){e.preventDefault();press(action);}
  });
  window.addEventListener('keyup',e=>{if(codes[e.code])keys.delete(codes[e.code]);});
  window.addEventListener('blur',()=>keys.clear());
  document.querySelectorAll('[data-key]').forEach(b=>{
    b.onpointerdown=e=>{e.preventDefault();b.setPointerCapture(e.pointerId);press(b.dataset.key);};
    b.onlostpointercapture=()=>keys.delete(b.dataset.key);
  });
  function frame(now){
    const dt=last?Math.min((now-last)/1000,.12):0;last=now;world.step(dt,keys);
    if(force||(!world.state.paused&&now-scanTime>=105)){
      const interval=now-scanTime;
      rig.analyse.still=world.state.paused;
      const shot=rig.capture(enabled),result=rig.analyse(shot.labels,enabled,world.state.yaw);
      lastImages=shot;lastResult=result;captures++;
      // The ego car drives by what was just seen. The three cameras that look forward are the first three.
      world.see(result.objects,enabled[0]||enabled[1]||enabled[2]);
      // With every camera off the car sees nothing, and remembered ground is not shown either.
      nav.update(result,world.state,now,enabled.some(Boolean)?shot:null,rig.mounts);paintFeeds(labelView.checked?shot.labels:shot.frames,result.boxes);
      const count=cls=>result.objects.filter(o=>o.cls===cls).length;
      $('cars').textContent=count(5);$('people').textContent=count(6);$('trees').textContent=count(PX.tree);
      const states=[PX.red,PX.amber,PX.green].map(cls=>[names[cls],count(cls)]);
      $('lights').textContent=states.reduce((sum,[,n])=>sum+n,0);
      $('lampStates').textContent=states.filter(([,n])=>n).map(([name,n])=>name+' '+n).join(' · ');
      if(!force && !world.state.paused && interval>0)rate=rate?rate*.78+1000/interval*.22:1000/interval;
      const active=enabled.filter(Boolean).length;
      const frequency=world.state.paused?L('일시정지'):(active&&rate?rate.toFixed(1):'0')+' Hz';
      $('metrics').textContent=active+' / '+rig.mounts.length+L('대 연결')+' · '+frequency;
      scanTime=now;force=false;
    }
    $('speed').textContent=Math.round(Math.abs(world.state.speed)*3.6);
    world.draw();nav.draw(now);requestAnimationFrame(frame);
  }
  hud();requestAnimationFrame(frame);
  return {world,enabled,get captures(){return captures;},get observation(){return lastResult;},get images(){return lastImages;}};
}
let simulator;
const failed=error=>{$('error').hidden=false;$('error').textContent=L('3D 화면을 열지 못했습니다. Chrome 또는 Edge의 그래픽 가속을 확인하세요. ')+error.message;console.error(error);};
// The photographs are decoded first, because the city is built from them in one go.
Promise.all([loadPhotos(),loadKernel()]).then(()=>{simulator=startSimulator();}).catch(failed);
