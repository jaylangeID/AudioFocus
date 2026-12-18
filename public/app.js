import {AUTO,IGNORE,edgeWindow,ruleFor,savedRules,activeRules,resolveRoute,levelsFor,pauseFor,sharedFadeFor} from './routing.js'
import {FaceLandmarker,FilesetResolver} from '/vision.mjs'
import {AWAY,Tracker,patch,profileMatch,boundary,pose,reference} from './focus.js'
import {CalibrationRun,guideReferences} from './calibration.js'
import {readEyes,captureSample} from './gaze.js'
const desktop=window.chrome?.webview
const notifyHost=message=>desktop?.postMessage(message)
if(desktop){
  document.body.classList.add('desktop')
  document.getElementById('trayHint').textContent='Close to keep running in the tray. Right-click the tray icon to quit.'
  for(const [name,value] of Object.entries(window.audioFocusDefaults??{})){
    if(localStorage.getItem(name)===null) localStorage.setItem(name,value)
  }
}
let guided=null,guideSamples=null,gaze=null,sampleFrames=[]
const $=id=>document.getElementById(id)
for(const button of document.querySelectorAll('nav button')){
  button.onclick=()=>{
    for(const tab of document.querySelectorAll('nav button')){
      const active=tab===button
      tab.setAttribute('aria-pressed',String(active))
      $(tab.getAttribute('aria-controls')).hidden=!active
    }
  }
}
let displays=[]
try{ displays=await (await fetch('/screens')).json() }
catch{ $('message').textContent='Cannot read the displays. Quit AudioFocus and open it again.' }
const resetLabel=$('reset').querySelector('span')
const video=$('video'), start=$('start'), cal=$('cal'), count=$('count')
let names,targets,tracker,stream,model,timer,key,step,samples,deadline,previousTime,lastFrame
const status=(label,msg,score='',progress=0)=>{
  if($('label').textContent!==label) $('label').textContent=label
  if($('message').textContent!==msg) $('message').textContent=msg
  $('score').textContent=score
  $('progress').value=progress
}
function highlight(active,pending){
  Array.from($('screens').children).forEach((el,i)=>{
    const state=i===active?'active':i===pending?'pending':''
    const className='screen'+(state?' '+state:'')
    if(el.className===className) return
    el.className=className
    el.querySelector('.indicator').textContent=state==='active'?'In focus':state?'Checking':''
  })
}
for(const id of ['delay','margin']){
  const input=$(id)
  input.value=localStorage.getItem(id)??input.value
  input.oninput=()=>{
    $(id==='delay'?'seconds':'degrees').textContent=id==='delay'?(input.value/1000).toFixed(1)+' s':input.value+'°'
    localStorage.setItem(id,input.value)
  }
  input.oninput()
}
let edge,edgePhotos,views,recent,teaching,learned=[],lastLearned=0
const edges=$('edges')
const result=$('result')
const direction=()=>edgePhotos ? ['the right edge of Left','the left edge of Centre'][step] : names[step]
const dot=$('dot')
let popup,monitors=[]
function closeDot(){
  if(popup && !popup.closed) popup.close()
  popup=null
}
function positionDot(){
  dot.hidden=!stream || step==null || step<0
  if(dot.hidden) return closeDot()
  if(!popup || popup.closed) return
  const doc=popup.document
  doc.querySelector('strong').textContent=direction()
  const screen=monitors.length===names.length && monitors[step]
  const help=doc.querySelector('p')
  help.textContent='Look at the dot and press Space'
  if(!screen){
    help.textContent='Drag to the named spot, then press Space'
    return
  }
  const fraction=edgePhotos?(step===0 ? .88 : .12):.5
  const x=screen.left+screen.width*fraction
  const y=screen.top+screen.height*.5
  const left=Math.round(x-popup.outerWidth/2)
  const top=Math.round(y-popup.outerHeight+popup.innerHeight/2)
  popup.moveTo(left,top)
  const win=popup
  setTimeout(()=>{
    if(win!==popup || win.closed) return
    if(Math.abs(win.screenX-left)>65 || Math.abs(win.screenY-top)>65)
      help.textContent='Drag to the named spot, then press Space'
  },450)
}
dot.onclick=async()=>{
  closeDot()
  const win=window.open('','_blank','popup,width=256,height=198')
  if(!win){
    result.textContent='Allow pop-ups for AudioFocus to show the target.'
    return
  }
  popup=win
  const doc=win.document
  doc.title='AudioFocus target'
  const css=new win.CSSStyleSheet()
  css.replaceSync(Array.from(document.styleSheets[0].cssRules,r=>r.cssText).join('\n'))
  doc.adoptedStyleSheets=[css]
  doc.body.className='target'
  doc.body.append(doc.createElement('strong'),doc.createElement('i'),doc.createElement('p'))
  win.addEventListener('keydown',captureKey)
  positionDot()
  if(win.getScreenDetails){
    try{
      const details=await win.getScreenDetails()
      if(win!==popup || win.closed) return
      monitors=Array.from(details.screens).sort((a,b)=>a.left-b.left)
      positionDot()
    }catch{ /* Dragging the target works without display access. */ }
  }
}
// The wave is a decorative focus indicator. No audio samples are captured.
function wave(index){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('aria-hidden','true')
  svg.setAttribute('viewBox','0 0 320 56')
  svg.setAttribute('preserveAspectRatio','none')
  for(let line=0;line<13;line++){
    const path=document.createElementNS(svg.namespaceURI,'path')
    const points=[]
    for(let x=0;x<=320;x+=2){
      const t=x/320
      const envelope=Math.sin(t*Math.PI)**1.15
      const y=28+envelope*(18*Math.sin(13*t+line*.19+index*2)+6*Math.cos(23*t-line*.12))
      points.push(x+','+y.toFixed(2))
    }
    path.setAttribute('d','M'+points.join(' L'))
    path.setAttribute('opacity',String(.15+line*.051))
    svg.append(path)
  }
  return svg
}
function layout(){
  learned=[]
  views=[]
  recent=null
  closeDot()
  dot.hidden=true
  edges.hidden=true
  result.textContent=''
  names=count.value==='2'?['Left','Centre']:['Left','Centre','Right']
  $('screens').replaceChildren(...names.map((name,i)=>{
    const el=document.createElement('div'),detail=document.createElement('span')
    const caption=document.createElement('div')
    const label=document.createElement('b')
    label.textContent=name
    const indicator=document.createElement('span')
    indicator.className='indicator'
    caption.append(label,indicator)
    el.append(caption)
    const d=displays.length===names.length && displays[i]
    detail.textContent=d?d.width+' × '+d.height+(d.primary?' · Primary':''):'Screen '+(i+1)
    el.append(detail,wave(i))
    el.className='screen'
    return el
  }))
  key='pose2/'+JSON.stringify(displays)+'/'+names.length+'/'+(stream?.getVideoTracks()[0].getSettings().deviceId??'')
  guideSamples=desktop?JSON.parse(localStorage.getItem(key+'/guide3')||'null'):null
  samples=guideSamples??JSON.parse(localStorage.getItem(key)||'null')??names.map(()=>[])
  $('reset').disabled=!desktop && !stream
  if(stream) {
    localStorage.removeItem(key.replace('pose2/','pose1/'))
    refresh()
    if(desktop && step>=0) beginGuide()
  }
}
count.value=displays.length===3?'3':'2'
count.onchange=layout
layout()
const frame=document.createElement('canvas')
const ctx=frame.getContext('2d')

