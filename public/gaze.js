// MediaPipe Face Landmarker. Project the iris onto the line between the
// eye corners, in pixels, so camera roll, distance and aspect ratio cancel.
function readEye(points,width,height,[start,end,top,bottom,iris]){
  const [a,b,t,d,p]=[start,end,top,bottom,iris].map(i=>points[i])
  if(![a,b,t,d,p].every(q=>q && Number.isFinite(q.x) && Number.isFinite(q.y))) return null
  const dx=(b.x-a.x)*width,dy=(b.y-a.y)*height
  const length=dx*dx+dy*dy
  if(length<100) return null
  const across=q=>((q.x-a.x)*width*dx+(q.y-a.y)*height*dy)/length
  const down=q=>((q.y-a.y)*height*dx-(q.x-a.x)*width*dy)/length
  const gap=down(d)-down(t)
  const x=across(p),y=down(p)
  if(gap<.10 || gap>.65 || x<.08 || x>.92 || y<down(t)-.045 || y>down(d)+.045) return null
  return {x:x-.5,width:Math.sqrt(length)}
}
export function readEyes(points,width,height){
  if(!points?.[468] && !points?.[473]) return null
  const eyes=[[33,133,159,145,468],[362,263,386,374,473]]
    .map(ids=>readEye(points,width,height,ids)).filter(Boolean).sort((a,b)=>b.width-a.width)
  if(!eyes.length) return null
  // Ignore a strongly foreshortened eye on a side turn.
  if(eyes.length===1 || eyes[1].width<eyes[0].width*.6) return {x:eyes[0].x,count:1}
  if(Math.abs(eyes[0].x-eyes[1].x)>.16) return null
  return {x:(eyes[0].x+eyes[1].x)/2,count:2}
}

const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length
function median(xs){return xs.sort((a,b)=>a-b)[Math.floor(xs.length/2)]}

// Only use recent frames from this target. A single good reading is enough.
// Keep angles and a relative iris offset only. Discard the raw landmarks.
export function captureSample(frames,now){
  const fresh=frames.filter(f=>now-f.now<=180 && f.point)
  if(!fresh.length) return null
  const newest=fresh.at(-1).point
  const stable=fresh.filter(f=>Math.abs(f.point[0]-newest[0])<=4 && Math.abs(f.point[1]-newest[1])<=5)
  const eyes=stable.filter(f=>f.eyes)
  return [median(stable.map(f=>f.point[0])),median(stable.map(f=>f.point[1])),
    eyes.length?median(eyes.map(f=>f.eyes.x)):null]
}

// Learn how much an iris shift adds to head yaw using the known horizontal
// locations of the targets. The sign is learned too (mirrored cameras).
// Never use vertical gaze as a proxy for horizontal position.
export function fitGaze(samples,displays){
  if(!samples || samples.length!==displays.length || samples.some(row=>row.length!==3)) return null
  const dots=[]
  let left=0
  for(const [i,row] of samples.entries()){
    const width=displays[i].width||1
    if(!Number.isFinite(row[2]?.[2]) || row.filter(s=>Number.isFinite(s?.[2])).length<2) return null
    for(const [j,s] of row.entries()) if(Number.isFinite(s[2])){
      dots.push({px:left+width*[.07,.93,.5][j],yaw:s[0],iris:s[2]})
    }
    left+=width
  }
  const iris=dots.map(d=>d.iris)
  if(Math.max(...iris)-Math.min(...iris)<.045) return null
  const mid=mean(dots.map(d=>d.px))
  const xx=dots.reduce((s,d)=>s+(d.px-mid)**2,0)
  function fit(k){
    const ys=dots.map(d=>d.yaw+k*d.iris)
    const avg=mean(ys)
    const xy=ys.reduce((s,y,i)=>s+(y-avg)*(dots[i].px-mid),0)
    const yy=ys.reduce((s,y)=>s+(y-avg)**2,0)
    return yy>0?xy/Math.sqrt(xx*yy):0
  }
  // A small preference for a moderate contribution avoids selecting an
  // extreme weight when head and eye motion are highly correlated.
  const base=fit(0)
  let best=null
  for(let k=-160;k<=160;k+=5){
    if(Math.abs(k)<30) continue
    const agreement=fit(k)
    if(Math.abs(agreement)<.78 || Math.abs(agreement)<Math.abs(base)-.045) continue
    const sign=Math.sign(agreement)
    const targets=samples.map(row=>[row[2][0]+k*row[2][2],row[2][1]])
    if(targets.some((t,i)=>i && sign*(t[0]-targets[i-1][0])<4)) continue
    const score=Math.abs(agreement)-.00035*Math.abs(Math.abs(k)-95)
    if(!best || score>best.score) best={k,score,targets}
  }
  return best
}
