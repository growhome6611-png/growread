let pending;function open(){return pending??=new Promise((resolve,reject)=>{const r=indexedDB.open('growread-extra-files',1);r.onupgradeneeded=()=>r.result.createObjectStore('files',{keyPath:'key'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>{pending=null;reject(r.error);};});}
async function run(mode,fn){const db=await open();return new Promise((resolve,reject)=>{const t=db.transaction('files',mode),r=fn(t.objectStore('files'));t.oncomplete=()=>resolve(r.result);t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error);});}
export const fileGet=k=>run('readonly',o=>o.get(k));
export const filePut=v=>run('readwrite',o=>o.put(v));
export const fileKeys=()=>run('readonly',o=>o.getAllKeys());

export const fileDelete=k=>run('readwrite',o=>o.delete(k));
