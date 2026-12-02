(async () => {
  'use strict';
  const monitor = document.querySelector('.skill-monitor');
  if (!monitor) return;

  // This is a staged example using library motions. The controller starts on
  // the coffee table, the TV is game-ready and a mug sits under the spout.
  const initial = {site:'table', posture:'standing', controller:'table', played:false, tvReady:true, mugReady:true, brewing:false};
  const film=monitor.querySelector('video');
  const playbackRate = 1.15;
  film.defaultPlaybackRate = playbackRate;
  film.playbackRate = playbackRate;
  const cueUrl=new URL(film.dataset.cues,document.baseURI);
  let score;
  try {
    const response=await fetch(cueUrl);
    if(!response.ok)throw Error('Could not load film cues.');
    score=await response.json();
  } catch {
    film.src=film.dataset.file;
    film.controls=true;
    return;
  }
  const eventFrame=Object.fromEntries(score.deviceEvents.map(event=>[event.command,event.frame]));
  const skills = {
    pick: {name:'Pick up controller',short:'Pick up',pos:[59,48], needs:{site:'table',posture:'standing',controller:'table',played:false}, sets:{controller:'held'}},
    walk: {name:'Walk to',pos:[184,113], needs:{posture:'standing'}},
    sit: {name:'Sit down',pos:[307,43], needs:{site:'sofa',posture:'standing',controller:'held',played:false}, sets:{posture:'seated'}},
    game: {name:'Play game',pos:[340,135], needs:{site:'sofa',posture:'seated',controller:'held',tvReady:true}, sets:{played:true}},
    stand: {name:'Stand up',pos:[278,218], needs:{site:'sofa',posture:'seated',controller:'held',played:true}, sets:{posture:'standing'}},
    put: {name:'Put down',pos:[53,154], needs:{site:'table',posture:'standing',controller:'held',played:true}, sets:{controller:'table'}},
    coffee: {name:'Make coffee',pos:[87,235], needs:{site:'machine',posture:'standing',controller:'table',played:true,mugReady:true}, sets:{brewing:true}}
  };
  // Multiple visits share a walk node but bind it to a different destination.
  const walks = [
    {id:'to_sofa', needs:{site:'table',controller:'held',played:false}, dest:'sofa', caption:'Walk to the sofa', short:'To sofa'},
    {id:'to_table', needs:{site:'sofa',controller:'held',played:true}, dest:'table', caption:'Return to the coffee table', short:'To table'},
    {id:'to_coffee', needs:{site:'table',controller:'table',played:true}, dest:'machine', caption:'Walk to the coffee machine', short:'To dining room'}
  ];
  const edges = [
    ['pick','walk','M72 51 H104 Q111 51 116 56 L159 97 Q165 103 172 106','170,102 177,108 168,107'],
    ['walk','sit','M195 106 242 55 Q251 43 263 43 H292','292,40 299,43 292,46'],
    ['sit','game','M324 67 336 83 Q340 89 340 96 V120','337,120 340,127 343,120'],
    ['game','stand','M339 165 V178 Q339 186 331 192 L291 209','291,206 285,213 294,211'],
    ['stand','walk','M264 214 H243 Q232 214 226 204 L192 129','188,131 188,121 195,128'],
    ['walk','put','M170 109 H141 Q134 109 128 113 L68 146','68,142 61,150 71,148'],
    ['put','walk','M66 158 H99 Q108 158 115 152 L145 132 Q151 127 162 125 L171 122','169,119 178,119 172,125'],
    ['walk','coffee','M173 134 114 195 Q107 201 104 209 L94 222','91,220 90,229 98,223'],
    ['game','game','M351 132 C388 126 381 91 354 104 Q348 107 348 118','345,118 347,125 351,119']
  ];
  const matches=(state,needs)=>Object.entries(needs).every(([k,v])=>state[k]===v);
  function choosePath() {
    const queue=[{node:null,state:initial,path:[]}],seen=new Set();
    for(let i=0;i<queue.length;i++){
      const {node,state,path}=queue[i];
      if(state.brewing)return path;
      const key=JSON.stringify([node,state]);
      if(seen.has(key))continue;
      seen.add(key);
      const next=node?edges.filter(([from])=>from===node).map(([,to])=>to):['pick'];
      for(const id of next){
        const skill=skills[id];
        if(!matches(state,skill.needs))continue;
        if(id==='coffee' && !(eventFrame.power_on < eventFrame.brew))continue;
        if(id==='walk'){
          for(const walk of walks.filter(w=>matches(state,w.needs))) {
            queue.push({node:id,state:{...state,site:walk.dest},path:[...path,{node:id,id:walk.id,name:walk.caption,short:walk.short}]});
          }
        }else{
          queue.push({node:id,state:{...state,...skill.sets},path:[...path,{node:id,id,name:skill.name,short:skill.short||skill.name}]});
        }
      }
    }
    throw Error('No legal game-to-coffee path for these starting conditions.');
  }
  const path=choosePath();
  const visits=path.map(step=>step.node);
  if(path.length!==score.steps.length || path.some((step,i)=>step.id!==score.steps[i].key))throw Error('Graph and film visit different skills.');
  const starts=score.steps.map(step=>step.frame/score.fps);
  const powerContact=eventFrame.power_on/score.fps, brewContact=eventFrame.brew/score.fps;
  const map=monitor.querySelector('.scope-map');
  const caption=monitor.querySelector('.skill-caption'), toggle=monitor.querySelector('.feed-toggle');
  const strip=monitor.querySelector('.strip-flow'), progress=monitor.querySelector('.feed-track');
  const motionPref=matchMedia('(prefers-reduced-motion: reduce)');
  // Receiver artifacts affect only the picture. The graph and captions stay
  // on the original video clock, including during a short horizontal tear.
  const screen=monitor.querySelector('.feed-signal');
  const receiver=screen.getContext('2d');
  let grain, lastTick=-1, pictureVisible=false;
  function clearSignal() {
    if(lastTick<0)return;
    receiver.clearRect(0,0,screen.width,screen.height);
    lastTick=-1;
  }
  function drawSignal(time) {
    const tick=Math.floor(time*18);
    if(!receiver || !pictureVisible || motionPref.matches || film.readyState<2 || lastTick===tick)return;
    const w=Math.max(1,Math.min(960,screen.clientWidth));
    const h=Math.max(1,Math.round(w*screen.clientHeight/screen.clientWidth));
    if(screen.width!==w || screen.height!==h){screen.width=w;screen.height=h;}
    if(!grain){
      const tile=document.createElement('canvas');
      tile.width=192;tile.height=128;
      const context=tile.getContext('2d'), pixels=context.createImageData(tile.width,tile.height);
      for(let i=0;i<pixels.data.length;i+=4){
        const value=Math.random();
        pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=value<.5?0:255;
        pixels.data[i+3]=Math.round(Math.abs(value-.5)*57);
      }
      context.putImageData(pixels,0,0);
      grain=receiver.createPattern(tile,'repeat');
    }
    lastTick=tick;
    receiver.clearRect(0,0,w,h);
    // Match object-fit:contain even when the graph makes the adjacent pane taller.
    const scale=Math.min(w/film.videoWidth,h/film.videoHeight);
    const width=film.videoWidth*scale, height=film.videoHeight*scale;
    receiver.save();
    receiver.translate((w-width)/2,(h-height)/2);
    receiver.beginPath();receiver.rect(0,0,width,height);receiver.clip();
    const cycle=Math.floor(time/2.2);
    const jitter=Math.sin(cycle*17.37+1.3)*.36;
    const age=time-cycle*2.2-(.64+jitter);
    const burst=age<0 || age>.25 ? 0 : Math.min(1,age/.045,(.25-age)/.09);
    const roll=time*.135;
    for(const [i,offset] of [0,.36,.72].entries()){
      const center=(((roll+offset)%1)*1.18-.09)*height;
      const bandHeight=height*[.11,.074,.052][i];
      if(center+bandHeight<0 || center-bandHeight>height)continue;
      const direction=i===1?-1:1;
      const shift=direction*width*(.0011+.008*burst);
      const slice=bandHeight/8;
      for(let row=0;row<8;row++){
        const u=(row+.5)/8, y=center+(row-4)*slice;
        const weight=Math.sin(Math.PI*u)**2;
        const top=Math.max(0,y), bottom=Math.min(height,y+slice);
        if(bottom<=top)continue;
        receiver.globalAlpha=weight*(.45+.50*burst);
        const wave=Math.sin(6*u+time*3.1+i)*.42;
        receiver.drawImage(film,0,top/scale,film.videoWidth,(bottom-top)/scale,
          shift*(.75+wave)*weight,top,width,bottom-top);
      }
      const haze=receiver.createLinearGradient(0,center-bandHeight/2,0,center+bandHeight/2);
      haze.addColorStop(0,'transparent');
      haze.addColorStop(.48,i===1?'rgba(170,94,66,.11)':'rgba(228,184,126,.14)');
      haze.addColorStop(1,'transparent');
      receiver.globalAlpha=1;receiver.fillStyle=haze;
      receiver.fillRect(0,center-bandHeight/2,width,bandHeight);
      const seam=Math.round(center-bandHeight*.15);
      receiver.globalAlpha=.15+.45*burst;
      receiver.fillStyle=i===1?'#ffac92':'#f6ce91';receiver.fillRect(0,seam,width,1);
      if(burst>0){
        const jump=direction*(1+Math.floor(age*24)%2);
        const y=Math.max(0,Math.min(height-3,seam+jump));
        receiver.globalAlpha=.8*burst;
        receiver.drawImage(film,0,(y-jump)/scale,film.videoWidth,3/scale,
          shift*1.5,y,width,3);
      }
    }
    receiver.globalAlpha=1;
    receiver.translate(-(tick*43%192),-(tick*31%128));
    receiver.fillStyle=grain;receiver.fillRect(0,0,width+192,height+128);
    receiver.restore();
  }
  const ns='http://www.w3.org/2000/svg';
  function svg(type,props,parent) {
    const node=document.createElementNS(ns,type);
    for(const [key,val] of Object.entries(props))node.setAttribute(key,val);
    parent.append(node);return node;
  }
  function label(x,y,copy,cls,parent) {
    const text=svg('text',{x,y,class:cls},parent);text.textContent=copy;return text;
  }
  const wires=edges.map(([from,to,d,tip])=>{
    const track=svg('path',{d,class:'scope-route',pathLength:1},map);
    const arrow=svg('polygon',{points:tip,class:'scope-arrow'},map);
    const pulse=svg('path',{d,class:'scope-pulse',pathLength:1},map);
    return {from,to,track,arrow,pulse};
  });
  const guards=svg('g',{class:'scope-condition'},map);
  label(140,55,'controller held','',guards);
  label(345,83,'seated','',guards);
  label(118,207,'hands free','',guards);
  label(118,219,'cup ready','',guards);
  const log=svg('g',{class:'scope-log'},map);
  const logWire=svg('path',{d:'M169 282 H123 Q111 282 102 266 L91 245',class:'log-route'},log);
  const wireLength=logWire.getTotalLength();
  const logPulse=svg('circle',{r:2.5,class:'log-pulse'},log);
  svg('rect',{x:169,y:269,width:184,height:26,rx:3},log);
  const eventLabel=label(261,286,'DEVICE LOG  /  BREW','',log);
  const nodes={};
  for(const [key,v] of Object.entries(skills)){
    const group=svg('g',{class:'scope-node'+(key==='coffee'?' log':'')},map);
    svg('circle',{class:'halo',r:13},group);
    if(key==='coffee'){
      svg('path',{class:'ring',d:'M0 -9 9 0 0 9 -9 0Z'},group);
      svg('path',{class:'core',d:'M0 -3.7 3.7 0 0 3.7 -3.7 0Z'},group);
    }else{
      svg('circle',{class:'ring',r:7.7},group);
      svg('circle',{class:'core',r:3.1},group);
    }
    label(0,25,v.name,'scope-label',group);nodes[key]=group;
  }
  const stripItems=path.map(step=>{
    const item=document.createElement('li'),text=document.createElement('span');
    text.textContent=step.short;
    item.append(text);strip.append(item);return item;
  });
  const clamp=v=>Math.max(0,Math.min(1,v));
  function draw(t,still=false) {
    const active=Math.max(0,starts.findIndex((v,i)=>t>=v&&(i===starts.length-1||t<starts[i+1])));
    const key=visits[active], phase=t-starts[active];
    const total=Number.isFinite(film.duration)?film.duration:score.frames/score.fps;
    const span=(starts[active+1]??total)-starts[active], pct=clamp(phase/span);
    const title=path[active].name;
    if(caption.textContent!==title)caption.textContent=title;
    progress.style.setProperty('--progress',pct);
    const deviceReveal=still?1:clamp((t-2.4)/.55);
    log.style.opacity=deviceReveal;
    const signalTime=t>=brewContact?t-brewContact:t-powerContact;
    const eventName=t>=brewContact?'DEVICE LOG  /  BREW':t>=powerContact?'DEVICE LOG  /  POWER ON':'DEVICE  /  COFFEE MACHINE';
    if(eventLabel.textContent!==eventName)eventLabel.textContent=eventName;
    logPulse.style.opacity=(!still && signalTime>=0 && signalTime<.9)?'1':'0';
    if(signalTime>=0 && signalTime<.9) {
      const point=logWire.getPointAtLength(wireLength*clamp(signalTime/.8));
      logPulse.setAttribute('cx',point.x);logPulse.setAttribute('cy',point.y);
    }
    guards.style.opacity=still?1:clamp((t-.95)/.8);
    const visited=visits.slice(0,active+1);
    Object.entries(skills).forEach(([id,v],i)=>{
      const entry=still?1:clamp((t+.22-i*.095)/.76);
      const [x,y]=v.pos,scale=1-Math.pow(1-entry,3);
      nodes[id].setAttribute('transform','translate('+x+' '+(y+12*(1-scale))+')');
      nodes[id].style.opacity=id==='coffee'?deviceReveal:entry;
      nodes[id].classList.toggle('on',id===key);
    });
    wires.forEach(({from,to,track,arrow,pulse},i)=>{
      const device=to==='coffee';
      const entry=still?1:device?deviceReveal:clamp((t-.35-.08*i)/.75);
      const selected=visited.some((id,j)=>j>0 && id===to && visited[j-1]===from);
      track.style.strokeDasharray='1';track.style.strokeDashoffset=1-entry;
      arrow.style.opacity=entry>.94?'1':'0';
      track.classList.toggle('visited',selected);arrow.classList.toggle('visited',selected);
      // Each selected edge lights from its source toward its destination.
      const current=active>0 && from===visits[active-1] && to===key;
      pulse.style.opacity=current && !still?String(1-clamp((phase-.35)/1.05)):'0';
      pulse.style.strokeDasharray='1';pulse.style.strokeDashoffset=1-clamp(phase/.5);
      if(device)pulse.style.stroke='var(--device-accent)';
    });
    stripItems.forEach((item,i)=>{
      const now=i===active,done=i<active;
      item.classList.toggle('on',now);item.classList.toggle('done',done);
      item.classList.toggle('pending',i>active&&!still);
      item.style.setProperty('--fill',done?1:now?pct:0);
    });
    monitor.classList.toggle('start-sent',t>=brewContact);
  }

  let visible=false, wantsPlay=!motionPref.matches, blocked=false, raf=0;
  const schedule=()=>{
    if(raf)cancelAnimationFrame(raf);raf=0;
    if(!film.paused && visible && !document.hidden)raf=requestAnimationFrame(frame);
  };
  function frame(){
    raf=0;draw(film.currentTime,motionPref.matches);drawSignal(film.currentTime);
    if(!film.paused && visible && !document.hidden)raf=requestAnimationFrame(frame);
  }
  function control(){
    const paused=film.paused;
    toggle.hidden=false;toggle.classList.toggle('is-paused',paused);
    toggle.title=paused?'Play skill animation':'Pause skill animation';toggle.setAttribute('aria-label',toggle.title);
  }
  function synchronize(){
    if(visible && !document.hidden && wantsPlay && !blocked){
      if(!film.getAttribute('src'))film.src=film.dataset.file;
      film.play().catch(e=>{if(e.name!=='AbortError'){blocked=true;control();}});
    }else if(!film.paused)film.pause();
  }
  toggle.addEventListener('click',()=>{wantsPlay=film.paused;blocked=false;synchronize();});
  film.addEventListener('play',()=>{control();schedule()});
  film.addEventListener('playing',schedule);
  film.addEventListener('pause',()=>{clearSignal();control();schedule()});
  film.addEventListener('seeking',clearSignal);
  film.addEventListener('seeked',()=>draw(film.currentTime,motionPref.matches));
  film.addEventListener('error',()=>{blocked=true;control();});
  document.addEventListener('visibilitychange',synchronize);
  motionPref.addEventListener('change',()=>{wantsPlay=!motionPref.matches;clearSignal();synchronize();if(!wantsPlay)draw(film.currentTime,true);});
  draw(0,!wantsPlay);control();
  new IntersectionObserver(([entry])=>{
    pictureVisible=entry.isIntersecting;
    if(!pictureVisible)clearSignal();
  }).observe(film);
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;synchronize();schedule();},{threshold:.04}).observe(monitor);
})();
