(() => {
  const old = document.getElementById('jellysnip-panel');
  if (old) { old.shadowRoot.querySelector('#close').click(); return; }
  const api = window.ApiClient;
  const video = [...document.querySelectorAll('video')].filter(v => v.readyState && !v.ended)
    .sort((a,b) => b.clientWidth - a.clientWidth)[0];
  if (!api?.accessToken?.() || !video) return alert('Play a video in Jellyfin Web, then click JellySnip.');
  const base = new URL(api.getUrl('JellySnip/Current'), location.href);
  if (base.origin !== location.origin) return alert('Open Jellyfin Web on your server’s own address first.');
  const source = video.currentSrc;
  const initial = video.currentTime;
  video.pause();
  const host = document.createElement('div');
  host.id = 'jellysnip-panel';
  host.style.cssText='all:initial!important;position:fixed!important;z-index:2147483647!important;top:16px!important;right:16px!important;display:block!important';
  const root = host.attachShadow({mode:'open'});
  (document.fullscreenElement || document.body).append(host);
  root.innerHTML = `
    <style>
    *{box-sizing:border-box}
    section{font:14px/1.45 system-ui,sans-serif;background:#141922;color:#f7f9ff;width:min(355px,100vw - 32px);padding:20px;border:1px solid #394050;box-shadow:0 12px 60px #0009;border-radius:19px;max-height:calc(100dvh - 32px);overflow:auto;color-scheme:dark}
    header,.row,.times{display:flex;align-items:center;gap:7px}
    header{margin:-4px 0 12px;font-size:18px;font-weight:740;letter-spacing:-.5px}
    svg{width:25px;color:#6ce9cd;margin-right:2px}
    #name{font-weight:650;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;margin-bottom:17px}
    button,a,input{appearance:none;border:0;border-radius:8px;cursor:pointer;padding:9px 0;background:#262f40;color:inherit;font:600 14px system-ui;text-align:center;text-decoration:none}
    button:hover,a:hover{filter:brightness(1.2)}
    button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid #6ce9cd}
    #close{margin-left:auto;font-size:22px;background:none;color:#a8b3c9;padding:0 5px}
    .row button{flex:1}
    button[aria-pressed=true]{background:#19423e;color:#87f1d5;box-shadow:inset 0 0 0 1px #3d9380}
    small{color:#aebbd1;font-weight:650;font-size:11px;text-transform:uppercase;letter-spacing:1.35px}
    .times{margin:18px 0;gap:12px}
    .times label{display:block;flex:1;min-width:0}
    input{width:100%;cursor:text;background:#0c1119;border:1px solid #394050;padding:10px 0;font:600 16px/1.1 monospace;margin:5px 0}
    .times button{font-size:12px;padding:6px 0}
    #status{font-size:13px;color:#bdc9da;margin:10px 0 0}
    #status[data-error=true]{color:#ffb6a9}
    #go,#save{background:#6ce9cd;color:#0e2825;display:block;width:100%;padding:12px;font-size:15px;font-weight:725}
    button:disabled{opacity:.55;cursor:default}
    video,img{width:100%;max-height:33vh;object-fit:contain;background:#000;border-radius:8px;margin-bottom:10px}
    #formats{margin-bottom:16px}
    select,#caption{display:block;width:100%;background:#0c1119;color:inherit;padding:10px;border:1px solid #394050;border-radius:8px;font:14px system-ui;text-align:left;margin:5px 0 14px}
    #caption{margin-top:-7px}
    [hidden]{display:none!important}
    </style>
    <section role="dialog" aria-label="JellySnip">
      <header><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8 8l13 12M8 16 21 4"/></svg> JellySnip <button id="close" aria-label="Close">×</button></header>
      <div id="name">Finding this episode…</div>
      <div id="edit" hidden>
        <div class="row" id="formats"><button id="mp4" aria-pressed="true">MP4</button><button id="gif" aria-pressed="false">Looping GIF</button></div>
        <div class="row" id="presets"><small>Last</small></div>
        <div class="times"></div>
        <label><small>Burn in subtitles</small><select id="sub"><option value="off">Off</option><option value="custom">Type a caption…</option></select></label>
        <input id="caption" aria-label="Caption for the entire clip" placeholder="Caption for the entire clip" maxlength="100" hidden>
        <button id="go">Create MP4</button>
      </div>
      <div id="result" hidden><video controls playsinline preload="metadata"></video><img hidden alt="GIF preview"><a id="save">Save MP4</a><button id="adjust" style="width:100%;margin-top:8px">Adjust clip</button></div>
      <div id="status" role="status"></div>
    </section>`;
  const $ = id => root.getElementById(id);
  const cancel = new AbortController();
  let blobUrl, item, anchor, selected = 15, gif=false, manualSub=false;
  const status = (s, error=false) => { $('status').textContent=s; $('status').dataset.error=error; };
  const close = () => {
    cancel.abort();
    root.querySelector('video').pause();
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    host.remove();
  };
  $('close').onclick = close;
  $('adjust').onclick=()=>{
    const preview=root.querySelector('video');
    preview.pause();
    preview.removeAttribute('src');
    root.querySelector('img').removeAttribute('src');
    preview.load();
    $('save').removeAttribute('href');
    URL.revokeObjectURL(blobUrl);
    blobUrl=null;
    $('result').hidden=true;
    $('edit').hidden=false;
    refresh();
  };
  for (const type of ['click','pointerdown','keydown','keyup','dblclick']) {
    root.addEventListener(type, e => {
      e.stopPropagation();
      if (type==='keydown' && e.key==='Escape') close();
    });
  }
  const request = async (body) => {
    const fields = { Client:api.appName(), Device:api.deviceName(), DeviceId:api.deviceId(), Version:api.appVersion(), Token:api.accessToken() };
    const auth = 'MediaBrowser '+Object.entries(fields).map(([k,v])=>k+'="'+encodeURIComponent(v)+'"').join(', ');
    const r = await fetch(new URL(body?'Clip':'Current',base),{
      method:body?'POST':'GET', headers:{Authorization:auth,'Content-Type':'application/json'},
      body:body && JSON.stringify(body), redirect:'error', cache:'no-store', signal:cancel.signal
    });
    if (!r.ok) {
      const raw = (await r.text()).slice(0,300);
      let msg = r.headers.get('content-type')?.includes('text/plain') ? raw : '';
      if (raw.startsWith('"')) { try { msg=JSON.parse(raw); } catch {} }
      throw Error(({401:'Please sign in again.',403:'Your account needs download permission.',404:'Install JellySnip on the server and restart Jellyfin.'})[r.status] || msg || 'Server error '+r.status+'. Check the Jellyfin log.');
    }
    return r;
  };
  const stamp = t => {
    const n=Math.round(t*10);
    return String(Math.floor(n/600)).padStart(2,'0')+':'+String(Math.floor(n/10)%60).padStart(2,'0')+'.'+n%10;
  };
  const read = id => {
    const val=$(id).value.trim();
    if (!/^\d+(?::[0-5]?\d)?(?:\.\d)?$/.test(val)) return NaN;
    return val.split(':').reduce((n,k)=>60*n+Number(k),0);
  };
  const refresh = () => {
    const start=read('Start'), end=read('End'), length=Math.round((end-start)*10)/10;
    const max=gif?10:60;
    const custom=$('sub').value==='custom';
    $('caption').hidden=!custom;
    const empty=custom && !$('caption').value.trim();
    const valid=!empty && start>=0 && end<=item.Duration+.05 && length>=.5 && length<=max;
    $('go').disabled=!valid;
    $('go').textContent='Create '+(valid?length+'s ':'')+(gif?'GIF':'MP4');
    const hint=gif?'Under 8 MB · Silent loop · Up to 480 px':'Under 8 MB · Up to 720p · With audio';
    status(empty?'Type a caption for the whole clip.':valid?hint:'Use mm:ss.s within this episode. Select 0.5 to '+max+' seconds.',!valid);
    for (const b of $('presets').querySelectorAll('button')) {
      b.hidden=!(gif?[2,3,5,8,10]:[5,10,15,30,60]).includes(+b.value);
      b.setAttribute('aria-pressed',String(+b.value===selected));
    }
    return valid;
  };
  const choose = n => {
    selected=n;
    $('Start').value=stamp(Math.max(0,anchor-n));
    $('End').value=stamp(anchor);
    refresh();
  };
  function format(useGif) {
    if(gif===useGif)return;
    gif=useGif;
    $('gif').setAttribute('aria-pressed',String(gif));
    $('mp4').setAttribute('aria-pressed',String(!gif));
    if(!manualSub){
      const tracks=item.Tracks.filter(t=>t.Supported);
      const active=tracks.find(t=>t.Index===item.Subtitle);
      const pick=active || tracks.find(t=>!t.IsForced) || tracks[0];
      $('sub').value=gif && pick ? String(pick.Index) : 'off';
    }
    if(gif && (selected===15 || read('End')-read('Start')>10)){
      if(!selected && Number.isFinite(read('End'))) {
        $('Start').value=stamp(Math.max(0,read('End')-5));
      } else choose(5);
    }
    refresh();
    if(gif && !manualSub && $('sub').value==='off') status('No text subtitles found. Type a caption or make a silent GIF without text.');
  }
  $('gif').onclick=()=>format(true);
  $('mp4').onclick=()=>format(false);
  $('sub').onchange=()=>{manualSub=true;refresh();if(!$('caption').hidden)$('caption').focus()};
  $('caption').oninput=refresh;
  for (const n of [2,3,5,8,10,15,30,60]) {
    const b=document.createElement('button');
    b.value=n; b.textContent=n+'s'; b.onclick=()=>choose(n); $('presets').append(b);
  }
  for (const id of ['Start','End']) {
    const box=document.createElement('div');
    box.style.cssText='min-width:0;flex:1';
    box.innerHTML='<label><small>'+id+'</small><input id="'+id+'" autocomplete="off"></label><div class="row"></div>';
    root.querySelector('.times').append(box);
    $(id).oninput=()=>{selected=0;refresh()};
    for(const d of [-.5,.5]){
      const b=document.createElement('button');
      b.textContent=d<0?'− 0.5':'+ 0.5';
      b.setAttribute('aria-label',id+' '+d+' seconds');
      b.onclick=()=>{selected=0;$(id).value=stamp(Math.max(0,Math.min(item.Duration,(read(id)||0)+d)));refresh()};
      box.lastChild.append(b);
    }
  }
  $('go').onclick=async()=>{
    if(!refresh()) return;
    if(video.currentSrc!==source || !video.isConnected) return status('Video changed. Reopen JellySnip.',true);
    const start=read('Start'), end=read('End');
    $('edit').hidden=true;
    status('Encoding on your server… Close to cancel.');
    try {
      const sub=$('sub').value;
      const ext=gif?'gif':'mp4';
      const r=await request({Id:item.Id,Start:start,End:end,Format:ext,
        Subtitle:/^\d+$/.test(sub)?Number(sub):null, Caption:sub==='custom'?$('caption').value.trim():null});
      if (!r.headers.get('content-type')?.startsWith(gif?'image/gif':'video/mp4')) throw Error('Unexpected download. Check your server plugin.');
      const clip=await r.blob();
      if (cancel.signal.aborted) return;
      blobUrl=URL.createObjectURL(clip);
      root.querySelector('img').hidden=!gif;
      root.querySelector('video').hidden=gif;
      root.querySelector(gif?'img':'video').src=blobUrl;
      $('save').href=blobUrl;
      $('save').download=(item.Name||'Jellyfin').replace(/[^\p{L}\p{N} _-]+/gu,'').slice(0,70)+' - '+stamp(start).replace(':','-')+'.'+ext;
      $('save').textContent='Save '+ext.toUpperCase()+' · '+(clip.size/1e6).toFixed(2)+' MB';
      $('result').hidden=false;
      status('Ready · '+(r.headers.get('X-JellySnip-Encoder')||'Server')+' · '+stamp(start)+' – '+stamp(end));
    } catch(e){ $('edit').hidden=false; status(e.message,true); }
  };
  request().then(r=>r.json()).then(data=>{
    item=data;
    if(!item.Id || !item.Duration) throw Error('No active video found.');
    if(!Array.isArray(item.Tracks)) throw Error('Update the JellySnip server plugin to 1.1 and restart Jellyfin.');
    for(const t of item.Tracks){
      const label=[t.Language?.toUpperCase()||'Track '+t.Index,t.Title,t.IsForced?'Forced':'',t.Codec,t.IsExternal?'External':'',t.Supported?'':'Unsupported'].filter(Boolean).join(' · ');
      const option=new Option(label,String(t.Index));
      option.disabled=!t.Supported;
      $('sub').add(option);
    }
    $('name').textContent=item.Name;
    const shown=document.querySelector('.osdPositionText.startTimeText')?.textContent.trim();
    const elapsed=shown && /^\d+(:\d\d){1,2}$/.test(shown) ? shown.split(':').reduce((n,k)=>60*n+Number(k),0) : NaN;
    anchor=Math.abs(video.duration-item.Duration)<2 ? initial :
      Number.isFinite(elapsed) ? elapsed : item.Position;
    if(!Number.isFinite(anchor)) throw Error('Pause the video and try again.');
    anchor=Math.min(item.Duration,anchor);
    $('edit').hidden=false;
    choose(15);
    if(Math.abs(video.duration-item.Duration)>=2 || !Number.isFinite(video.duration))
      status('Check the time above. This stream uses Jellyfin’s displayed or reported position.');
  }).catch(e=>{ $('name').textContent='Couldn’t find this video';status(e.message,true); });
})();
