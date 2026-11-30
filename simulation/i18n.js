'use strict';
// Korean is written in the page itself. English is looked up here by the Korean text, or by
// the key in data-i18n where the text holds markup.
// The language of the computer: the first of the browser's preferred languages that is Korean or English.
function detected(){
  const wanted=(navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language||'en']);
  for(const tag of wanted){
    const code=String(tag).toLowerCase();
    if(code.startsWith('ko'))return 'ko';
    if(code.startsWith('en'))return 'en';
  }
  return 'en';
}
const LANG=(()=>{
  const asked=new URLSearchParams(location.search).get('lang');
  let kept=null;try{kept=localStorage.getItem('lang');}catch(error){}
  // A value that is neither language is ignored.
  for(const value of [asked,kept]){const code=String(value||'').toLowerCase();if(code==='en'||code==='ko')return code;}
  return detected();
})();
const EN={
  'FSV (Full Self-View) · 가상 카메라 시뮬레이터':'FSV (Full Self-View) · virtual camera simulator',
  '가상 도시와 카메라 인식 화면':'A virtual town seen through the car\'s cameras',
  '상황':'Scenario','자유 주행 (시내 순환)':'Free drive (town tour)','사거리 교차 차량':'Junction: crossing traffic','사거리 좌회전':'Junction: left turn',
  '횡단보도 보행자':'Pedestrians on the crossing','커브길':'Curved street','돌발: 보행자 뛰어듦':'Sudden: pedestrian runs out',
  '돌발: 앞차 급정거':'Sudden: car ahead brakes hard','돌발: 끼어들기':'Sudden: cut-in',
  '일시정지':'Pause','다시 재생':'Resume','처음으로':'Restart','직접 운전':'Drive manually','자동 주행 재시작':'Restart self-driving','자동 주행':'Self-driving',
  '가상 도시':'Virtual town','카메라 시야 표시':'Show camera coverage','3D 내비게이션':'3D navigation',
  '입체':'3D','끌어서 돌리기 · 두 번 눌러 처음으로':'Drag to turn · double-click to reset','위에서':'Top','옵션':'Options','카메라에 찍힌 대로 그리기':'Draw things as the cameras see them',
  '안 보이는 노면을 기억으로 채우기':'Fill unseen ground from memory','건물 벽 표시':'Show building walls','차량 인식 상자 표시':'Show vehicle boxes','내 차 깜빡이 표시':'Show my car\'s indicators',
  '차량':'Vehicles','보행자':'Pedestrians','나무':'Trees','신호등':'Signals','빨간불':'Red','노란불':'Amber','초록불':'Green',
  keys:'<kbd>W</kbd> accelerate · <kbd>S</kbd> slow down / reverse · <kbd>A</kbd> <kbd>D</kbd> steer · <kbd>Space</kbd> brake',
  '방향키로도 직접 운전할 수 있습니다.':'The arrow keys drive the car too.',
  '주행 조작':'Driving controls','좌회전':'Left','가속':'Go','브레이크':'Brake','후진':'Back','우회전':'Right',
  '차량 장착 카메라':'Cameras on the car','라벨 영상 보기':'Show label pictures','해상도':'Resolution','인식 오차':'Measurement error','없음':'None','1 화소':'1 pixel','2 화소':'2 pixels','4 화소':'4 pixels','준비 중':'Starting','대 연결':' connected',
  '인식 방식':'How it sees','닫기':'Close',' 확대':': enlarge',' 카메라 사용':' camera on',
  '전방 광각':'Front wide','전방 망원':'Front tele','앞 범퍼':'Front bumper','왼쪽 필러':'Left pillar','오른쪽 필러':'Right pillar',
  '왼쪽 펜더':'Left fender','오른쪽 펜더':'Right fender','후방':'Rear',
  '3D 화면을 열지 못했습니다. Chrome 또는 Edge의 그래픽 가속을 확인하세요. ':'The 3D view could not start. Check that graphics acceleration is on in Chrome or Edge. ',
  about:'Each camera is drawn twice: a realistic picture for people, and a label picture in which every pixel is painted with the kind of object and the number of the vehicle or pedestrian it belongs to. Perception reads only the label pictures. The labels are answers the simulator already knows, so finding objects in real camera footage is not part of this. Position and heading are worked out from the outlines in the label pictures and from where each camera is mounted, and sightings from several cameras at the same instant are merged. A vehicle box takes its heading from the lower outline of the body; when that is hidden for a moment the last heading is kept for up to 1.5 seconds, and a vehicle whose heading is unknown is shown as a square. People, trees, vehicles, signals and the ground in the navigation view are the camera\'s own pixels, cut out along the label outline. Dark areas have not been seen.'
};
const L=text=>LANG==='en'&&EN[text]||text;
document.documentElement.lang=LANG;document.title=L(document.title);
for(const el of document.querySelectorAll('[data-i18n]')){
  const key=el.getAttribute('data-i18n')||el.textContent.trim();
  if(LANG==='en'&&EN[key])el.innerHTML=EN[key];
}
for(const el of document.querySelectorAll('[data-i18n-label]'))el.setAttribute('aria-label',L(el.getAttribute('aria-label')));
{
  const picker=document.getElementById('lang');
  if(picker){
    picker.value=LANG;
    // Going Back restores the list as it was left: show the language the page is really in.
    addEventListener('pageshow',()=>{picker.value=LANG;});
    picker.onchange=()=>{
      const next=picker.value;
      try{localStorage.setItem('lang',next);}catch(error){}
      const url=new URL(location.href);url.searchParams.set('lang',next);location.href=url.href;
    };
  }
}
