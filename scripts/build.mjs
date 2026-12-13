import {mkdir,copyFile} from 'node:fs/promises';
await mkdir('public/vendor',{recursive:true});
for(const f of ['lame.min.js','LICENSE'])await copyFile('node_modules/lamejs/'+f,'public/vendor/'+f);
console.log('MP3 encoder ready');
