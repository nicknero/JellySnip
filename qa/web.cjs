const fs=require('node:fs'),assert=require('node:assert/strict');
module.exports=async (url,id)=>require('./firefox.cjs')(async({run,send,wait,shot,dir})=>{
 const js=fs.readFileSync('../../bookmark.js','utf8');
 const bookmark=fs.readFileSync('../../Install/Start here.html','utf8').match(/href="(javascript:[^"]+)"/)[1];
 assert.equal(decodeURIComponent(bookmark.slice(11)),js);
 const until=async (expression,n=34)=>{
    for(let i=0;i<n;i++){if(await run('return !!('+expression+')'))return;await wait(160)}
    throw Error('Timeout '+expression)
 };
 const click=async selector=>{
   const sel='document.querySelector('+JSON.stringify(selector)+')';
   await until(sel);
   await run(sel+'.click()')
 };
 try{
   await send('WebDriver:Navigate',{url:url+'/web/index.html'});
   await wait(1800);
   console.log(await run('return [location.hash,document.body.innerText.slice(0,400)]'));
   await run("document.querySelector('input[type=password]').value='qa-local-pw';document.querySelector('input[type=text]').value='sniptest';document.querySelector('input[type=password]').form.requestSubmit()");
   await wait(2300);
   console.log(await run('return [location.hash,document.body.innerText.slice(0,400),[...document.querySelectorAll(".card")].map(e=>e.outerHTML.slice(0,200))]'));
   await run('location.hash=' + JSON.stringify('#/details?id='+id));
   await wait(1200);
   await click('.btnPlay');
   await until('document.querySelector("video")?.readyState>=2');
   await run('const v=document.querySelector("video");v.currentTime=17;v.pause();');
   await wait(1300);
   console.log(await run("return [typeof window.ApiClient,typeof window.wrappedJSObject?.ApiClient,document.querySelector('video').currentTime,document.querySelector('video').duration]"));
   await run("window.addEventListener('error',e=>document.body.setAttribute('data-fail',e.message));document.addEventListener('securitypolicyviolation',e=>document.body.setAttribute('data-policy',e.blockedURI));");
   await run('const b=document.createElement("a");b.href='+JSON.stringify(bookmark)+';document.body.append(b);location.href=b.href');
   const panel='document.getElementById("jellysnip-panel")?.shadowRoot';
   await until(panel+'?.getElementById("edit")?.hidden===false',35);
   await shot('panel');
   const get=id=>panel+'.getElementById("'+id+'")';
   console.log(await run('return ['+get('Start')+'.value,'+get('End')+'.value]'));
   const realClick=async id=>{
     const elem=await run('return '+get(id));
     await send('WebDriver:ElementClick',{id:Object.values(elem)[0]});
   }
   await realClick('gif');
   await shot('gif-panel');
   assert.equal(await run('return '+get('Start')+'.value'),'00:12.0');
   assert.match(await run('return '+get('sub')+'.value'),/^\d+$/);
   await realClick('go');
   console.log(await run('return ['+get('go')+'.disabled,'+get('status')+'.textContent]'));
   await until(panel+'?.getElementById("result")?.hidden===false',45);
   await until(panel+'.querySelector("img").naturalWidth===480');
   await shot('gif-result');
   await realClick('save');
   await wait(900);
   const gif=fs.readdirSync(dir).find(f=>f.endsWith('.gif'));
   assert(gif,'GIF download missing');
   assert.equal(fs.readFileSync(dir+'/'+gif).subarray(0,6).toString(),'GIF89a');
   console.log('Firefox saved',gif,fs.statSync(dir+'/'+gif).size);
   await realClick('adjust');
   await realClick('mp4');

   const preset=await run('return '+panel+'.querySelectorAll("#presets button")[4]');
   await send('WebDriver:ElementClick',{id:Object.values(preset)[0]});
   assert.equal(await run('return '+get('Start')+'.value'),'00:07.0');
   await realClick('go');
   await until(panel+'?.getElementById("result")?.hidden===false',45);
   await realClick('save');
   await wait(1600);
   const saved=fs.readdirSync(dir).find(f=>f.endsWith('.mp4'));
   assert(saved,'Download missing');
   console.log('Firefox saved',saved,fs.statSync(dir+'/'+saved).size);
 }catch(e){
   await shot('error');
   console.log(await run('return [document.body.dataset.fail,document.body.dataset.policy,location.hash,document.body.innerText.slice(0,500),document.getElementById("jellysnip-panel")?.shadowRoot.querySelector("section")?.innerText, [...document.querySelectorAll("input")].map(i=>[i.type,i.id]).slice(0,10)]'));
   throw e;
 }
});





