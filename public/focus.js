export function pose(m) {
  // Third column of the rotation matrix is the face's forward vector.
  return [Math.atan2(m[8],m[10]),Math.atan2(m[9],Math.hypot(m[8],m[10]))].map(a=>a*180/Math.PI)
}
export const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
export function reference(samples){
  if(!samples.length) return null
  return [0,1].map(i=>samples.reduce((sum,p)=>sum+p[i],0)/samples.length)
}
// The monitors are side by side. Vertical motion should not move the boundary.
export function boundary(targets,edges){
  if(targets.length!==2 || edges?.length!==2) return null
  const [[a],[b]]=targets
  const direction=Math.sign(b-a)
  const [left,right]=edges.map(([yaw])=>(yaw-a)*direction)
  if(!(left>=0 && right<=Math.abs(b-a) && right-left>=2)) return null
  return {offset:(edges[0][0]+edges[1][0]-a-b)/2,gap:right-left}
}

export function classify(point,targets,margin,edge=null){
  const yaw=point[0]-(edge?.offset??0)
  const [best,next]=targets.map(([x],i)=>({i,d:Math.abs(x-yaw)})).sort((a,b)=>a.d-b.d)
  const span=Math.abs(targets[best.i][0]-targets[next.i][0])
  const gap=next.d-best.d
  const tolerance=Math.min(margin,span*.45,edge?edge.gap*.7:Infinity)
  const tilt=Math.abs(point[1]-targets[best.i][1])
  const clear=span>=2 && gap>=tolerance && tilt<=22 && best.d<=Math.max(40,span/2)
  const strength=Math.min(1,gap/Math.max(span,1))
  return {index:best.i,clear,nearEdge:gap<Math.min(span*.35,7),
    confidence:clear?Math.round(100*strength*(1-.3*tilt/22)):0}
}
export const AWAY='away'

// Work relative to the calibrated Centre, regardless of webcam mirroring.
function horizontal(yaw,targets){
  const centre=targets[1][0]
  return (yaw-centre)*Math.sign(centre-targets[0][0])
}
function inferLoss(history,targets,rightLimit){
  if(!history.length) return null
  const {x,tilt}=history.at(-1)
  if(tilt>24) return null
  const leftSpan=Math.max(8,Math.abs(targets[0][0]-targets[1][0]))
  const rightSpan=targets[2]?Math.max(8,Math.abs(targets[2][0]-targets[1][0])):rightLimit
  const xs=history.map(h=>h.x)
  const leftTravel=Math.max(...xs)-x
  const rightTravel=x-Math.min(...xs)
  // Recent travel can identify the intended display even before its edge.
  // Reject a reversal towards Centre and small movements around neutral.
  if(x<=-leftSpan*.55 || (x<=-Math.max(6,leftSpan*.28) && leftTravel>=6 && rightTravel<4)) return 0
  const right=targets.length===3?2:AWAY
  if(x>=rightSpan*.65 || (x>=Math.max(7,rightSpan*.3) && rightTravel>=6 && leftTravel<4)) return right
  return null
}