// The last landmark box locates the head even if a profile hides one eye.
const mini=document.createElement('canvas')
const miniCtx=mini.getContext('2d',{willReadFrequently:true})
function pixels(){
  if(mini.width!==192 || mini.height!==Math.round(192*frame.height/frame.width)){
    mini.width=192
    mini.height=Math.round(192*frame.height/frame.width)
  }
  miniCtx.drawImage(frame,0,0,mini.width,mini.height)
  const rgba=miniCtx.getImageData(0,0,mini.width,mini.height).data
  const gray=new Uint8Array(rgba.length/4)
  for(let i=0;i<gray.length;i++) gray[i]=(rgba[i*4]+2*rgba[i*4+1]+rgba[i*4+2])/4
  return gray
}
function rememberHead(landmarks,point,now){
  if(!landmarks?.length) return
  const xs=landmarks.map(p=>p.x),ys=landmarks.map(p=>p.y)
  const h=Math.round(192*frame.height/frame.width)
  const x=(Math.min(...xs)+Math.max(...xs))*96
  const y=(Math.min(...ys)+Math.max(...ys))*h/2
  const size=(Math.max(...ys)-Math.min(...ys))*h*.96
  recent={box:{x,y,size},point,now}
}
function saveView(i){
  if(!recent || performance.now()-recent.now>5000) return false
  const pattern=patch(pixels(),mini.width,mini.height,recent.box)
  if(!pattern) return false
  views[i]={box:recent.box,pattern}
  return true
}
function teach(i){
  teaching=true
  step=i
  countdown()
  $('hint').textContent='Turn to your usual side view and stay there until the countdown finishes.'
}

function showStep(){
  sampleFrames=[]
  step=guided.current.i
  deadline=null
  highlight(null,step)
  const msg=guided.message()
  status('CALIBRATION',msg.label, '',guided.index/guided.steps.length)
  $('hint').textContent='Look at each dot and press Space. Esc keeps the previous calibration.'
  notifyHost(msg)
}
function endGuide(){
  if(!guided) return
  notifyHost({type:'hideTarget'})
  guided=null
  sampleFrames=[]
  deadline=null
  resetLabel.textContent='Recalibrate'
  count.disabled=starting
}
function cancelGuide(){
  if(!guided) return
  endGuide()
  refresh()
  if(calibrationCamera || step>=0) stop('Calibration cancelled. Press Start to try again.')
  else result.textContent='Previous calibration retained.'
}
function beginGuide(){
  if(!stream || guided) return
  try{guided=new CalibrationRun(names,displays)}
  catch(e){stop(e.message);return}
  resetLabel.textContent='Cancel calibration'
  selected=null
  recent=null
  count.disabled=true
  showStep()
  send()
}
function guidePhoto(point){
  const target=guided.current
  const now=performance.now()
  point=captureSample(sampleFrames,now)??point
  const centre=guided.samples[1][2]
  // Keep a recent, visible outward turn for extreme corners. Do not use
  // a previous dot's eyes or fabricate an eye reading after tracking loss.
  if(!point && centre && target.i!==1 && recent && now-recent.now<1600 &&
    Math.abs(recent.point[0]-centre[0])>=8) point=recent.point
  if(!guided.record(point)) {
    if(!guided.error) recent=null
    showStep()
    return
  }
  const completed=guided.finish()
  localStorage.setItem(key+'/guide3',JSON.stringify(completed))
  samples=guideSamples=completed
  views=[]
  endGuide()
  refresh()
  const headSeparation=Math.abs(targets[0][0]-targets[1][0])
  const note=headSeparation<2?'Calibration saved. Turn your head more during calibration to improve turn detection.':
    gaze?'Calibration saved · Eye assistance on':'Calibration saved · Head tracking only. Recalibrate with good lighting for eye assistance.'
  if(calibrationCamera) stop('Calibration saved. Press Start to control audio.')
  result.textContent=note
}
async function recalibrate(){
  if(starting) return
  if(guided) return cancelGuide()
  if(enabled && mode!=='auto') stop()
  if(!stream){
    calibrationCamera=true
    if(!await startCamera()) return
  }
  if(!guided) beginGuide()
}

