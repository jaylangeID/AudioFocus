import {fitGaze} from './gaze.js'
import {boundary} from './focus.js'

// Each row is [top left, bottom right, centre]. The centre is our head-only
// reference. Use the inside corners as additional boundary information.
export function guideReferences(samples,displays){
  const targets=samples.map(row=>row[2].slice(0,2))
  const gaze=fitGaze(samples,displays)
  let edge=null
  if(samples.length===2){
    const corners=[samples[0][1],samples[1][0]]
    edge=boundary(targets,corners)
    if(gaze && corners.every(p=>Number.isFinite(p[2])))
      gaze.edge=boundary(gaze.targets,corners.map(p=>[p[0]+gaze.k*p[2],p[1]]))
  }
  return {targets,gaze,edge}
}

export class CalibrationRun {
  constructor(names,displays){
    if(names.length!==displays.length || ![2,3].includes(names.length)) throw Error('Match the layout to the connected displays.')
    this.displays=displays
    this.samples=names.map(()=>[])
    const positions=[['top left',.07],['bottom right',.93],['centre',.5]]
    this.steps=(names.length===2?[1,0]:[1,0,2]).flatMap(i=>
      positions.map(([label,fraction],slot)=>({i,slot,deviceId:displays[i].id,fraction,vertical:fraction,label:names[i]+' · '+label})))
    this.index=0
    this.error=''
  }
  get current(){return this.steps[this.index]}
  message(){
    const {deviceId,fraction,vertical,label}=this.current
    return {type:'target',deviceId,fraction,vertical,label:(this.index+1)+' / '+this.steps.length+'   '+label,
      hint:this.error||'Look at the dot with your eyes open. Turn naturally.'}
  }
  record(point){
    const {i,slot}=this.current
    this.error=''
    if(!point || !Number.isFinite(point[0]) || !Number.isFinite(point[1])){
      this.error='Face not visible. Turn slightly back and retry.'
      return false
    }
    this.samples[i][slot]=[point[0],point[1],Number.isFinite(point[2])?point[2]:null]
    if(this.index===this.steps.length-1){
      const {targets,gaze}=guideReferences(this.samples,this.displays)
      const sign=Math.sign(targets[1][0]-targets[0][0])
      const ordered=targets.every((t,j)=>!j || sign*(t[0]-targets[j-1][0])>=2)
      if(!ordered && !gaze){
        const retry=Math.abs(targets[0][0]-targets[1][0])<2?0:i
        this.index=this.steps.findIndex(s=>s.i===retry && s.slot===2)
        this.error='Screens too similar. Turn a little further and retry.'
        return false
      }
    }
    this.index++
    return !this.current
  }
  finish(){
    if(this.current) throw Error('Calibration is incomplete.')
    return this.samples
  }
}
