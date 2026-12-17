const sharp=require('sharp'), fs=require('fs'), cp=require('child_process');
process.chdir(__dirname+'/scratch');
fs.mkdirSync('frames',{recursive:true});
const ink='#362338', fur='#ff9946', cream='#ffedc5', shadow='#de6136';
function frame(t){
 const clamp=x=>Math.min(1,Math.max(0,x)),ease=x=>(1-Math.cos(Math.PI*clamp(x)))/2;
 const turn=ease((t-.75)*4)-ease((t-3.65)*4), reach=ease((t-1.55)*1.6)-ease((t-2.78)*1.8),push=ease((t-2.35)*4), fall=Math.max(0,t-2.55);
 const blink=[.44,1.32,3.6,4.55].some(k=>Math.abs(t-k)<.07), pupil=turn*7, bob=Math.sin(t*2*Math.PI*.6)*2;
 const pawX=220+68*reach+push*37*reach, pawY=174-13*reach-24*Math.sin(reach*Math.PI);
 const cupX=323+36*push+fall*140,cupY=162+fall*fall*460;
 const mouth=(t<1.75||t>3.9&&t<4.56)?2+Math.sin(t*26)*2:0;
 const p=(d,fill='none',w=4,color=ink)=>'<path d="'+d+'" fill="'+fill+'" stroke="'+color+'" stroke-width="'+w+'"/>';
 const el=(x,y,w,h,c,s=0)=>'<ellipse cx="'+x+'" cy="'+y+'" rx="'+w+'" ry="'+h+'" fill="'+c+'" stroke="'+ink+'" stroke-width="'+s+'"/>';
 const g=(a,body)=>'<g transform="'+a+'">'+body+'</g>';
 let art='<rect width="480" height="270" fill="#a1d7cb"/><circle cx="415" cy="24" r="193" fill="#bee5ce"/>';
 for(let i=0;i<6;i++) art+=g('translate('+[45,84,269,380,431,55][i]+' '+[56,115,24,92,152,165][i]+')',p('M0 -11Q1 -1 8 0Q1 1 0 11Q-1 1 -8 0Q-1 -1 0 -11','#fff3c7',0));
 const tail='M150 210Q70 177 68 144Q49 '+(84+15*Math.cos(t*6.28*.4))+' 19 128';
 art+=p(tail,'none',34)+p(tail,'none',26,fur)+el(21,127,12,12,cream);
 art+=p('M99 208 Q101 119 174 111 Q242 110 244 207 Z',fur);
 art+=el(178,185,42,49,cream);
 art+=p('M86 133L109 137M91 145L105 148','none',5,shadow);
 let head=p('M102 76 Q96 15 112 23 L150 46 Q180 38 207 46 L246 23 Q259 17 254 81 C288 140 237 155 179 155 C115 155 70 134 102 76Z',fur);
 head+=p('M111 65L111 35L135 50Z M223 50L246 35L245 66Z','#ffbb99',0);
 head+=p('M151 48 Q156 68 162 47 M172 44 Q179 76 184 44 M194 46 Q201 68 206 48',shadow,0);
 head+=el(179+turn*6,126,42,24,cream);
 for(let i of [-1,1]){
  const x=179+i*33+turn*6;
  head+=el(x+i*14,118,10,5,'#ff7959');
  head+=blink?p('M'+(x-14)+' 99h28'):el(x,97,19,21,'#fff7e0',3.5)+el(x+pupil,98+turn*6,9,13,ink)+el(x+pupil-3,93+turn*6,3,3,'white');
  head+=g('translate('+(179+i*71)+' 109) scale('+i+' 1)',p('M-9 1L14 -4M-10 10L13 14','none',3));
 }
 head+=g('translate('+(179+turn*8)+' 114)',p('M-5 0Q0 -3 5 0L0 5Z',ink,2)+p('M0 5Q-5 15 -12 9M0 5Q5 15 12 9','none',2.7)+el(0,12,4,mouth,ink));
 art+=g('translate('+(turn*9)+' '+bob+') rotate('+(turn*7)+' 179 105)',head);
 art+=p('M-5 181H350V202H-5','#f5b579')+p('M-5 202H332V276H-5','#965460');
 art+=el(150,186,31,5,'#c77855')+p('M122 186C119 153 173 155 171 186Q149 192 122 186Z',cream)+p('M138 187v-7M155 187v-7','none',2.5);
 const arm='M204 166 Q219 173 '+pawX+' '+pawY;
 art+=p(arm,'none',31)+p(arm,'none',23,fur)+el(pawX,pawY,14,12,cream);
 if(cupY<320)art+=g('translate('+cupX+' '+cupY+') rotate('+Math.min(fall*300,170)+')',
 p('M17 -13C45 -23 43 15 18 10','none',11)+p('M17 -13C45 -23 43 15 18 10','none',4,'#f35b65')+
 p('M-21 -22H21V8Q21 20 11 20H-11Q-21 20 -21 8Z','#f35b65')+
 el(0,-22,21,4,'#673645',3)+p('M0 9C-24 -8 -3 -13 0 -6C5 -15 21 -6 0 9Z',cream,0));
 if(fall>.46&&fall<.82)art+=g('translate(416 245) scale('+Math.sin((fall-.46)*Math.PI/.36)+')',p('M-30 -10L-52 -30M-11 -27L-12 -54M13 -24L29 -43M30 -8L53 -13','none',6,ink));
 return Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 480 270" stroke-linecap="round" stroke-linejoin="round">'+art+'</svg>');
}
(async()=>{
for(let i=0;i<60;i++)await sharp(frame(i/12)).png().toFile('frames/'+i+'.png');
const args=['-loglevel','error','-y','-framerate','12','-i','frames/%d.png','-vf','tpad=start_duration=12:start_mode=clone:stop_duration=7:stop_mode=clone','-c:v','libx264','-crf','12','-pix_fmt','yuv420p','-an','cartoon.mp4'];
cp.execFileSync('jellyfin/ffmpeg.exe',args);
fs.mkdirSync('demo',{recursive:true});
cp.execFileSync('jellyfin/ffmpeg.exe',['-loglevel','error','-y','-i','cartoon.mp4','-i','media/Test Pattern.mp4','-map','0:v','-map','1:a','-map','1:s','-c','copy','demo/Test Pattern.mp4']);
})();
