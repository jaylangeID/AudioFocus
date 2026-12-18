import http from 'node:http'
import {EdgeTabs,extensionOrigin} from './edge-tabs.js'
import {execFileSync, spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {readFile} from 'node:fs/promises'
import {extname} from 'node:path'
import {fileURLToPath} from 'node:url'

const base = 'http://127.0.0.1:48327'
const files = new Map(['index.html','style.css','app.js','focus.js','routing.js','calibration.js','gaze.js'].map(f=>['/'+f,'public/'+f]))
files.set('/','public/index.html')
files.set('/face.task','models/face.task')
files.set('/AudioFocus.ico','desktop/AudioFocus.ico')
const vision = 'node_modules/@mediapipe/tasks-vision/'
files.set('/vision.mjs', vision+'vision_bundle.mjs')
for(const type of ['','module_','nosimd_']) for(const ext of ['js','wasm']){
  const file = 'wasm/vision_wasm_'+type+'internal.'+ext
  files.set('/'+file,vision+file)
}
const types={'.ico':'image/x-icon','.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm'}
function displays(){
  const script = 'Add-Type -AssemblyName System.Windows.Forms; [Windows.Forms.Screen]::AllScreens | Sort-Object {$_.Bounds.X} | ForEach-Object { [pscustomobject]@{width=$_.Bounds.Width;height=$_.Bounds.Height;primary=$_.Primary;id=$_.DeviceName} } | ConvertTo-Json -Compress'
  try {return [].concat(JSON.parse(execFileSync('powershell.exe',['-NoProfile','-Command',script],{windowsHide:true,timeout:5000})))}
  catch {return []}
}
const screens=displays()
const tabs=new EdgeTabs(screens)
import {createInterface} from 'node:readline'
const bundled=fileURLToPath(new URL('./Mixer.exe',import.meta.url))
const helper=existsSync(bundled)?bundled:fileURLToPath(new URL('./mixer/bin/Release/net10.0-windows10.0.19041.0/Mixer.exe',import.meta.url))
let child,apps=null,owner='',until=0
function connect(){
  if(child) return
  const worker=spawn(helper,[],{windowsHide:true,stdio:['pipe','pipe','inherit']})
  child=worker
  worker.stdin.on('error',()=>{})
  createInterface({input:worker.stdout}).on('line',line=>{
    if(child===worker) apps=JSON.parse(line)
  })
  worker.on('error',e=>console.error(e.message))
  worker.on('close',()=>{child=null;apps=null;owner='';tabs.setMix([],[],300,0)})
}
async function mix(req,res){
  res.setHeader('Content-Type','application/json')
  if(req.method==='GET'){
    connect()
    return res.end(JSON.stringify(apps?.map(a=>a.shared?{...a,tabPlayers:tabs.status(a)}:a)??null))
  }
  if(req.method!=='POST' || req.headers.origin!==base || req.headers['content-type']!=='application/json')
    return res.writeHead(403).end()
  try{
    let body=''
    for await(const chunk of req){
      body+=chunk
      if(body.length>32000) throw Error()
    }
    const {id,fade,gains,pause=[],sharedFade=[]}=JSON.parse(body)
    if(!Array.isArray(pause) || !Array.isArray(sharedFade)) throw Error()
    if(typeof id!=='string'||!id || !Number.isInteger(fade)||!gains||typeof gains!=='object'||Array.isArray(gains)) throw Error()
    if(!child || !apps) return res.writeHead(503).end()
    if(owner && owner!==id && Date.now()<until) return res.writeHead(409).end()
    const allowed=Object.entries(gains).filter(([name,v])=>apps.some(a=>a.name===name)&&Number.isFinite(v)&&v>=0&&v<=1)
    const pauseNames=allowed.map(([name])=>name).filter(name=>pause.includes(name))
    const sharedNames=allowed.map(([name])=>name).filter(name=>sharedFade.includes(name) && !pauseNames.includes(name) && apps.some(a=>a.name===name && a.shared))
    owner=allowed.length?id:''
    until=Date.now()+3000
    tabs.setMix(allowed,sharedNames,fade,until)
    // Shared audio must never be attenuated at the Windows layer.
    const windowsGains=allowed.map(([key,v])=>[key,apps.some(a=>a.name===key && a.shared)?1:v])
    child.stdin.write(JSON.stringify({fade,gains:Object.fromEntries(windowsGains),pause:pauseNames})+'\n')
    res.end('{}')
  }catch{res.writeHead(400).end()}
}
async function tabMix(req,res){
  if(req.method!=='POST' || req.headers.origin!==extensionOrigin || req.headers['content-type']!=='application/json')
    return res.writeHead(403).end()
  try{
    let body=''
    for await(const chunk of req){
      body+=chunk
      if(body.length>512) throw Error()
    }
    const data=JSON.parse(body)
    if(!Number.isInteger(data.players) || data.players<0) throw Error()
    res.setHeader('Content-Type','application/json')
    res.end(JSON.stringify(tabs.poll(data,apps??[])))
  }catch{res.writeHead(400).end()}
}
function shutdown(){
  server.close()
  server.closeAllConnections()
  child?.stdin.end()
  process.exitCode=0
}
process.on('SIGINT',shutdown)
if(process.argv.includes('--managed')){
  process.stdin.on('end',shutdown)
  process.stdin.resume()
}
const server=http.createServer(async(req,res)=>{
  if(req.headers.host!==new URL(base).host){res.writeHead(403).end();return}
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'")
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  if(req.url!=='/edge-tab') res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  if(req.url==='/mixer') return mix(req,res)
  if(req.url==='/edge-tab') return tabMix(req,res)
  if(req.method!=='GET') return res.writeHead(405).end()
  if(req.url==='/edge-folder'){
    // Show the local install path only to our own setup panel, on request.
    if(req.headers['sec-fetch-site']!=='same-origin') return res.writeHead(403).end()
    res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Cross-Origin-Resource-Policy':'same-origin'})
    return res.end(fileURLToPath(new URL('./edge-extension',import.meta.url)))
  }
  if(req.url==='/screens'){res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(screens));return}
  const file=files.get(req.url)
  if(!file){res.writeHead(404).end();return}
  try{
    const data=await readFile(new URL(file,import.meta.url))
    res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream'}).end(data)
  }catch{res.writeHead(500).end()}
})
function openApp(){
  console.log('AudioFocus  '+base+'   |   Ctrl+C stops the server')
  if(!process.argv.includes('--no-open')) spawn('explorer.exe',[base],{windowsHide:true})
}
server.on('error',async e=>{
  if(e.code==='EADDRINUSE' && (await fetch(base+'/screens')).ok) openApp()
  else throw e
})
server.listen(48327,'127.0.0.1',openApp)
