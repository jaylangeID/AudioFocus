import {test} from 'node:test'
import assert from 'node:assert/strict'
import {AUTO,IGNORE,resolveRoute,levelsFor,pauseFor,sharedFadeFor,defaultRule,ruleFor,savedRules,activeRules} from './public/routing.js'
const displays=[{id:'left'},{id:'primary'}]
const route=(name,display,rule=defaultRule(name))=>({
  name,floor:rule.floor,...resolveRoute({name,display},rule,displays,2)
})
test('Zen moves between screens, Edge uses its remembered screen with two windows',()=>{
  const edge=route('msedge','',{screen:AUTO,last:0,floor:10})
  const zen=route('zen','primary',{screen:AUTO,floor:10})
  assert.equal(edge.fallback,true)
  assert.deepEqual(levelsFor(0,[edge,zen]),{msedge:1,zen:.1})
  assert.deepEqual(levelsFor(1,[edge,zen]),{msedge:.1,zen:1})
  assert.deepEqual(levelsFor(null,[edge,zen]),{})
  assert.equal(route('zen','left',{screen:AUTO,last:1}).screen,0)
})
test('Ignore and pins take precedence, ambiguity without a fallback leaves volume alone',()=>{
  assert.equal(route('zen','primary',{screen:0}).screen,0)
  assert.equal(route('zen','primary',{screen:IGNORE}).screen,IGNORE)
  assert.equal(route('zen','').screen,IGNORE)
  assert.equal(route('zen',null).screen,IGNORE)
  assert.equal(route('OUTLOOK','primary').screen,IGNORE)
  assert.equal(resolveRoute({display:'primary'},{screen:AUTO},displays,3).screen,IGNORE)
  assert.equal(resolveRoute({display:'right'},{screen:AUTO},[...displays,{id:'right'}],3).screen,2)
})

test('No screen modes respect ignored apps and each original baseline',()=>{
  const routes=[route('msedge','left',{screen:0,floor:15}),route('zen','primary',{screen:1,floor:25}),
    route('OUTLOOK','left'),route('chrome','left',{screen:IGNORE}),route('firefox','')]
  const levels=mode=>levelsFor('away',routes,mode,8)
  assert.deepEqual(levels('minimum'),{msedge:.08,zen:.08})
  assert.deepEqual(levels('floors'),{msedge:.15,zen:.25})
  assert.deepEqual(levels('normal'),{msedge:1,zen:1})
  assert.deepEqual(levels('mute'),{msedge:0,zen:0})
  assert.deepEqual(levels('centre'),{msedge:.15,zen:1})
  assert.deepEqual(levelsFor(null,routes,'mute'),{})
})

test('pause applies only to opted-in, assigned background apps',()=>{
  const routes=[{name:'msedge',pause:true,screen:0},{name:'zen',pause:true,screen:1},
    {name:'OUTLOOK',pause:true,screen:IGNORE},{name:'game',screen:1}]
  assert.deepEqual(pauseFor(0,routes),['zen'])
  assert.deepEqual(pauseFor(1,routes),['msedge'])
  assert.deepEqual(pauseFor('away',routes,'centre'),['msedge'])
  assert.deepEqual(pauseFor('away',routes,'minimum'),['msedge','zen'])
  assert.deepEqual(pauseFor('away',routes,'normal'),[])
  assert.deepEqual(pauseFor(null,routes),[])
})