function refresh(note=''){
  selected=null
  deadline=null
  learned=[]
  tracker=new Tracker()
  teaching=false
  edgePhotos=null
  if(guideSamples){
    const refs=guideReferences(guideSamples,displays)
    targets=refs.targets
    edge=refs.edge
    gaze=refs.gaze
  }else{
    gaze=null
    targets=samples.map(reference)
    edge=targets.every(Boolean)?boundary(targets,JSON.parse(localStorage.getItem(key+'/edges')||'null')):null
  }
  edges.hidden=names.length!==2 || !targets.every(Boolean)
  result.textContent=edge?'Edge calibration active. Separation '+edge.gap.toFixed(1)+' degrees.':''
  step=targets.indexOf(null)
  Array.from($('screens').children).forEach((el,i)=>{
    el.querySelectorAll('button').forEach(b=>b.remove())
    el.querySelector('small')?.remove()
    if(!targets[i]) return
    const detail=document.createElement('small')
    detail.textContent=samples[i].length+'× · '+targets[i][0].toFixed(1)+'° yaw'
    const button=document.createElement('button')
    button.className='secondary'
    button.textContent='Refine '+names[i]
    button.onclick=()=>{step=i; countdown()}
    if(desktop) return
    el.append(detail)
    el.append(button)
    if(step<0){
      const side=document.createElement('button')
      side.className='secondary'
      side.textContent=views[i]?'Retake side view':'Add side view'
      side.onclick=()=>teach(i)
      el.append(side)
    }
  })
  if(!desktop){
    if(step>=0) document.querySelector('[aria-controls="cameraPanel"]').click()
    positionDot()
  }
  cal.hidden=!!desktop || step<0
  cal.disabled=false
  highlight(null,step)
  if(desktop){
    edges.hidden=true
    $('hint').textContent=gaze?'Eye assistance is calibrated. Head angle is used when the eyes are unclear.':
      'Use Recalibrate to train eye assistance at three points on each screen.'
    return
  }
  if(step>=0){
    cal.textContent='Capture '+names[step]
    status('PHOTO '+(step+1)+' / '+names.length,note+'Face '+names[step]+' and press Space')
    $('hint').textContent='Keep this tab focused. Space takes a photo immediately. The Capture button gives you three seconds to turn.'
  }else{
    $('hint').textContent='Side views are learned automatically during turns. For a difficult angle, click Add side view and turn within three seconds.'
  }
}
$('reset').onclick=()=>{
  learned=[]
  views=[]
  recent=null
  localStorage.removeItem(key+'/edges')
  localStorage.removeItem(key)
  samples=names.map(()=>[])
  document.querySelectorAll('.screen canvas').forEach(c=>c.remove())
  refresh('Reset. ')
}
edges.onclick=()=>{
  edgePhotos=[]
  step=0
  edges.hidden=true
  result.textContent=''
  cal.hidden=false
  $('hint').textContent='Look just inside the screen beside the join. Press Space for each edge, or click Capture for a three-second timer.'
  document.querySelectorAll('.screen button').forEach(b=>b.disabled=true)
  edgePrompt()
}
function edgePrompt(){
  deadline=null
  cal.disabled=false
  positionDot()
  cal.textContent='Capture edge'
  highlight(null,step)
  status('EDGE '+(step+1)+' / 2','Look at '+direction()+' and press Space')
}
function countdown(){
  edges.hidden=true
  if(deadline!=null || step<0) return
  deadline=performance.now()+3000
  highlight(null,step)
  cal.disabled=true
  document.querySelectorAll('.screen button').forEach(b=>b.disabled=true)
  status('PHOTO TIMER','Face '+direction()+' now','3 s')
}
cal.onclick=countdown
window.addEventListener('keydown',captureKey)
function captureKey(e){
  if(desktop && !guided) return
  if(e.code==='Escape' && guided){e.preventDefault();cancelGuide();return}
  if(e.code==='Space' && stream && step>=0 && !start.disabled){
    e.preventDefault()
    if(!e.repeat && deadline==null){
      deadline=performance.now()
      tick()
    }
  }
}
function capture(point){
  if(guided) return guidePhoto(point)
  const i=step
  if(teaching){
    const ok=saveView(i)
    refresh()
    result.textContent=ok?names[i]+' side view learned for this session.':'Face the camera first, then try Add side view again.'
    return
  }
  // On a full turn use the last measurable angle as the outer reference.
  // Only the visual match can recover this direction after landmark loss.
  let estimated=false
  if(!point && !edgePhotos && !targets[i] && recent && performance.now()-recent.now<2500){
    point=recent.point
    estimated=true
  }
  if(!point){
    if(edgePhotos) edgePrompt()
    else refresh()
    if(popup && !popup.closed) popup.document.querySelector('p').textContent='No face detected. Retry with Space.'
    result.textContent='No face detected. Try again with your face in view.'
    status('PHOTO MISSED','No face detected for '+names[i]+'. Turn slightly towards the camera and retry.')
    return
  }
  if(edgePhotos){
    edgePhotos.push(point)
    if(++step===1) return edgePrompt()
    const fit=boundary(targets,edgePhotos)
    if(fit) localStorage.setItem(key+'/edges',JSON.stringify(edgePhotos))
    refresh()
    if(!fit) result.textContent='Edges too close or out of order. Previous calibration kept. Try a little farther inside each screen.'
    return
  }
  const next=[...samples[i],point].slice(-5)
  const twin=targets.findIndex((t,j)=>t && j!==i && Math.abs(t[0]-reference(next)[0])<2)
  if(twin>=0){
    refresh()
    result.textContent='Angles too close. Turn a little further and retry.'
    if(popup && !popup.closed) popup.document.querySelector('p').textContent='Turn a little further and press Space'
    status('TOO SIMILAR',names[i]+' looks like '+names[twin]+'. Turn a little further and retry.')
    return
  }
  localStorage.removeItem(key+'/edges')
  if(estimated && !saveView(i)){
    refresh()
    result.textContent='Face the camera, then turn and press Space again.'
    return
  }
  if(!estimated) views[i]=null
  samples[i]=next
  localStorage.setItem(key,JSON.stringify(samples))
  const el=$('screens').children[i]
  const photo=el.querySelector('canvas')??document.createElement('canvas')
  photo.width=176
  photo.height=132
  photo.getContext('2d').drawImage(frame,0,0,176,132)
  el.append(photo)
  refresh(names[i]+' captured. ')
  if(estimated) result.textContent=names[i]+' side view learned. Angle based on last visible pose.'
}
// Learn only from a sequence of consistent, visible outward poses. Use a
// learned patch for brief landmark gaps during that turn, never indefinitely.
function learnTurn(r,point,now){
  if(!point || r.outside || !r.clear || !recent || now-lastLearned<180) return
  const i=r.pending??r.active
  if(!Number.isInteger(i) || views[i] || (i!==0 && i!==targets.length-1)) return
  if(Math.abs(point[0])<20 || Math.abs(point[0]-targets[i][0])>26) return
  if(r.pending!==null && now-tracker.since<140) return
  lastLearned=now
  const pattern=patch(pixels(),mini.width,mini.height,recent.box)
  if(pattern) learned[i]={box:recent.box,pattern,now}
}
function matchTurn(now){
  if(!views.some(Boolean) && !learned.some(Boolean)) return null
  const data=pixels()
  const manual=profileMatch(data,mini.width,mini.height,views)
  if(manual) return manual
  const candidate=profileMatch(data,mini.width,mini.height,learned.map(v=>v && now-v.now<1800?v:null))
  return candidate?.score>=.84?candidate:null
}
function tick(){
  try{
    const now=performance.now()
    if(deadline!=null && now<deadline){
      status('PHOTO TIMER','Face '+direction()+' now',Math.ceil((deadline-now)/1000)+' s',1-(deadline-now)/3000)
    }
    if(video.readyState<2 || previousTime===video.currentTime){
      if(now-lastFrame>1000){
        $('signal').textContent='Waiting for a new camera frame'
        if(deadline!=null && now>deadline+1000){
          if(guided) return stop('Camera stalled. Restart calibration.')
          refresh()
          status('NO FRAME','Camera stalled. Stop and restart the camera.')
        }
        if(step<0) highlight(null,null)
      }
      return
    }
    previousTime=video.currentTime
    lastFrame=now
    if(frame.width!==video.videoWidth || frame.height!==video.videoHeight){
      frame.width=video.videoWidth
      frame.height=video.videoHeight
    }
    ctx.drawImage(video,0,0)
    const detection=model.detectForVideo(frame,now)
    const m=detection.facialTransformationMatrixes[0]
    const point=m?pose(m.data):null
    const landmarks=detection.faceLandmarks?.[0]
    const eyes=point?readEyes(landmarks,frame.width,frame.height):null
    if(point) rememberHead(landmarks,point,now)
    if(guided){
      sampleFrames.push({point,eyes,now})
      sampleFrames=sampleFrames.filter(f=>now-f.now<=180)
    }
    const eyeStatus=eyes && (gaze || guided)?(eyes.count===1?'One eye':'Both eyes')+' + head':'Head only'
    $('signal').textContent=point?eyeStatus+' · Yaw '+point[0].toFixed(1)+'° · Tilt '+point[1].toFixed(1)+'°':'No face detected · Check lighting and framing'
    if(step>=0){
      if(deadline!=null && now>=deadline) capture(point)
      return
    }
    const match=point || (tracker.lost?.turn!=null && rememberTurn.checked)?null:matchTurn(now)
    const r=tracker.update(point,now,targets,+$('delay').value,+$('margin').value,edge,{
      remember:rememberTurn.checked,rightLimit:+rightLimit.value,profile:match?.index,gaze,eyes
    })
    learnTurn(r,point,now)
    if(selected!==r.active){selected=r.active;send()}
    highlight(r.active,r.pending)
    const current=r.active==null?'No screen selected':r.active===AWAY?'No screen':names[r.active]+' screen'
    const checking=r.pending!=null?'CHECKING '+screenName(r.pending).toUpperCase():null
    const label=checking??(r.remembered?'TURN REMEMBERED':r.profile?'SIDE VIEW ESTIMATE':
      r.missing?'FACE LOST':r.outside?'LOOKING AWAY':!r.clear?'UNCERTAIN':'TRACKING')
    if(r.remembered) $('signal').textContent='Using your last turn until your face is visible again.'
    if(r.profile) $('signal').textContent='Side view estimate · '+names[match.index]
    const score=r.profile?Math.round(match.score*100)+'% similarity':
      r.missing || r.outside?'':r.confidence+'% match'
    status(label,current,score,r.progress)
  }catch(e){stop('Tracking failed. Restart the camera.');console.error(e)}
}
function stop(msg='Start your camera to resume'){
  autoCamera=false
  calibrationCamera=false
  disableMix()
  releaseCamera(msg)
}
function releaseCamera(msg='Start your camera to resume'){
  endGuide()
  autoCamera=false
  selected=null
  clearInterval(timer)
  closeDot()
  dot.hidden=true
  deadline=null
  edges.hidden=true
  result.textContent=''
  learned=[]
  views=[]
  recent=null
  mini.width=0
  frame.width=0
  $('signal').textContent=''
  $('reset').disabled=!desktop
  cal.hidden=!!desktop
  $('hint').textContent=desktop?'Recalibrate uses three dots per screen. Only numeric measurements are saved.':'Photos clear when the camera stops. Only angles are saved.'
  document.querySelectorAll('.screen canvas,.screen button,.screen small').forEach(el=>el.remove())
  stream?.getTracks().forEach(t=>t.stop())
  video.srcObject=stream=null
  step=null
  start.textContent='Start camera'
  cal.disabled=true
  $('placeholder').hidden=false
  highlight(null,null)
  status('Stopped',msg)
  syncPower()
  publishState()
}
let starting=false, autoCamera=false, calibrationCamera=false
start.onclick=()=>{
  if(stream) return stop()
  if(enabled) stop()
  return startCamera()
}
async function startCamera(){
  starting=true
  $('welcome').hidden=true
  updateButtons()
  try{
    status('STARTING','Loading the local tracking model…')
    model??=await FaceLandmarker.createFromOptions(await FilesetResolver.forVisionTasks('/wasm'),{
      baseOptions:{modelAssetPath:'/face.task'},runningMode:'VIDEO',numFaces:1,
      minFaceDetectionConfidence:.35,minFacePresenceConfidence:.35,minTrackingConfidence:.4,outputFacialTransformationMatrixes:true
    })
    status('STARTING','Allow camera access if prompted')
    stream=await navigator.mediaDevices.getUserMedia({video:{width:960,height:720},audio:false})
    video.srcObject=stream
    await video.play()
    stream.getVideoTracks()[0].onended=()=>stop('Camera disconnected. Reconnect it and press Start.')
    $('placeholder').hidden=true
    start.textContent='Stop camera'
    cal.disabled=false
    layout()
    if(!stream) return false // Guided setup rejected a mismatched display layout.
    previousTime=null
    lastFrame=performance.now()
    timer=setInterval(tick,50)
    return true
  }catch(e){
    const denied=desktop?'Allow camera access for desktop apps in Windows Settings and retry':'Allow camera access in site settings and retry'
    stop(e.name==='NotAllowedError'?denied:model?'Check the webcam and close other camera apps, then retry':'Model failed to load. Check the local server.')
    console.error(e)
    return false
  }finally{
    starting=false
    updateButtons()
  }
}
window.addEventListener('pagehide',()=>stop())


