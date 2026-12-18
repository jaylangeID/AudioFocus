// The extension supplies monitor geometry and a player count only. It never
// gets the app list, camera state, player titles, URLs or audio.
export const extensionOrigin='chrome-extension://phcdeonfcadfghnpmmfnflcpmdihcieo'
export class EdgeTabs {
  constructor(screens){
    this.screens=screens
    this.connected=new Map()
    this.setMix([],[],300,0)
  }
  setMix(allowed,keys,fade,until){
    this.levels=new Map(allowed.filter(([key])=>keys.includes(key)))
    this.fade=fade
    this.until=until
  }
  locate({left,width},apps){
    if(!Number.isInteger(left)||!Number.isInteger(width)||width<1) return
    // Match left-to-right geometry, never tab or window enumeration order.
    // A small offset permits a vertical taskbar. Refuse ambiguous layouts.
    let x=-this.screens.slice(0,this.screens.findIndex(s=>s.primary)).reduce((n,s)=>n+s.width,0)
    const displays=[]
    for(const s of this.screens){
      if(Math.abs(x-left)<128 && Math.abs(s.width-width)<128) displays.push(s.id)
      x+=s.width
    }
    if(displays.length!==1) return
    const rows=apps.filter(a=>a.name.startsWith('msedge@')&&a.display===displays[0])
    if(rows.length===1 && rows[0].shared) return rows[0].name
  }
  poll(message,apps,now=Date.now()){
    const key=this.locate(message,apps)
    if(key) this.connected.set(key,{at:now,players:message.players,display:apps.find(a=>a.name===key).display})
    for(const [id,v] of this.connected) if(now-v.at>3000) this.connected.delete(id)
    const gain=key && now<this.until?this.levels.get(key):null
    return {gain:gain??null,fade:this.fade,matched:!!key}
  }
  status(app,now=Date.now()){
    const v=this.connected.get(app.name)
    return v && now-v.at<2600 && v.display===app.display?v.players:null
  }
}
