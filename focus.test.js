import test from 'node:test'
import assert from 'node:assert/strict'
import {AWAY,Tracker,patch,profileMatch,classify,boundary,reference,pose} from './public/focus.js'
const targets=[[-25,0],[0,0],[25,0]]
function scenario(){
  let now=0, t=new Tracker()
  return (x,n=1)=>{
    let r
    while(n--) r=t.update(x===null?null:[x,0],now+=100,targets,1200,3)
    return r.active
  }
}
test('three screens, glance and boundary',()=>{
 const run=scenario()
 assert.equal(run(-25,12),null)
 assert.equal(run(-25),0)
 assert.equal(run(25,6),0)
 assert.equal(run(-25,20),0)
 assert.equal(run(-12.5,20),0)
 assert.equal(run(0,20),1)
 assert.equal(run(25,20),2)
})
test('single photo and refinement',()=>{
 assert.equal(reference([]),null)
 assert.deepEqual(reference([[10,3]]),[10,3])
 assert.deepEqual(reference([[10,3],[12,5]]),[11,4])
 assert.ok(classify([0,0],[[0,0],[4,0]],8).clear)
})
test('matrix angle and two screen switch',()=>{
 assert.deepEqual(pose([0,0,0,0,0,0,0,0,1,0,1]),[45,0])
 const t=new Tracker()
 for(let i=0;i<40;i++) t.update([i<20?-25:25,0],i*100,[targets[0],targets[2]],1200,3)
 assert.equal(t.active,1)
})

test('inner edges shift the boundary only for distinct, ordered readings',()=>{
 const pair=[[20,0],[0,0]]
 assert.equal(boundary(pair,[[10,0],[9,0]]),null)
 assert.equal(boundary(pair,[[6,0],[9,0]]),null)
 const edge=boundary(pair,[[8,0],[4,0]])
 const t=new Tracker()
 for(let i=0;i<20;i++) t.update([8,0],i*100,pair,1200,3,edge)
 assert.equal(t.active,0)
 for(let i=20;i<40;i++) t.update([4,0],i*100,pair,1200,3,edge)
 assert.equal(t.active,1)
})

test('wide turns work on both sides without extending the middle or accepting a nod',()=>{
 assert.ok(classify([-55,0],targets,3).clear)
 assert.ok(classify([55,0],targets,3).clear)
 assert.equal(classify([-55,25],targets,3).clear,false)
 assert.equal(classify([20,0],targets,3).index,2)
 const run=scenario()
 assert.equal(run(-55,20),0)
 assert.equal(run(55,20),2)
})
test('side views tolerate translation and reject blank or ambiguous frames',()=>{
 const box={x:40,y:40,size:50}
 const scene=shift=>Uint8Array.from({length:6400},(_,i)=>Math.round(120+45*Math.sin((i%80-shift)/4)+40*Math.cos(Math.floor(i/80)/3)))
 const view={box,pattern:patch(scene(0),80,80,box)}
 assert.equal(profileMatch(scene(3),80,80,[null,view]).index,1)
 assert.equal(profileMatch(scene(3),80,80,[view,view]),null)
 assert.equal(profileMatch(new Uint8Array(6400),80,80,[view]),null)
})

