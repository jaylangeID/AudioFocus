const host=window.chrome.webview
window.onerror=err=>host.postMessage({type:'err',err:String(err)})
window.onunhandledrejection=err=>host.postMessage({type:'err',err:String(err.reason)})
localStorage.clear()
const left={name:'msedge@7-A',level:100,display:'L',shared:true,tabPlayers:1,playback:'standby'}
const centre={...left,name:'msedge@7-B',display:'C',tabPlayers:null,playback:'playing'}
window.apps=[left,centre,{name:'Spotify',level:30,display:'L',active:true},{name:'Teams',level:100,display:'C',active:false}]
localStorage.setItem('audio/Left/Centre',JSON.stringify([['msedge/display/L',{screen:-2,sharedFade:true,floor:33}],['msedge/display/C',{screen:-2,pause:true,floor:33}],['Spotify',{screen:-2,floor:30}]]))
window.fetch=async path=>({ok:true,json:async()=>path==='/screens'?[{id:'L',width:1920,height:1080},{id:'C',width:3440,height:1440,primary:true}]:window.down?null:window.apps,text:async()=>'AudioFocus/edge-extension'})
navigator.sendBeacon=()=>true
Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
  const track=window.latestTrack=new MediaStreamTrackGenerator({kind:'video'})
  // Generated tracks can have a fresh ID on each start. Simulate reopening the same webcam.
  track.getSettings=()=>({deviceId:'fixture-camera'})
  const writer=track.writable.getWriter()
  const canvas=new OffscreenCanvas(64,64)
  const g=canvas.getContext('2d')
  const frames=setInterval(async()=>{
    if(track.readyState!=='live') return clearInterval(frames)
    g.fillStyle='navy';g.fillRect(0,0,64,64)
    const f=new VideoFrame(canvas,{timestamp:Math.trunc(1000*performance.now())})
    if(track.readyState==='live') await writer.write(f)
    f.close()
  },35)
  return new MediaStream([track])
}})
export const FilesetResolver={forVisionTasks:async()=>null}
export const FaceLandmarker={createFromOptions:async()=>({detectForVideo(){
  const message=document.getElementById('message').textContent
  let n=Number(message[0])
  let yaw=[0,14,-16,0,35,18,26][n]
  let shift=[0,.06,-.09,0,.13,.04,.08][n]
  if(!n){
    yaw=7
    shift=-.04
  }
  const r=yaw*Math.PI/180
  const mesh=Array.from({length:478},()=>({x:.5,y:.5}))
  for(const [base,ids] of [[20,[33,133,159,145,468]],[45,[362,263,386,374,473]]]){
    const offsets=[[-9,0],[9,0],[0,-2],[0,2],[shift*18,0]]
    ids.forEach((id,i)=>{mesh[id]={x:(base+offsets[i][0])/64,y:(30+offsets[i][1])/64}})
  }
  return {faceLandmarks:[mesh],facialTransformationMatrixes:[{data:{8:Math.sin(r),9:0,10:Math.cos(r)}}]}
}})}
