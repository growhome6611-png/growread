export function readSavedKey(storage){try{return storage.getItem('growread-device-api-key')||'';}catch{return '';}}
export function writeSavedKey(storage,key){const v=String(key||'').trim();if(!v||v.length>300||/\s/.test(v))throw Error('API key không hợp lệ.');storage.setItem('growread-device-api-key',v);return v;}
export function removeSavedKey(storage){storage.removeItem('growread-device-api-key');}
