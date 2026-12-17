const fs=require('node:fs'), path=require('node:path'), cp=require('node:child_process'), assert=require('node:assert/strict');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
process.chdir(path.join(__dirname,'scratch'));
const root=process.cwd(), v121=process.argv.includes('--121'), data=path.join(root,v121?'data121':'testdata'), jelly=path.join(root,v121?'v121/jellyfin':'jellyfin');
const plug=path.join(data,'plugins','JellySnip');
for(const p of [plug,data+'/config',root+'/media']) fs.mkdirSync(p,{recursive:true});
fs.writeFileSync(data+'/config/network.xml','<NetworkConfiguration><InternalHttpPort>18976</InternalHttpPort><PublicHttpPort>18976</PublicHttpPort><EnableIPv4>true</EnableIPv4><EnableIPv6>false</EnableIPv6><EnableRemoteAccess>false</EnableRemoteAccess><EnableAutoDiscovery>false</EnableAutoDiscovery><LocalNetworkAddresses><string>127.0.0.1</string></LocalNetworkAddresses></NetworkConfiguration>');
fs.writeFileSync('media/Test Pattern.en.srt','1\n00:00:11,000 --> 00:00:13,500\nHold on.\n\n2\n00:00:14,500 --> 00:00:16,800\nDid you just rewind me?\n\n');
fs.writeFileSync('embedded.srt','1\n00:00:11,000 --> 00:00:13,500\nWait for it...\n\n2\n00:00:14,500 --> 00:00:16,800\nThere it is!\n\n');
if(!fs.existsSync('media/Test Pattern.mp4'))cp.execFileSync(jelly+'/ffmpeg.exe',['-loglevel','error','-f','lavfi','-i','testsrc2=duration=24:size=640x360:rate=24','-f','lavfi','-i','sine=frequency=440:duration=24','-f','lavfi','-i','sine=frequency=880:duration=24','-i','embedded.srt','-map','0:v','-map','1:a','-map','2:a','-map','3:s','-c:s','mov_text','-metadata:s:s:0','language=eng','-c:v','libx264','-preset','ultrafast','-crf','28','-c:a','aac','-movflags','+faststart','media/Test Pattern.mp4']);
fs.copyFileSync('../../Install/JellySnip/Jellyfin.Plugin.JellySnip.dll',plug+'/Jellyfin.Plugin.JellySnip.dll');
fs.copyFileSync('../../Install/JellySnip/meta.json',plug+'/meta.json');
const url='http://127.0.0.1:18976';
const file=fs.openSync('run.log','w');
const proc=cp.spawn(jelly+'/jellyfin.exe',['--datadir',data,'--configdir',data+'/config','--cachedir',data+'/cache','--logdir',data+'/logs','--webdir',jelly+'/jellyfin-web','--ffmpeg',jelly+'/ffmpeg.exe','--nonetchange'],{windowsHide:true,stdio:['ignore',file,file]});
let token;
const header=()=> 'MediaBrowser Client="SnipTest", Device="Firefox", DeviceId="snip-test", Version="1"'+(token?', Token="'+token+'"':'');
async function api(route,body,code) {
 const r=await fetch(url+'/'+route,{method:body?'POST':'GET',headers:{Authorization:header(),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});
 if(code){assert.equal(r.status,code,route+' returned '+r.status);return}
 if(!r.ok)throw Error(route+' '+r.status+' '+(await r.text()).slice(0,300));
 if(/video\/mp4|image\/gif/.test(r.headers.get('content-type'))){console.log('Encoder',r.headers.get('x-jellysnip-encoder'));return Buffer.from(await r.arrayBuffer())}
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
   item=(await api('Items?Recursive=true&IncludeItemTypes=Video,Movie&Fields=MediaSources')).Items[0];
   if(!item?.MediaSources?.[0]?.MediaStreams?.length){item=null;await sleep(400)}
 }
 assert(item,'fixture missing');
 const id=item.Id;
 const streams=item.MediaSources[0].MediaStreams;
 const ext=streams.find(t=>t.IsExternal).Index;
 const emb=streams.find(t=>t.Type==='Subtitle'&&!t.IsExternal).Index;
 const aud=streams.filter(t=>t.Type==='Audio')[1].Index;
 console.log('fixture',item.Name,id,item.RunTimeTicks,item.MediaSources?.[0].MediaStreams.map(t=>[t.Type,t.Index,t.Codec,t.IsExternal]));
 await api('Sessions/Playing',{ItemId:id,MediaSourceId:id,PositionTicks:180000000,AudioStreamIndex:aud,SubtitleStreamIndex:emb,PlayMethod:'DirectPlay',IsPaused:true,CanSeek:true});
 const current=await api('JellySnip/Current');
 console.log(current);
 assert.equal(current.Subtitle,emb);
 assert.equal(current.Tracks.filter(t=>t.Supported).length,2);
 const gif={Id:id,Start:12,End:17,Format:'gif'};
 for(const partial of [{Start:6},{Subtitle:1},{Subtitle:99},{Caption:'  '},{Format:'bad'},{Subtitle:emb,Caption:'test'}])
    await api('JellySnip/Clip',{...gif,...partial},400);
 await api('JellySnip/Clip',{...gif,Start:3,End:5,Subtitle:emb},422);
 for(const [name,options] of [['external',{Subtitle:ext}],['embedded',{Subtitle:emb}],['custom',{Caption:'That was close!'}],['silent',{}]]){
    const buf=await api('JellySnip/Clip',{...gif,...options});
    assert.equal(buf.subarray(0,6).toString(),'GIF89a');
    assert(buf.includes(Buffer.from('NETSCAPE2.0')) && buf.length<8e6);
    fs.writeFileSync(name+'.gif',buf);
    const info=JSON.parse(cp.execFileSync(jelly+'/ffprobe.exe',['-v','error','-show_entries','stream=codec_name,width,nb_frames,duration','-of','json',name+'.gif']));
    console.log(name,buf.length,info.streams);
    assert.equal(info.streams.length,1); assert.equal(+info.streams[0].nb_frames,60);
    assert(Math.abs(+info.streams[0].duration-5)<.05);
    cp.execFileSync(jelly+'/ffmpeg.exe',['-loglevel','error','-y','-i',name+'.gif','-vf','select=eq(n\\,1)+eq(n\\,24)+eq(n\\,40),crop=480:80:0:190,tile=1x3','-frames:v','1',name+'.png']);
 }
 fs.writeFileSync('subbed.mp4',await api('JellySnip/Clip',{...gif,Format:'mp4',Subtitle:ext}));
 for(const [Start,End] of [[-1,3],[1,1],[0,61],[12,27]])await api('JellySnip/Clip',{Id:id,Start,End},400);
 await api('JellySnip/Clip',{Id:'00000000-0000-0000-0000-000000000000',Start:0,End:8},409);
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







