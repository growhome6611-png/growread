import test from 'node:test';import assert from 'node:assert/strict';import {move,pcm16,wavHeader,sortedName,safeName} from '../public/merge-core.js';
test('natural filename sort',()=>{const a=['10.mp3','2.mp3','01.mp3'].map(name=>({file:{name}}));sortedName(a);assert.deepEqual(a.map(x=>x.file.name),['01.mp3','2.mp3','10.mp3']);sortedName(a,true);assert.equal(a[0].file.name,'10.mp3');});
test('move list item',()=>{const a=[1,2,3];assert.equal(move(a,2,0),true);assert.deepEqual(a,[3,1,2]);assert.equal(move(a,0,-1),false);});
test('PCM conversion',()=>assert.deepEqual([...pcm16([Float32Array.of(-1,0,1),Float32Array.of(-1,1,1)])],[-32768,16384,32767]));
test('WAV header',()=>{const v=new DataView(wavHeader(200));assert.equal(v.getUint32(4,true),236);assert.equal(v.getUint32(24,true),24000);assert.equal(v.getUint32(40,true),200);});
test('output filename',()=>assert.equal(safeName(' Chương 1.mp3 '),'Chương 1'));
