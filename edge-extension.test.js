import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {EdgeTabs} from './edge-tabs.js'

// Run the shipped worker with a tab and the real local gain router. No browser,
// audio sessions or permissions are needed to test a connection handshake.
const source=readFileSync(new URL('./edge-extension/worker.js',import.meta.url),'utf8')
const screens=[{id:'left',width:1920},{id:'centre',width:3440,primary:true}]
const apps=screens.map(({id},i)=>({name:'msedge@30-'+i,display:id,shared:true}))
function connect(){
  const tabs=new EdgeTabs(screens)
  tabs.setMix([[apps[0].name,.33],[apps[1].name,1]],[apps[0].name],300,4000)
  const event=()=>({addListener(fn){this.fire=fn}})
  const badge={}
  const chrome={
    action:{onClicked:event(),setTitle(){},setBadgeBackgroundColor(){},
      setBadgeText({tabId,text}){badge[tabId]=text}},
    scripting:{executeScript:async()=>[{result:false}]},
    tabs:{onRemoved:event(),onUpdated:event()},
    runtime:{id:'fixture',onMessage:event()}
  }
  const fetch=async (url,{body})=>{
    assert.equal(url,'http://127.0.0.1:48327/edge-tab')
    await new Promise(resolve=>setImmediate(resolve))
    return {ok:true,json:()=>tabs.poll(JSON.parse(body),apps,1000)}
  }
  runInNewContext(source,{chrome,fetch,AbortSignal})
  function poll(id,left,width,players=1){
    return new Promise(resolve=>{
      const sender={id:'fixture',tab:{id},frameId:0}
      chrome.runtime.onMessage.fire({type:'poll',left,width,players},sender,resolve)
    })
  }
  return {tabs,badge,poll,chrome}
}
test('ON requires a matching Edge window and a player, even after HTTP succeeds',async()=>{
  const {poll,badge,tabs}=connect()
  assert.equal((await poll(10,0,1920)).gain,null)
  assert.equal(tabs.status(apps[0],1000),null)
  assert.equal(badge[10],'?')
  await poll(10,-1920,1920,0)
  assert.equal(tabs.status(apps[0],1000),0)
  assert.equal(badge[10],'0')
  assert.equal((await poll(10,-1920,1920)).gain,.33)
  assert.equal(tabs.status(apps[0],1000),1)
  assert.equal(badge[10],'ON')
  assert.equal((await poll(20,0,3440)).gain,null)
  assert.equal(badge[20],'ON')
})
test('a late response after disconnect does not turn the badge back on',async()=>{
  const {poll,badge,chrome}=connect()
  await poll(10,-1920,1920)
  const pending=poll(10,-1920,1920)
  await chrome.action.onClicked.fire({id:10})
  await pending
  assert.equal(badge[10],'')
})