test('Edge windows follow separate monitors and keep their own background and pause choices when moved',()=>{
  const policy=new Map([['msedge',{screen:0,last:0,floor:10}],['OUTLOOK',{screen:IGNORE}]])
  const apps=[{name:'msedge@10',display:'left'},{name:'msedge@20',display:'primary'}]
  const [left,centre]=apps.map(a=>ruleFor(a,policy))
  assert.deepEqual(left,{screen:AUTO,floor:10,pause:false})
  assert.notEqual(left,centre)
  left.pause=true
  centre.floor=45
  policy.set(apps[0].name,left)
  policy.set(apps[1].name,centre)
  const routes=()=>apps.map(a=>({...ruleFor(a,policy),...route(a.name,a.display,ruleFor(a,policy))}))
  assert.deepEqual(levelsFor(0,routes()),{'msedge@10':1,'msedge@20':.45})
  assert.deepEqual(levelsFor(1,routes()),{'msedge@10':.1,'msedge@20':1})
  assert.deepEqual(pauseFor(1,routes()),['msedge@10'])
  apps[0].display='primary'
  apps[1].display='left'
  assert.deepEqual(levelsFor(1,routes()),{'msedge@10':1,'msedge@20':.45})
  assert.deepEqual(pauseFor(0,routes()),['msedge@10'])
  const saved=new Map(savedRules(policy,apps))
  assert.equal(saved.has('msedge@10'),false)
  assert.deepEqual(ruleFor({name:'msedge@123',display:'primary'},saved),left)
  assert.deepEqual(ruleFor({name:'msedge@456',display:'left'},saved),centre)
  assert.deepEqual(activeRules(policy,apps).map(([key])=>key),['msedge@10','msedge@20'])
  assert.equal(activeRules(policy,[apps[1]]).length,1)
})

test('Ignore is inherited independently, and shared Edge windows do not borrow a screen',()=>{
  const app={name:'msedge@30',display:'primary'}
  const policy=new Map([['msedge',{screen:IGNORE,last:0,floor:40,pause:true}]])
  const ignored=ruleFor(app,policy)
  assert.equal(ignored.screen,IGNORE)
  assert.equal(ignored.last,undefined)
  const auto={screen:AUTO,floor:10,last:0}
  assert.equal(route(app.name,'',auto).screen,IGNORE)
  assert.equal(route(app.name,null,auto).screen,0)
  assert.equal(route(app.name,'primary',auto).screen,1)
  assert.equal(route(app.name,'',{...auto,screen:1}).screen,1)
  assert.equal(defaultRule(app.name).screen,AUTO)
  assert.equal(route('msedge',null,auto).screen,IGNORE)
  assert.deepEqual(levelsFor('away',[route(app.name,'',auto)]),{})
})

test('shared Edge windows have per-display pause choices and never lower a shared volume',()=>{
  const apps=[{name:'msedge@777-A7',display:'left',shared:true},{name:'msedge@777-1FF',display:'primary',shared:true}]
  const policy=new Map(apps.map(a=>[a.name,{screen:AUTO,pause:true,floor:33}]))
  const saved=new Map(savedRules(policy,apps))
  assert.equal(saved.size,2)
  assert.ok(!saved.has(apps[0].name))
  const routes=apps.map(a=>{
    const rule=ruleFor(a,saved)
    return {...rule,...a,...resolveRoute(a,rule,displays,2)}
  })
  assert.deepEqual(pauseFor(0,routes),[apps[1].name])
  assert.deepEqual(pauseFor(1,routes),[apps[0].name])
  assert.deepEqual(pauseFor('away',routes),apps.map(a=>a.name))
  assert.deepEqual(levelsFor(1,routes),{'msedge@777-A7':1,'msedge@777-1FF':1})
  assert.deepEqual(levelsFor('away',routes,'mute'),levelsFor(1,routes))
})

test('shared Edge fade requires explicit opt-in and respects pause, ignore and stop',()=>{
  const left={name:'msedge@42-A',screen:0,floor:20,shared:true,sharedFade:true}
  const centre={name:'msedge@42-B',screen:1,floor:10,shared:true,pause:true}
  const routes=[left,centre]
  assert.deepEqual(sharedFadeFor(1,routes),[left.name])
  assert.deepEqual(levelsFor(1,routes),{[left.name]:.2,[centre.name]:1})
  assert.deepEqual(pauseFor(0,routes),[centre.name])
  assert.deepEqual(sharedFadeFor(null,routes),[])
  assert.deepEqual(sharedFadeFor(1,[{...left,pause:true}]),[])
  assert.deepEqual(sharedFadeFor(1,[{...left,screen:IGNORE}]),[])
  assert.deepEqual(sharedFadeFor(1,[{...left,sharedFade:false}]),[])
})
