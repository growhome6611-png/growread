import test from 'node:test';import assert from 'node:assert/strict';import {readSavedKey,writeSavedKey,removeSavedKey} from '../public/key-store.js';
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}};
test('save and restore after reopening',()=>{const s=storage();assert.equal(readSavedKey(s),'');writeSavedKey(s,' test-key ');assert.equal(readSavedKey(s),'test-key');});
test('forget only key',()=>{const s=storage();s.setItem('growread-pref','keep');writeSavedKey(s,'test-key');removeSavedKey(s);assert.equal(readSavedKey(s),'');assert.equal(s.getItem('growread-pref'),'keep');});
test('reject invalid input',()=>{for(const k of ['','a b','x'.repeat(301)])assert.throws(()=>writeSavedKey(storage(),k));});
test('read handles blocked storage',()=>assert.equal(readSavedKey({getItem(){throw Error('blocked')}}),''));
