import test from 'node:test'
import assert from 'node:assert/strict'
import {CalibrationRun,guideReferences} from './public/calibration.js'
import {captureSample,readEyes} from './public/gaze.js'
import {Tracker,AWAY} from './public/focus.js'
const pair=['Left','Centre']
const displays=[{id:'D2',width:1920},{id:'D1',width:3440}]

test('each monitor gets a top left, bottom right and centre target; a miss stays put',()=>{
  const run=new CalibrationRun(pair,displays)
  assert.equal(run.message().deviceId,'D1')
  assert.equal(run.record(null),false)
  assert.equal(run.index,0)
  assert.throws(()=>run.finish())
  for(const [i,yaw] of [15,-17,0,42,21,35].entries()){
    const m=run.message()
    assert.equal(m.deviceId,i<3?'D1':'D2')
    assert.equal(m.fraction,[.07,.93,.5][i%3])
    assert.equal(m.vertical,m.fraction)
    assert.equal(run.record([yaw,0]),i===5)
  }
  const refs=guideReferences(run.finish(),displays)
  assert.deepEqual(refs.targets,[[35,0],[0,0]])
  assert.equal(refs.gaze,null)
  assert.equal(refs.edge.gap,6)
})

test('rejects mismatched layouts and insufficient separation, retains usable centre readings',()=>{
  assert.throws(()=>new CalibrationRun(pair,[]))
  const run=new CalibrationRun(pair,displays)
  for(const yaw of [16,-17,0,40,16,1]) run.record([yaw,0])
  assert.ok(run.error)
  assert.equal(run.current.i,0)
  assert.equal(run.record([35,0]),true)
  assert.equal(guideReferences(run.finish(),displays).edge,null)
})

test('three monitors get nine readings and reject a reversed right screen',()=>{
  const run=new CalibrationRun([...pair,'Right'],[...displays,{id:'D3',width:1920}])
  for(const yaw of [15,-15,0,40,20,30,-20,-40,29]) run.record([yaw,0])
  assert.equal(run.current.deviceId,'D3')
  assert.equal(run.index,8)
  assert.ok(run.record([-31,0]))
  assert.deepEqual(run.finish().map(row=>row[2][0]),[30,0,-31])
})

function landmarks(x,gap,angle=0){
  const points=[]
  for(const [base,ids] of [[300,[33,133,159,145,468]],[420,[362,263,386,374,473]]]){
    const offsets=[[-20,0],[20,0],[0,-gap/2],[0,gap/2],[x,0]]
    ids.forEach((id,i)=>{
      const [dx,dy]=offsets[i]
      points[id]={x:(base+dx*Math.cos(angle)-dy*Math.sin(angle))/960,
        y:(250+dx*Math.sin(angle)+dy*Math.cos(angle))/720}
    })
  }
  return points
}
test('iris displacement is relative to eye corners, works on a tilt, ignores blinks and allows one eye',()=>{
  const mesh=landmarks(4,10,.4)
  const both=readEyes(mesh,960,720)
  assert.equal(both.count,2)
  assert.ok(Math.abs(both.x-.1)<1e-6)
  delete mesh[468]
  assert.equal(readEyes(mesh,960,720).count,1)
  assert.equal(readEyes(landmarks(0,2),960,720),null)
  assert.equal(readEyes([],960,720),null)
  const mismatch=landmarks(6,10)
  mismatch[473]=landmarks(-6,10)[473]
  assert.equal(readEyes(mismatch,960,720),null)
})

test('Space samples fresh, similar poses only and rejects a blink or outlier without requiring a long hold',()=>{
  const frames=[[250,0,.5],[350,-20,.4],[380,1,.1],[430,0,.11],[480,0,.35],[500,0,null]]
    .map(([now,yaw,x])=>({now,point:[yaw,2],eyes:x==null?null:{x}}))
  assert.deepEqual(captureSample(frames,500),[0,2,.11])
  assert.equal(captureSample(frames,720),null)
  assert.deepEqual(captureSample(frames.slice(-1),500),[0,2,null])
})

test('calibrated eyes can distinguish screens with a stationary head in either camera orientation',()=>{
  for(const sign of [1,-1]){
    const run=new CalibrationRun(pair,displays)
    for(const x of [.05,-.19,-.07,.21,.07,.14]) run.record([0,0,x*sign])
    const {gaze,targets,edge}=guideReferences(run.finish(),displays)
    assert.ok(gaze)
    const tracker=new Tracker()
    let time=0
    function hold(x){
      let r
      for(let j=0;j<16;j++) r=tracker.update([0,0],time+=50,targets,300,1,edge,{gaze,eyes:x==null?null:{x:x*sign}})
      return r.active
    }
    assert.equal(hold(.14),0)
    assert.equal(hold(null),0)
    assert.equal(hold(-.07),1)
  }
})
test('normal head movement still detects conversation on the right and works without iris data',()=>{
  const run=new CalibrationRun(pair,displays)
  for(const [yaw,x] of [[14,.06],[-16,-.09],[0,0],[35,.13],[18,.04],[26,.08]]) run.record([yaw,0,x])
  const {gaze,targets,edge}=guideReferences(run.finish(),displays)
  assert.ok(gaze)
  const tracker=new Tracker()
  let time=0
  function hold(yaw,eyes){
    let r
    for(let j=0;j<16;j++) r=tracker.update([yaw,0],time+=50,targets,300,1,edge,{gaze,eyes})
    return r.active
  }
  assert.equal(hold(26,null),0)
  assert.equal(hold(0,{x:0}),1)
  assert.equal(hold(-30,{x:.08}),AWAY)
})
