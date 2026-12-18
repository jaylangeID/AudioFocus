import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {EdgeTabs,extensionOrigin} from './edge-tabs.js'
const screens=[{id:'L',width:1920},{id:'C',width:3440,primary:true}]
const left={name:'msedge@30-A',display:'L',shared:true}
const centre={name:'msedge@30-B',display:'C',shared:true}
const pollL={left:-1920,width:1920,players:1}
const pollC={left:0,width:3440,players:1}
test('only the extension with the expected local key can poll for player gain',()=>{
  const manifest=JSON.parse(readFileSync(new URL('edge-extension/manifest.json',import.meta.url),'utf8'))
  const id=createHash('sha256').update(Buffer.from(manifest.key,'base64')).digest('hex').slice(0,32)
    .replace(/./g,c=>String.fromCharCode(97+parseInt(c,16)))
  assert.equal(extensionOrigin,'chrome-extension://'+id)
  assert.deepEqual(manifest.permissions,['activeTab','scripting'])
  assert.deepEqual(manifest.host_permissions,['http://127.0.0.1/*'])
})
test('tab gain is independent and releases when commands stop, display changes or becomes ambiguous',()=>{
  const tabs=new EdgeTabs(screens)
  tabs.setMix([[left.name,.33],[centre.name,.01]],[left.name],300,4000)
  assert.deepEqual(tabs.poll(pollL,[left,centre],1000),{gain:.33,fade:300,matched:true})
  assert.equal(tabs.status(left,2000),1)
  assert.equal(tabs.status(left,5000),null)
  assert.equal(tabs.poll(pollC,[left,centre],1000).gain,null)
  assert.equal(tabs.poll(pollL,[left,{...centre,display:'L'}],1000).gain,null)
  assert.equal(tabs.poll(pollL,[{...left,shared:false}],1000).gain,null)
  assert.equal(tabs.poll(pollL,[left,centre],4000).gain,null)
  tabs.setMix([],[],100,6000)
  assert.equal(tabs.poll(pollL,[left,centre],4100).gain,null)
})