export class Tracker {
  active=null
  pending=null
  last=null
  history=[]
  lost=null
  decide(index,now,dwell){
    if(index==null || index===this.active) this.pending=null
    else if(this.pending!==index){this.pending=index;this.since=now}
    const progress=this.pending===null?0:Math.min(1,(now-this.since)/dwell)
    if(progress>=1){this.active=this.pending;this.pending=null}
    return {active:this.active,pending:this.pending,progress}
  }
  update(point,now,targets,delay,margin,edge=null,options={}){
    const {remember=true,rightLimit=24,profile=null}=options
    const gap=this.last===null?Infinity:now-this.last
    this.last=now
    if(gap>450){this.smoothed=null;this.look=null}
    if(gap>=1500) this.history=[]
    // Distinguish a stalled camera from live frames with no landmarks.
    if(gap>=1500){this.pending=null;this.lost=null;this.active=null}
    if(!point){
      this.look=null
      if(!this.lost) this.lost={at:now,turn:inferLoss(this.history,targets,rightLimit)}
      const elapsed=now-this.lost.at
      const turn=remember?this.lost.turn:null
      const candidate=turn??profile
      if(elapsed<150){
        if(elapsed>=100 && this.pending!==candidate) this.pending=null
        return {active:this.active,pending:null,missing:true}
      }
      const index=candidate??AWAY
      const dwell=candidate==null?Math.max(1000,delay):delay
      if(this.pending!==index && this.active!==index){
        this.pending=index
        this.since=this.lost.at
      }
      return {...this.decide(index,now,dwell),missing:true,remembered:turn!==null,
        profile:turn===null && profile!==null}
    }
    if(this.lost){
      if(now-this.lost.at>=125){this.smoothed=null;this.history=[];this.pending=null}
      this.lost=null
    }
    const x=horizontal(point[0],targets)
    this.history=this.history.filter(h=>now-h.time<=400)
    this.history.push({x,time:now,tilt:Math.min(...targets.map(t=>Math.abs(point[1]-t[1])))})
    const weight=this.smoothed && Math.abs(point[0]-this.smoothed[0])<4 ? .45 : .72
    this.smoothed=point.map((v,i)=>this.smoothed?this.smoothed[i]*(1-weight)+v*weight:v)
    // The combined direction classifies screens only. Talking to someone
    // on the right and remembered turns still depend on physical head motion.
    const {gaze,eyes}=options
    let pose
    if(gaze && eyes && Number.isFinite(eyes.x)){
      const yaw=point[0]+gaze.k*eyes.x
      this.look=this.look==null?yaw:this.look*.45+yaw*.55
      pose=classify([this.look,this.smoothed[1]],gaze.targets,margin,gaze.edge)
    }else{
      this.look=null
      pose=classify(this.smoothed,targets,margin,edge)
    }
    const right=horizontal(this.smoothed[0],targets)
    const offRight=targets.length===2 && right>=rightLimit-(this.active===AWAY?3:0)
    const offTilt=Math.min(...targets.map(t=>Math.abs(this.smoothed[1]-t[1])))>26
    const outside=offRight || offTilt
    const index=outside?AWAY:pose.clear?pose.index:null
    const dwell=offTilt?Math.max(800,delay):!outside && pose.nearEdge?Math.max(delay,550):delay
    return {...this.decide(index,now,dwell),clear:outside || pose.clear,
      outside,confidence:outside?0:pose.confidence}
  }
}
// Compare low-resolution, locally normalised head patches. No full frames
// or profile features leave the page or survive a camera stop.
export function patch(data,width,height,box){
  const {x,y,size}=box
  if(size<14 || x-size/2<0 || y-size/2<0 || x+size/2>=width || y+size/2>=height) return null
  const values=[]
  for(let j=-9;j<=9;j++) for(let i=-9;i<=9;i++){
    if(i*i+j*j>85) continue
    values.push(data[Math.round(y+j*size/20)*width+Math.round(x+i*size/20)])
  }
  const avg=values.reduce((a,b)=>a+b,0)/values.length
  const norm=Math.sqrt(values.reduce((a,b)=>a+(b-avg)**2,0))
  return norm<9*Math.sqrt(values.length)?null:values.map(v=>(v-avg)/norm)
}
export function profileMatch(data,w,h,photos){
  const scores=photos.map((photo,index)=>{
    let score=0
    if(photo){
      const {x,y,size}=photo.box
      for(const zoom of [.9,1,1.1]) for(let dx=-3;dx<=3;dx++) for(let dy=-2;dy<=2;dy++){
        const v=patch(data,w,h,{x:x+dx*size*.06,y:y+dy*size*.06,size:size*zoom})
        if(!v) continue
        let dot=0
        for(let k=0;k<v.length;k++) dot+=v[k]*photo.pattern[k]
        score=Math.max(score,dot)
      }
    }
    return {index,score}
  }).sort((a,b)=>b.score-a.score)
  const [best,second]=scores
  return best?.score>=.77 && best.score-(second?.score??0)>=.07?best:null
}