// Send only relative gains. The helper owns all baseline levels and restores
// them if this page stops sending fresh tracking decisions.
const power=$('power'), mixButton=$('enable'), rows=$('sources'), fade=$('fade')
const id=crypto.randomUUID()
let listedApps=[], mixerReady=false, mixGeneration=0
const appName=name=>edgeWindow(name)?'Microsoft Edge '+(listedApps.filter(a=>edgeWindow(a.name)).findIndex(a=>a.name===name)+1)
  :({msedge:'Microsoft Edge',zen:'Zen Browser'})[name.toLowerCase()]??name
let enabled=false, selected=null, mode='auto', lastList='', policy, layoutKey
const awayMode=$('awayMode'), awayLevel=$('awayLevel'), rememberTurn=$('rememberTurn'), rightLimit=$('rightLimit')
awayMode.value=localStorage.getItem('awayMode')||'minimum'
awayLevel.value=localStorage.getItem('awayLevel')??'10'
rightLimit.value=localStorage.getItem('rightLimit')||'24'
rememberTurn.checked=localStorage.getItem('rememberTurn')!=='false'
function awayControls(){
  $('minimumRow').hidden=awayMode.value!=='minimum'
  $('minimumText').textContent=awayLevel.value+'%'
  $('rightText').textContent=rightLimit.value+'°'
  $('rightLimitRow').hidden=names.length!==2
  $('turnHelp').textContent=(names.length===2?'Turn right past this angle for No screen. ':'Right is a screen in this layout. ')+
    (rememberTurn.checked?'A clear turn holds until your face returns. ':'')+'If the direction is unclear, No screen takes over after a short pause.'
}
for(const input of [awayMode,awayLevel,rightLimit,rememberTurn]){
  input.oninput=()=>{
    localStorage.setItem(input.id,input.type==='checkbox'?input.checked:input.value)
    awayControls()
    send()
  }
}
const screenName=i=>i===AWAY?'No screen':names[i]
const mixFocus=()=>mode==='auto'?selected:mode===AWAY?AWAY:Number(mode)
function readLayout(){
  awayControls()
  layoutKey='audio/'+names.join('/')
  policy=new Map(JSON.parse(localStorage.getItem(layoutKey)||'[]'))
  lastList=''
  $('mode').replaceChildren(new Option('Follow camera','auto'),...names.map((n,i)=>new Option('Test '+n,String(i))),new Option('Test No screen',AWAY))
  mode='auto'
  selected=null
}
readLayout()
fade.value=localStorage.getItem('audioFade')||'300'
fade.oninput=()=>{
  localStorage.setItem('audioFade',fade.value)
  $('fadeTime').textContent=(fade.value/1000).toFixed(1)+' s'
}
fade.oninput()
function persistRules(){
  localStorage.setItem(layoutKey,JSON.stringify(savedRules(policy,listedApps)))
}
function save(){
  persistRules()
  render(listedApps)
  send()
}
function routeFor(app){
  const rule=ruleFor(app,policy)
  return {...resolveRoute(app,rule,displays,names.length),name:app.name,floor:rule.floor,pause:rule.pause,shared:app.shared,sharedFade:rule.sharedFade}
}
function sourceRow(app){
  const rule=ruleFor(app,policy)
  policy.set(app.name,rule)
  const row=document.createElement('div')
  row.className='source'
  const title=document.createElement('div')
  title.className='appName'
  const mark=document.createElement('i')
  mark.setAttribute('aria-hidden','true')
  const name=appName(app.name)
  mark.textContent=edgeWindow(app.name)?'E'+name.split(' ').at(-1):name.slice(0,1).toUpperCase()
  mark.className=edgeWindow(app.name)?'edgeMark':''
  title.append(mark,document.createTextNode(name))
  title.append(document.createElement('span'),document.createElement('span'))
  const select=document.createElement('select')
  select.ariaLabel=appName(app.name)+' assignment'
  select.add(new Option('Auto',String(AUTO)))
  select.add(new Option('Ignore',String(IGNORE)))
  names.forEach((n,i)=>select.add(new Option(n,String(i))))
  const action=document.createElement('select')
  action.ariaLabel=appName(app.name)+' when away'
  if(app.shared) action.add(new Option('Off','off'))
  action.add(new Option('Fade','fade'))
  action.add(new Option('Pause','pause'))
  action.value=rule.pause?'pause':app.shared && !rule.sharedFade?'off':'fade'
  if(app.shared) action.title='Fade uses the AudioFocus Tab Volume extension on this window only.'
  action.onchange=()=>{
    rule.pause=action.value==='pause'
    rule.sharedFade=app.shared && action.value==='fade'
    sync()
    save()
  }
  const slider=document.createElement('input')
  slider.type='range'
  slider.ariaLabel=appName(app.name)+' background percentage'
  slider.value=rule.floor
  const out=document.createElement('output')
  out.textContent=rule.floor+'%'
  const ignoreLabel=document.createElement('label')
  ignoreLabel.className='check ignore'
  const ignore=document.createElement('input')
  ignore.type='checkbox'
  ignore.ariaLabel='Ignore '+appName(app.name)
  const ignoreText=document.createElement('b')
  ignoreText.textContent='Ignore'
  ignoreLabel.append(ignore,ignoreText)
  function sync(){
    ignore.checked=rule.screen===IGNORE
    action.disabled=ignore.checked
    slider.disabled=ignore.checked || (app.shared && !rule.sharedFade)
    out.textContent=app.shared && !rule.sharedFade?'—':rule.floor+'%'
    select.value=String(rule.screen)
    row.classList.toggle('ignored',ignore.checked)
  }
  function assign(value){
    if(rule.screen>=0) rule.last=rule.screen
    if(value===IGNORE && rule.screen!==IGNORE) rule.resume=rule.screen
    rule.screen=value
    sync()
    save()
  }
  select.onchange=()=>assign(Number(select.value))
  ignore.onchange=()=>assign(ignore.checked?IGNORE:rule.resume??AUTO)
  sync()
  slider.oninput=()=>{
    rule.floor=Number(slider.value)
    out.textContent=rule.floor+'%'
    save()
  }
  row.append(title,select,action,slider,out,ignoreLabel)
  return row
}
$('edgeSetup').ontoggle=async()=>{
  const folder=$('edgeFolder')
  if(!$('edgeSetup').open || !folder.hidden) return
  try{
    const response=await fetch('/edge-folder')
    if(response.ok){
      folder.textContent=await response.text()
      folder.hidden=false
    }
  }catch{ /* The relative folder instructions still work offline. */ }
}
function render(apps){
  listedApps=apps
  const list=JSON.stringify(apps.map(a=>a.name))
  let changed=list!==lastList
  if(changed){
    for(const name of policy.keys()){
      if(edgeWindow(name) && !apps.some(a=>a.name===name)) policy.delete(name)
    }
    lastList=list
    rows.replaceChildren(...apps.map(sourceRow))
  }
  const waitingForTab=[]
  apps.forEach((a,i)=>{
    const route=routeFor(a)
    const rule=policy.get(a.name)
    if(rule.screen===AUTO && route.found>=0 && rule.last!==route.found){
      rule.last=route.found
      changed=true
    }
    const [volume,windowInfo]=rows.children[i].querySelectorAll('span')
    volume.textContent=(a.manual?'Manual override':a.muted?'Muted':a.active?'Playing':'Idle')+
      ' · '+a.level+'%'+(a.count>1?' · '+a.count+' sessions':'')
    if(a.shared){
      const fadeTab=rule.sharedFade && !rule.pause && rule.screen!==IGNORE
      if(fadeTab && a.tabPlayers==null) waitingForTab.push(names[route.found]??appName(a.name))
      volume.textContent=fadeTab
        ? a.tabPlayers==null?'Fade waiting for extension':a.tabPlayers===0?'Connected · No player found':'Tab volume connected'
        :'Shared Windows volume · '+a.level+'%'
      volume.classList.toggle('needsScreen',!!fadeTab && !a.tabPlayers)
    }
    if(rule.pause && rule.screen!==IGNORE){
      const state=a.playback??'unavailable'
      if(['unsupported','ambiguous','unavailable','pause failed'].includes(state))
        volume.textContent=a.shared?'Waiting for a unique player':volume.textContent+' · Fade fallback ('+state+')'
      else if(!['playing','standby','checking'].includes(state)) volume.textContent=state.charAt(0).toUpperCase()+state.slice(1)
    }
    const display=route.found>=0?'Window · '+names[route.found]:''
    windowInfo.textContent=rule.screen===IGNORE?(display?display+' · Ignored':'Ignored · volume unchanged'):display?display:
      route.fallback?route.reason+' · using '+names[route.screen]:
      rule.screen===AUTO?route.reason+' · select a screen':route.reason
    windowInfo.classList.toggle('needsScreen',rule.screen===AUTO && route.screen<0)
  })
  const help=$('edgeHelp')
  help.hidden=!waitingForTab.length
  const title='Enable Edge fading on '+waitingForTab.join(' and ')
  if(!help.hidden && $('edgeTitle').textContent!==title) $('edgeTitle').textContent=title
  if(changed){
    persistRules()
    send()
  }
}
function gains(){
  const waiting=mode==='auto' && (!stream || step!==-1 || performance.now()-lastFrame>=1500)
  const focus=guided || waiting?null:mixFocus()
  const routes=listedApps.map(routeFor)
  const active=enabled?focus:null
  return {levels:levelsFor(active,routes,awayMode.value,+awayLevel.value),
    pause:pauseFor(active,routes,awayMode.value),sharedFade:sharedFadeFor(active,routes)}
}
function syncPower(){
  const camera=$('cameraState')
  camera.classList.toggle('on',!!stream)
  const text=stream?'Camera on':'Camera off'
  if(camera.lastChild.textContent!==text) camera.lastChild.textContent=text
  const label=starting?'Starting…':enabled?'Stop & restore':'Start'
  mixButton.hidden=mode==='auto' || enabled
  if(power.textContent!==label) power.textContent=label
  power.disabled=starting || (!enabled && (!mixerReady || !!guided))
  power.classList.toggle('running',enabled)
  power.title=enabled?'Stop the camera and restore app volumes':'Start the camera and automatic audio control'
}
function showState(note,waiting=false){
  syncPower()
  mixButton.textContent='Test audio'
  $('soundState').textContent=enabled?(waiting?'Audio waiting':'Audio control on'):'Audio control off'
  if($('mixInfo').textContent!==note) $('mixInfo').textContent=note
  $('mixInfo').classList.toggle('waiting',waiting)
  publishState()
}
function describeMix(levels){
  const assigned=activeRules(policy,listedApps)
  const present=listedApps.filter(a=>levels[a.name]!=null)
  if(guided) return showState('Look at the dot and press Space. Audio control resumes after calibration.',true)
  if(!listedApps.length) return showState('Waiting for an app on the default audio output. Start playback to connect.',true)
  if(!assigned.length) return showState('All apps are set to Ignore. Choose a screen for each app below.',true)
  if(mode==='auto'){
    if(step!==-1) return showState('Finish camera calibration to start mixing.',true)
    if(performance.now()-lastFrame>=1500) return showState(desktop?'Waiting for camera frames. Check that the camera is connected.':'Waiting for camera frames. Keep AudioFocus visible in its own window.',true)
    if(selected===null) return showState('Waiting for a steady screen selection. Original volumes are in use.',true)
  }
  if(!present.length && listedApps.some(a=>policy.get(a.name)?.screen===AUTO))
    return showState('Window location unclear. Choose a screen for the app below.',true)
  if(!present.length) return showState('No assigned apps found on the default audio output. Start playback to reconnect.',true)
  const focus=mixFocus()
  if(mode!=='auto') {
    highlight(focus,null)
    status('Audio test',screenName(focus)+' · Choose Follow camera to resume tracking.')
  }
  const awayLabel=awayMode.value==='minimum'?awayLevel.value+'% of normal':awayMode.selectedOptions[0].textContent
  const notes=[focus===AWAY?'No screen · '+awayLabel:'Foreground · '+names[focus]]
  if(present.some(a=>a.manual)) notes.push('Manual volume override. Stop and re-enable to resume control.')
  if(present.every(a=>!a.shared && !a.active && a.playback!=='paused by AudioFocus')) notes.push('Assigned apps are idle.')
  if(present.every(a=>a.muted)) notes.push('Assigned apps are muted.')
  if(focus!==AWAY && present.length>1 && new Set(present.map(a=>routeFor(a).screen)).size===1)
    notes.push('All assigned apps share one screen.')
  if(focus!==AWAY && present.every(a=>!policy.get(a.name).pause && policy.get(a.name).floor===100)) notes.push('Background levels are all at 100%.')
  const absent=assigned.filter(([name])=>!listedApps.some(a=>a.name===name))
  if(absent.length) notes.push('Waiting for '+absent.map(([name])=>appName(name)).join(', ')+'.')
  showState(notes.join('  ·  '))
}
function send(){
  if(!enabled) return
  const {levels,pause,sharedFade}=gains()
  describeMix(levels)
  const generation=mixGeneration
  fetch('/mixer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,fade:+fade.value,gains:levels,pause,sharedFade})})
    .then(r=>{if(!r.ok && enabled && generation===mixGeneration) disableMix(r.status===409?'Another tab controls audio.':'Mixer disconnected. Check the Windows helper.')})
    .catch(()=>{if(enabled && generation===mixGeneration) disableMix('Mixer disconnected. Check the Windows helper.')})
}
function disableMix(note='Audio control off'){
  mixGeneration++
  if(enabled) navigator.sendBeacon('/mixer',new Blob([JSON.stringify({id,fade:100,gains:{}})],{type:'application/json'}))
  enabled=false
  if(autoCamera) releaseCamera(note)
  showState(note)
}
function updateButtons(){
  syncPower()
  mixButton.disabled=starting || !!guided || (!enabled && !mixerReady)
  $('mode').disabled=starting || !!guided
  start.disabled=starting
  count.disabled=starting || !!guided
  if(desktop) $('reset').disabled=starting
}
async function enableMix(){
  if(starting || guided) return
  if(mode!=='auto' && stream) releaseCamera()
  if(mode==='auto' && !stream){
    showState('Starting the camera. Allow access if prompted.')
    if(!await startCamera()) return
    autoCamera=true
  }
  if(!mixerReady) return disableMix('Mixer disconnected. Check the Windows helper.')
  enabled=true
  send()
}
power.onclick=()=>{
  if(enabled) return stop('Audio restored. Press Start to resume.')
  mode=$('mode').value='auto'
  return enableMix()
}
mixButton.onclick=()=>enabled?disableMix():enableMix()
$('mode').onchange=()=>{
  mode=$('mode').value
  syncPower()
  if(!enabled) return
  if(mode!=='auto' && stream) releaseCamera()
  if(mode==='auto' && !stream){
    disableMix()
    return enableMix()
  }
  send()
}
count.addEventListener('change',()=>{disableMix();readLayout();poll()})
async function poll(){
  try{
    const response=await fetch('/mixer')
    const apps=await response.json()
    if(!apps) throw Error()
    mixerReady=true
    updateButtons()
    render(apps)
    const notice=apps.length?'':'Play audio in an app to see its controls here.'
    if($('unavailable').textContent!==notice) $('unavailable').textContent=notice
  }catch{
    mixerReady=false
    if(enabled) disableMix('Disconnected from Windows audio.')
    updateButtons()
    $('unavailable').textContent='Waiting for Windows audio. If this continues, check your output device and reopen AudioFocus.'
  }
}
function publishState(){
  if(!desktop) return
  const summary=guided?'Calibrating':enabled?$('mixInfo').textContent.split('  ·  ')[0]:stream?'Camera preview':'Ready'
  notifyHost({type:'state',enabled,camera:!!stream,summary})
}
if(desktop){
  resetLabel.textContent='Recalibrate'
  $('reset').disabled=false
  $('reset').onclick=recalibrate
  $('welcome').hidden=Object.keys(localStorage).some(k=>k.startsWith('pose2/') && k.endsWith('/guide3'))
  if(![2,3].includes(displays.length)){
    $('welcome').hidden=false
    $('welcome').textContent='Connect two or three side-by-side displays, then quit and reopen AudioFocus to calibrate.'
  }
  $('hint').textContent='Use Recalibrate for eye assistance. Look at the top left, bottom right and centre dots on each screen and press Space at each one.'
  $('cal').hidden=true
  desktop.addEventListener('message',({data})=>{
    switch(data.type){
      case 'capture':
        if(guided && deadline==null){deadline=performance.now();tick()}
        break
      case 'cancel':cancelGuide();break
      case 'start':if(!enabled && !starting) power.click();break
      case 'stop':stop();break
      case 'recalibrate':recalibrate();break
    }
  })
  publishState()
  setInterval(publishState,500)
}
poll()
setInterval(poll,400)
setInterval(send,350)
