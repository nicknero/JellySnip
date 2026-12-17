const net=require('node:net'), cp=require('node:child_process'),fs=require('node:fs'),path=require('node:path');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
module.exports=async function firefox(test) {
 const dir=fs.mkdtempSync(path.join(__dirname,'scratch','ff-'));
 fs.writeFileSync(dir+'/user.js',['user_pref("marionette.port", 29081);','user_pref("browser.shell.checkDefaultBrowser",false);','user_pref("media.autoplay.default",0);','user_pref("browser.download.folderList",2);','user_pref("browser.download.dir",'+JSON.stringify(dir)+');','user_pref("browser.download.useDownloadDir",true);','user_pref("browser.helperApps.neverAsk.saveToDisk","video/mp4");'].join('\n'));
 const proc=cp.spawn('C:/Program Files/Mozilla Firefox/firefox.exe',['-wait-for-browser','-no-remote','-headless','-profile',dir,'-marionette','about:blank'],{windowsHide:true,stdio:['ignore','inherit','pipe']});
 proc.stderr.resume();
 let s,seq=0,buf=Buffer.alloc(0),packets=[];
 async function receive(){
  for(let i=0;i<160;i++){
   if(packets.length) return packets.shift();
   await wait(40)
  }
  throw Error('Firefox timeout')
 }
 const send=async(cmd,args={})=>{
  const payload=JSON.stringify([0,++seq,cmd,args]);
  s.write(Buffer.byteLength(payload)+':'+payload);
  const [,id,error,result]=await receive();
  if(error)throw Error(error.message);
  return result?.value??result;
 };
 const run=script=>send('WebDriver:ExecuteScript',{script,args:[],newSandbox:false,sandbox:null});
 try{
  await wait(2000);for(let i=0;i<50;i++){
   s=net.createConnection({host:'127.0.0.1',port:29081});
   s.on('data',d=>{if(!seq) console.log('hello',d.toString().slice(0,100));buf=Buffer.concat([buf,d]);while(buf.includes(58)){const pos=buf.indexOf(58),len=Number(buf.subarray(0,pos));if(buf.length<pos+1+len)break;packets.push(JSON.parse(buf.subarray(pos+1,pos+1+len)));buf=buf.subarray(pos+1+len)}});
   if(await new Promise(r=>{s.once('connect',()=>r(true));s.once('error',()=>r(false))}))break;
   if(i===49)throw Error('Port unavailable '+proc.exitCode);
   await wait(200)
  }
  await receive();
  const session=await send('WebDriver:NewSession',{capabilities:{alwaysMatch:{}}});
  console.log('Firefox',session.capabilities.browserVersion);
  const shot=async name=>fs.writeFileSync(name+'.png',Buffer.from(await send('WebDriver:TakeScreenshot',{full:false}),'base64'));
  await test({send,run,wait,shot,dir});
 }finally{
  if(s?.readyState==='open')await send('Marionette:Quit',{flags:['eForceQuit']}).catch(()=>{});
  s?.destroy(); if(proc.exitCode==null)proc.kill()
 }
};
if(require.main===module)module.exports(async({run})=>console.log(await run('return navigator.userAgent')));



