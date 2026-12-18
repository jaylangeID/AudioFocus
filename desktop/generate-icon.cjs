// Regenerate the desktop icon using "node desktop/generate-icon.cjs".
const fs = require('node:fs')
const path = require('node:path')
const {deflateSync, crc32} = require('node:zlib')

function number(v) {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32BE(v)
  return buffer
}

function chunk(id, data) {
  const bytes = Buffer.concat([Buffer.from(id), data])
  return Buffer.concat([number(data.length), bytes, number(crc32(bytes))])
}

function color(x, y, size) {
  const d = Math.hypot(Math.max(0, Math.abs(x)-7.5), Math.max(0, Math.abs(y)-7.5))
  if (d > 8) return null
  const light = .5-y/32
  const tile = d > 7 ? [57,114,110] : [15+light*13,22+light*21,32+light*22]
  const ink = [109-x*2,237+y*.8,196+x*2]
  const r = Math.hypot(x,y)
  const tiny = size===16
  const heights = [2,5.2,8.5,5.2,2]
  // Circular iris and pupil interrupt only the central waveform bar.
  const eye = 6.1
  if(r<eye) {
    if(r<3.65) return Math.hypot(x+1.35,y+1.5)<1.1 ? [225,255,251] : [6,21,32]
    return ink
  }
  // Keep the four side bars near pixel centres at the smallest tray size.
  const positions = tiny ? [-12.8,-8.6,0,8.6,12.8] : [-12.4,-8.3,0,8.3,12.4]
  for(let i=0;i<5;i++){
    if(Math.hypot(x-positions[i], Math.max(0, Math.abs(y)-heights[i]))<1.38) return ink
  }
  return tile
}

// All dimensions use 32-unit coordinates. Render directly at each physical
// pixel density so the tray glyph doesn't depend on Windows resampling.
function raster(size) {
  const pixels=Buffer.alloc((size*4+1)*size)
  const samples=size<=48 ? 12 : 4
  for(let row=0;row<size;row++) for(let col=0;col<size;col++) {
    let red=0, green=0, blue=0, hits=0
    for(let sy=0;sy<samples;sy++) for(let sx=0;sx<samples;sx++) {
      const x=(col+(sx+.5)/samples)*32/size-16
      const y=(row+(sy+.5)/samples)*32/size-16
      const value=color(x,y,size)
      if(value) {
        red+=value[0]; green+=value[1]; blue+=value[2]; hits++
      }
    }
    if (!hits) continue
    const offset=row*(size*4+1)+col*4+1
    pixels[offset]=Math.round(red/hits)
    pixels[offset+1]=Math.round(green/hits)
    pixels[offset+2]=Math.round(blue/hits)
    pixels[offset+3]=Math.round(hits*255/(samples*samples))
  }
  const meta=Buffer.concat([number(size),number(size),Buffer.from([8,6,0,0,0])])
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',meta),
    chunk('IDAT',deflateSync(pixels)),
    chunk('IEND',Buffer.alloc(0))
  ])
}

const sizes=[16,20,24,32,40,48,64,128,256]
const images=sizes.map(raster)
const header=Buffer.alloc(6+16*sizes.length)
header.writeUInt16LE(1,2)
header.writeUInt16LE(sizes.length,4)
let offset=header.length
images.forEach((png,i)=>{
  const start=6+i*16
  header[start]=header[start+1]=sizes[i]%256
  header.writeUInt16LE(1,start+4)
  header.writeUInt16LE(32,start+6)
  header.writeUInt32LE(png.length,start+8)
  header.writeUInt32LE(offset,start+12)
  offset+=png.length
})
fs.writeFileSync(path.join(__dirname,'AudioFocus.ico'), Buffer.concat([header,...images]))
