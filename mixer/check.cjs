const {spawn}=require('node:child_process')
const {createInterface}=require('node:readline')
const exe='mixer/bin/Release/net10.0-windows10.0.19041.0/Mixer.exe'
const existing=JSON.parse(require('node:child_process').execFileSync(exe,['--list'],{encoding:'utf8'}))
if(existing.some(a=>a.name==='Mixer')) throw Error('Close other Mixer audio sessions before this test.')
const sound=spawn(exe,['--silent-test'],{windowsHide:true,stdio:'inherit'})
const mixer=spawn(exe,[],{windowsHide:true,stdio:['pipe','pipe','inherit']})
let started,baseline,low=false
const timeout=setTimeout(()=>{console.error("Timeout");process.exitCode=1;finish()},15000)
function finish(){clearTimeout(timeout);mixer.stdin.end();sound.kill()}
createInterface({input:mixer.stdout}).on('line',line=>{
 const a=JSON.parse(line).find(a=>a.name==='Mixer')
 if(!a||!a.active)return
 console.log(a.level,a.active,a.manual)
 if(!started){
  baseline=a.level;started=Date.now()
  mixer.stdin.write(JSON.stringify({fade:800,gains:{Mixer:.25}})+'\n')
 }else if(a.level<=baseline*.25+1 && a.level<baseline)low=true
 else if(low && a.level===baseline){console.log('Watchdog restored baseline');finish()}
})