test('slow consecutive camera frames can select and switch screens',()=>{
  for(const period of [500,1000]){
    const tracker=new Tracker()
    for(let i=0;i<4;i++) tracker.update([0,0],period*i,targets,1200,3)
    assert.equal(tracker.active,1)
    for(let i=4;i<8;i++) tracker.update([-25,0],period*i,targets,1200,3)
    assert.equal(tracker.active,0)
  }
})
test('a missing face or a stalled camera breaks a pending slow switch',()=>{
  const t=new Tracker()
  t.update([-25,0],0,targets,1200,3)
  t.update([-25,0],1800,targets,1200,3)
  assert.equal(t.active,null)
  t.update(null,2200,targets,1200,3)
  t.update([-25,0],3000,targets,1200,3)
  assert.equal(t.active,null)
})
test('calibrated edge readings and decisive turns survive tilt',()=>{
  const pair=[[35.2,0],[.8,0]]
  const edge=boundary(pair,[[20.15,3],[15.85,-2]])
  assert.ok(edge)
  for(const [yaw,i] of [[20.15,0],[15.85,1],[28,0],[.8,1],[57,0]]){
    const choice=classify([yaw,-16],pair,2,edge)
    assert.equal(choice.clear,true)
    assert.equal(choice.index,i)
  }
  assert.equal(classify([18,0],pair,2,edge).clear,false)
  assert.equal(classify([35.2,28],pair,2,edge).clear,false)
})
test('clear left and right turns switch within 500ms, including a missed frame',()=>{
  const t=new Tracker()
  for(let ms=0;ms<600;ms+=50) t.update([0,0],ms,targets,400,2)
  for(let ms=600;ms<1100;ms+=50) t.update(ms===850?null:[-28,14],ms,targets,400,2)
  assert.equal(t.active,0)
  for(let ms=1100;ms<1600;ms+=50) t.update([30,-12],ms,targets,400,2)
  assert.equal(t.active,2)
})
test('a brief glance followed by a return cannot take over',()=>{
  const t=new Tracker()
  for(let ms=0;ms<1600;ms+=50){
    t.update(ms>=600 && ms<900?[-25,0]:[0,0],ms,targets,400,2)
    if(ms>=500) assert.equal(t.active,1)
  }
})

// Reproduce the two-display desk with both webcam orientations.
function desk(anchors=[[35.2,0],[.8,0]],options={}){
  const tracker=new Tracker()
  let now=0
  return (angle,frames=1,tilt=0)=>{
    let state
    while(frames--) state=tracker.update(angle===null?null:[angle,tilt],now+=50,anchors,400,2,null,options)
    return state
  }
}
test('a turn lost before crossing the join holds Left until Centre is seen again',()=>{
  for(const sign of [1,-1]){
    const move=desk([[35.2*sign,0],[.8*sign,0]])
    assert.equal(move(.8*sign,12).active,1)
    for(const yaw of [4,9,14]) move(yaw*sign)
    assert.equal(move(null,2).active,1)
    assert.equal(move(null,10).active,0)
    assert.equal(move(null,1200).active,0)
    assert.equal(move(.8*sign).active,0)
    assert.equal(move(.8*sign,10).active,1)
  }
})
test('visible conversation on the right and loss mid-turn both select No screen',()=>{
  const move=desk()
  move(1,12)
  assert.equal(move(-10,12).active,1)
  assert.equal(move(-32,13).active,AWAY)
  assert.equal(move(null,200).active,AWAY)
  assert.equal(move(1,12).active,1)
  move(-4)
  move(-12)
  assert.equal(move(null,15).active,AWAY)
})
test('a third screen catches the same right turn and holds through loss',()=>{
  const move=desk([[35,0],[0,0],[-30,0]])
  move(0,12)
  move(-6)
  move(-13)
  assert.equal(move(null,120).active,2)
  assert.equal(move(-32,14).active,2)
})
test('brief losses, reversals and unconfirmed starts do not lock a side',()=>{
  const move=desk()
  assert.equal(move(null,2).active,null)
  move(0,12)
  move(15)
  move(null,2)
  assert.equal(move(0,12).active,1)
  move(24)
  move(10)
  move(3)
  assert.equal(move(null,25).active,AWAY)
})
test('stationary loss and an extended nod use No screen without guessing a turn',()=>{
  const move=desk()
  move(1,12)
  assert.equal(move(null,6).active,1)
  assert.equal(move(null,22).active,AWAY)
  move(1,12)
  assert.equal(move(1,25,38).active,AWAY)
})
test('turn memory can be disabled and right limit adjusted',()=>{
  const move=desk(undefined,{remember:false,rightLimit:35})
  move(0,12)
  assert.equal(move(-26,15).active,1)
  move(0,12)
  move(9)
  move(19)
  assert.equal(move(null,30).active,AWAY)
})

test('a missing frame after a slow real sample holds the side, while a stream stall clears it',()=>{
  const t=new Tracker()
  const pair=[[35,0],[1,0]]
  for(const ms of [0,1000,2000]) t.update([35,0],ms,pair,400,2)
  for(const ms of [3000,4000,5000]) assert.equal(t.update(null,ms,pair,400,2).active,0)
  assert.equal(t.update(null,7000,pair,400,2).active,null)
})
