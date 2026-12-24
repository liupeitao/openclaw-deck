import { chromium } from 'playwright'
import { build } from 'esbuild'
import { readFileSync as read, writeFileSync as write } from 'node:fs'
// Bake the field roster once, without a second GL context in the running app.
const root = process.cwd()
const src =
  read('src/fleet.ts', 'utf8') +
  `
const renderer=new T.WebGLRenderer({antialias:true, alpha:true,preserveDrawingBuffer:true})
renderer.setSize(360,360)
const scene=new T.Scene()
import {studio,lights} from './model'
studio(scene)
const glow=lights()
const camera=new T.PerspectiveCamera(29,1,0.15,45)
camera.position.set(0,0.55,5.75)
camera.lookAt(0,0,0)
const atlas = document.createElement('canvas')
atlas.width=atlas.height=2160
const ctx=atlas.getContext('2d')
for(let i=0;i<36;i++){
 const name = i===34?'clawdex':i===35?'yanzhou':'preview'

 const bot = i ? automaton(scene,glow,i,name) : lobster(scene,glow)
 bot.animate(1,0,0,0,false)
 bot.actor.position.set(0,-0.05,0)
 bot.actor.rotation.set(0.06,0.27,-0.035)
 bot.actor.scale.setScalar(!i ? .86 : i>=34 ? .84 : [.87,.79,1.04,1.02,.94,1.04][i%6])
 renderer.render(scene,camera)
 scene.remove(bot.actor)
 ctx.drawImage(renderer.domElement,360*(i%6),360*Math.floor(i/6))
}
window.portraits=atlas.toDataURL('image/webp',.94)
`
const script = await build({
  stdin: { loader: 'ts', resolveDir: root + '/src', contents: src },
  bundle: true,
  format: 'iife',
  write: false,
})
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
try {
  const p = await browser.newPage()
  p.on('pageerror', (e) => console.error(e.message))
  await p.addScriptTag({ content: script.outputFiles[0].text })
  const data = await p.evaluate(() => window.portraits)
  if (!data?.startsWith('data:image/webp;base64,')) throw new Error('角色图集生成失败')
  write('public/portraits.webp', Buffer.from(data.split(',')[1], 'base64'))
} finally {
  await browser.close()
}
