import {existsSync} from 'node:fs'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import buildingImages from './building-images.json'
import researchImages from './research-images.json'
const compiled=await Bun.build({entrypoints:['./main.tsx'],minify:true,format:'iife',target:'browser',define:{'process.env.NODE_ENV':'"production"'}})
if(!compiled.success){console.error(compiled.logs);process.exit(1)}
const js=(await compiled.outputs[0]!.text()).replace(/<\/script/gi,'<\\/script')
let css=await readFile('./style.css','utf8')+await readFile('./layout.css','utf8')
css+=await readFile('./boostRecord.css','utf8')+await readFile('./boost.css','utf8')
css+=await readFile('./queueBoost.css','utf8')
css+=await readFile('./resources.css','utf8')
css+=await readFile('./updates.css','utf8')
css+=await readFile('./reminders.css','utf8')
css=css.replaceAll('__island__','data:image/webp;base64,'+(await readFile('island.webp')).toString('base64'))
// One embedded copy per illustration for the browser and the offline WebView.
async function embedImages(folder:string,selector:string,files:string[]){
 for(const file of new Set(files)){
  if(!/^[\w-]+\.(webp|png)$/.test(file))throw new Error('Invalid illustration name: '+file)
  const bytes=await readFile(folder+'/'+file)
  const mime=file.endsWith('.webp')?'image/webp':'image/png'
  css+='\n.'+selector+'[data-image="'+file+'"]{background-image:url("data:'+mime+';base64,'+bytes.toString('base64')+'")}'
 }
}
await embedImages('buildings','buildingArt',Object.values(buildingImages).flatMap(group=>Object.values(group)))
await embedImages('research','researchArt',Object.values(researchImages))
const legal=await Promise.all(['react','react-dom','scheduler','@phosphor-icons/react'].map(async name=>name+'\n'+await readFile('node_modules/'+name+'/LICENSE','utf8')))
const dir='dist'
if(!existsSync(dir)) await mkdir(dir)
const page='<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#ffffff"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>海岛升级助手 · 海岛奇兵</title><style>'+css+'</style></head><body><div id="root"></div><noscript>请允许此网页运行 JavaScript，以使用本地升级规划。</noscript><script>'+js+'</script><!--\n'+legal.join('\n')+'\n--></body></html>'
await writeFile(dir+'/海岛升级助手.html',page)
console.log('Built',Math.round(Buffer.byteLength(page)/1024),'KB')



