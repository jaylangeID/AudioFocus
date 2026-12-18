import {AWAY} from './focus.js'
// Keep explicit screen pins and Ignore separate from automatic placement.
export const AUTO=-2, IGNORE=-1
const mediaApps=new Set(['msedge','zen','chrome','firefox','brave','opera','vivaldi','vlc','spotify','mpv'])
export const edgeWindow=name=>/^msedge@\d+(?:-[\da-f]+)?$/i.test(name)
export function defaultRule(name){
  return {screen:edgeWindow(name)||mediaApps.has(name.toLowerCase())?AUTO:IGNORE,floor:25}
}

// A browser PID is useful while a window moves, but Windows reuses PIDs.
// Persist Edge preferences by monitor, never by PID. Clone the old Edge
// settings for a new window without imposing its previous screen assignment.
const edgeSlot=display=>'msedge/display/'+display
export function ruleFor(app,policy){
  if(policy.has(app.name)) return policy.get(app.name)
  if(!edgeWindow(app.name)) return defaultRule(app.name)
  const slot=app.display && policy.get(edgeSlot(app.display))
  if(slot) return {...slot}
  const previous=policy.get('msedge')??defaultRule('msedge')
  return {screen:previous.screen===IGNORE?IGNORE:AUTO,floor:previous.floor,pause:!!previous.pause}
}
export function savedRules(policy,apps){
  const saved=new Map([...policy].filter(([name])=>!edgeWindow(name)))
  const edge=apps.filter(a=>edgeWindow(a.name) && a.display)
  for(const app of edge){
    if(edge.filter(a=>a.display===app.display).length!==1) continue
    const rule=policy.get(app.name)
    if(!rule) continue
    const key=edgeSlot(app.display)
    policy.set(key,{...rule})
    saved.set(key,{...rule})
  }
  return [...saved]
}
export function activeRules(policy,apps){
  return [...policy].filter(([name,r])=>{
    if(r.screen===IGNORE || name.startsWith('msedge/display/')) return false
    if(edgeWindow(name)) return apps.some(a=>a.name===name)
    return name!=='msedge' || !apps.some(a=>edgeWindow(a.name))
  })
}
export function resolveRoute(app,rule,displays,count){
  const valid=i=>Number.isInteger(i) && i>=0 && i<count
  const found=displays.length===count && app.display?displays.findIndex(d=>d.id===app.display):-1
  const automatic=rule.screen===AUTO
  const shared=edgeWindow(app.name) && app.display===''
  const unresolved=app.name==='msedge' && app.display==null
  const fallback=!shared && !unresolved && valid(rule.last)?rule.last:IGNORE
  const screen=automatic?(valid(found)?found:fallback):rule.screen
  return {
    screen:valid(screen)?screen:IGNORE,
    found,
    reason:shared?'Shared Edge audio':app.display===''?'Multiple screens':!app.display?'No visible window':'Layout changed',
    fallback:automatic && !valid(found) && valid(fallback)
  }
}
export function levelsFor(focus,routes,awayMode='minimum',minimum=10){
  if(focus==null) return {}
  function gain(route){
    if(route.shared && !route.sharedFade) return 1
    if(focus===AWAY){
      switch(awayMode){
        case 'normal': return 1
        case 'mute': return 0
        case 'floors': return route.floor/100
        case 'centre': return route.screen===1?1:route.floor/100
        default: return Math.min(100,Math.max(0,minimum))/100
      }
    }
    return route.screen===focus?1:route.floor/100
  }
  // Omit ignored/unresolved apps even when applying a global No screen rule.
  return Object.fromEntries(routes.filter(r=>r.screen>=0).map(r=>[r.name,gain(r)]))
}

// Only explicitly enabled Fade rows may send a level to the active tab.
// The shared Windows volume stays unchanged.
export function sharedFadeFor(focus,routes){
  if(focus==null) return []
  return routes.filter(r=>r.shared && r.sharedFade && !r.pause && r.screen>=0).map(r=>r.name)
}

// No screen keeps its configured policy. A normal mix releases all pauses,
// and Assume Centre releases the Centre player only.
export function pauseFor(focus,routes,awayMode='minimum'){
  if(focus==null || (focus===AWAY && awayMode==='normal')) return []
  const foreground=focus===AWAY && awayMode==='centre'?1:focus
  return routes.filter(r=>r.pause && r.screen>=0 && r.screen!==foreground).map(r=>r.name)
}
