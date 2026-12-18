// Grant access per click. No site-wide content script and no browsing history.
const endpoint='http://127.0.0.1:48327/edge-tab'
const badges=new Map()
const latestPoll=new Map()
function badge(tabId,text,title,color='#17785e'){
  if(badges.get(tabId)===text) return
  badges.set(tabId,text)
  Promise.all([chrome.action.setBadgeText({tabId,text}),
    chrome.action.setBadgeBackgroundColor({tabId,color}),
    chrome.action.setTitle({tabId,title:'AudioFocus · '+title})]).catch(()=>badges.delete(tabId))
}
chrome.tabs.onRemoved.addListener(tabId=>{
  badges.delete(tabId)
  latestPoll.delete(tabId)
})
chrome.tabs.onUpdated.addListener((tabId,change)=>{
  if(change.status==='loading'){
    latestPoll.delete(tabId)
    if(badges.has(tabId)) badge(tabId,'','Connect this tab')
  }
})
chrome.action.onClicked.addListener(async tab=>{
  const tabId=tab.id
  latestPoll.delete(tabId)
  badge(tabId,'…','Checking this tab')
  try{
    const [main]=await chrome.scripting.executeScript({target:{tabId},files:['player.js']})
    if(!main.result){
      latestPoll.delete(tabId)
      badge(tabId,'','Connect this tab')
    }
  }catch{badge(tabId,'!','Cannot connect this page','#ac5800')}
})
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  if(sender.id!==chrome.runtime.id || sender.frameId!==0 || !sender.tab || message.type!=='poll') return
  const tabId=sender.tab.id
  const {left,width,players}=message
  // A late reply must not revive a disconnected or navigated tab.
  const request=Symbol()
  latestPoll.set(tabId,request)
  fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({left,width,players}),credentials:'omit',redirect:'error',
    cache:'no-store',signal:AbortSignal.timeout(1200)})
    .then(r=>{if(!r.ok) throw Error();return r.json()})
    .then(({gain,fade,matched})=>{
      if(latestPoll.get(tabId)!==request) return respond({gain:null})
      if(matched===false) badge(tabId,'?','No matching window. Keep one Edge window on this display.','#ac5800')
      else if(!players) badge(tabId,'0','No accessible player. Start the video on this tab.','#ac5800')
      else if(matched || Number.isFinite(gain)) badge(tabId,'ON','Connected. Click to release this tab.')
      else badge(tabId,'…','Waiting for a match in AudioFocus','#9e6700')
      respond({gain:Number.isFinite(gain) && gain>=0 && gain<=1?gain:null,
        fade:Number.isFinite(fade)?Math.max(100,Math.min(5000,fade)):300})
    }).catch(()=>{
      if(latestPoll.get(tabId)===request) badge(tabId,'…','Waiting for AudioFocus','#9e6700')
      respond({gain:null,fade:100})
    })
  return true
})
