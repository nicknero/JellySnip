const fs=require('node:fs'), path=require('node:path'), cp=require('node:child_process'), assert=require('node:assert/strict');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
process.chdir(path.join(__dirname,'scratch'));
const root=process.cwd(), v121=process.argv.includes('--121'), data=path.join(root,v121?'data121':'longtest'), jelly=path.join(root,v121?'v121/jellyfin':'jellyfin');
const plug=path.join(data,'plugins','JellySnip');
for(const p of [plug,data+'/config',root+'/media']) fs.mkdirSync(p,{recursive:true});
fs.writeFileSync(data+'/config/network.xml','<NetworkConfiguration><InternalHttpPort>18976</InternalHttpPort><PublicHttpPort>18976</PublicHttpPort><EnableIPv4>true</EnableIPv4><EnableIPv6>false</EnableIPv6><EnableRemoteAccess>false</EnableRemoteAccess><EnableAutoDiscovery>false</EnableAutoDiscovery><LocalNetworkAddresses><string>127.0.0.1</string></LocalNetworkAddresses></NetworkConfiguration>');
if(!fs.existsSync('media/Long Pattern.mp4'))cp.execFileSync(jelly+'/ffmpeg.exe',['-loglevel','error','-f','lavfi','-i','testsrc2=duration=66:size=1920x1080:rate=24','-f','lavfi','-i','sine=frequency=440:duration=66','-f','lavfi','-i','sine=frequency=880:duration=66','-map','0:v','-map','1:a','-map','2:a','-c:v','libx264','-preset','ultrafast','-crf','28','-c:a','aac','-movflags','+faststart','media/Long Pattern.mp4']);
fs.copyFileSync('../../Install/JellySnip/Jellyfin.Plugin.JellySnip.dll',plug+'/Jellyfin.Plugin.JellySnip.dll');
fs.copyFileSync('../../Install/JellySnip/meta.json',plug+'/meta.json');
const url='http://127.0.0.1:18976';
const file=fs.openSync('run.log','w');
const proc=cp.spawn(jelly+'/jellyfin.exe',['--datadir',data,'--configdir',data+'/config','--cachedir',data+'/cache','--logdir',data+'/logs','--webdir',jelly+'/jellyfin-web','--ffmpeg',jelly+'/ffmpeg.exe','--nonetchange'],{windowsHide:true,stdio:['ignore',file,file]});
let token;
const header=()=> 'MediaBrowser Client="SnipTest", Device="Firefox", DeviceId="snip-test", Version="1"'+(token?', Token="'+token+'"':'');
async function api(route,body,code) {
 const r=await fetch(url+'/'+route,{method:body?'POST':'GET',headers:{Authorization:header(),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(105000)});
 if(code){assert.equal(r.status,code,route+' returned '+r.status);return}
 if(!r.ok)throw Error(route+' '+r.status+' '+(await r.text()).slice(0,300));
 if(r.headers.get('content-type')?.includes('video/mp4')){console.log('Encoder',r.headers.get('x-jellysnip-encoder'));return Buffer.from(await r.arrayBuffer())}
 const s=await r.text();return s?JSON.parse(s):null
}
async function run(){
 for(let i=0;i<80;i++){
   if(proc.exitCode!==null) throw Error('Server exited');
   if(fs.readFileSync('run.log','utf8').includes('Startup complete')) break;
   await sleep(350)
 }
 const log=fs.readFileSync('run.log','utf8');
 console.log(log.split('\n').filter(l=>l.includes('JellySnip')&&l.includes('plugin:')).slice(-2));
 assert(log.includes('Loaded plugin: JellySnip'));
 const info=await api('System/Info/Public');
 console.log(info.Version,info.StartupWizardCompleted);
 if(!info.StartupWizardCompleted){
  await api('Startup/Configuration',{UICulture:'en-US',MetadataCountryCode:'US',PreferredMetadataLanguage:'en'});
  await api('Startup/User');
  await api('Startup/User',{Name:'sniptest',Password:'qa-local-pw'});
  await api('Startup/Complete',{});
 }
 const login=await api('Users/AuthenticateByName',{Username:'sniptest',Pw:'qa-local-pw'});
 token=login.AccessToken;
 const folders=await api('Library/VirtualFolders');
 if(!folders.length)await api('Library/VirtualFolders?name=QA&collectionType=homevideos&refreshLibrary=true',{LibraryOptions:{PathInfos:[{Path:path.join(root,'media')}],EnableRealtimeMonitor:false,EnableInternetProviders:false}});
 let item;
 for(let i=0;i<40&&!item;i++){
   item=(await api('Items?Recursive=true&IncludeItemTypes=Video,Movie&Fields=MediaSources')).Items.find(x=>x.Name==='Long Pattern');
   if(!item)await sleep(400)
 }
 assert(item,'fixture missing');
 const id=item.Id;
 console.log('fixture',item.Name,id,item.RunTimeTicks);
 await api('Sessions/Playing',{ItemId:id,MediaSourceId:id,PositionTicks:180000000,AudioStreamIndex:2,PlayMethod:'DirectPlay',IsPaused:true,CanSeek:true});
 console.log(await api('JellySnip/Current'));
 for(const [Start,End] of [[-1,3],[1,1],[0,61],[60,77]])await api('JellySnip/Clip',{Id:id,Start,End},400);
 await api('JellySnip/Clip',{Id:'00000000-0000-0000-0000-000000000000',Start:0,End:8},409);
 const maxClip=await api('JellySnip/Clip',{Id:id,Start:1,End:61});
 assert(maxClip.length>0&&maxClip.length<8000000);
 fs.writeFileSync('long.mp4',maxClip);
 const check=JSON.parse(cp.execFileSync(jelly+'/ffprobe.exe',['-v','error','-show_entries','stream=codec_name,duration,width,height:format=size,duration','-of','json','long.mp4']));
 console.log('Long clip',check);
 assert(Math.abs(+check.format.duration-60)<0.1);
 assert.equal(check.streams[0].width,1280);
 const clip=await api('JellySnip/Clip',{Id:id,Start:3.2,End:18.2});
 assert(clip.length>1000&&clip.length<8e6);
 fs.writeFileSync('out.mp4',clip);
 const meta=JSON.parse(cp.execFileSync(jelly+'/ffprobe.exe',['-v','error','-show_entries','stream=codec_name,duration,width,height:format=size,duration','-of','json','out.mp4']));
 console.log(meta);
 assert.deepEqual(meta.streams.map(s=>s.codec_name),['h264','aac']);
 assert(Math.abs(+meta.format.duration-15)<0.1);
 const pcm=cp.execFileSync(jelly+'/ffmpeg.exe',['-loglevel','error','-i','out.mp4','-t','1','-ac','1','-ar','8000','-f','s16le','pipe:1']);
 let hz=0; for(let i=2;i<pcm.length;i+=2) if(pcm.readInt16LE(i)>0 && pcm.readInt16LE(i-2)<=0)hz++;
 console.log('Audio frequency',hz); assert(Math.abs(hz-880)<5);
 await api('Sessions/Playing/Stopped',{ItemId:id,MediaSourceId:id,PositionTicks:180000000});
 await api('JellySnip/Current',undefined,409);
 if(process.argv.includes('--firefox')) await require('./web.cjs')(url,id); token=undefined;
 await api('JellySnip/Current',undefined,401);
 console.log('PASS');
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{if(token) await api('System/Shutdown',{}).catch(()=>{});await sleep(500);if(proc.exitCode==null)proc.kill()});




