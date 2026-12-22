import {mkdir,copyFile} from 'node:fs/promises';
await mkdir('public/vendor',{recursive:true});
for(const f of ['lame.min.js','LICENSE'])await copyFile('node_modules/lamejs/'+f,'public/vendor/'+f);
const wasm='node_modules/wasm-media-encoders/';
for (const [src,name] of [
  ['dist/umd/WasmMediaEncoder.min.js','encoder.js'],
  ['wasm/mp3.wasm','mp3.wasm'],
  ['LICENSE','LICENSE-wasm-media-encoders.txt']
]) await copyFile(wasm+src,'public/vendor/'+name);
console.log('MP3 encoders ready');
