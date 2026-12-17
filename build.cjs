const fs=require('node:fs');
const dir='Install';
fs.mkdirSync(dir+'/JellySnip',{recursive:true});
const file='Jellyfin.Plugin.JellySnip.dll';
fs.copyFileSync('server/bin/Release/net10.0/'+file,dir+'/JellySnip/'+file);
fs.writeFileSync(dir+'/JellySnip/meta.json',JSON.stringify({
 guid:'bc008dcd-1e77-4167-b49b-7fc74cba10ce',name:'JellySnip',
 description:'Make a short MP4 or looping GIF with optional burned-in subtitles.',
 version:'1.1.0.0',status:'Active',targetAbi:'12.1.0.0',autoUpdate:false,assemblies:[file]
},null,2));
const bookmark='javascript:'+encodeURIComponent(fs.readFileSync('bookmark.js','utf8'));
fs.writeFileSync(dir+'/Start here.html',fs.readFileSync('setup.html','utf8').replaceAll('BOOKMARK_URL',bookmark));
