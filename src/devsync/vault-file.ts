// SPDX-License-Identifier: AGPL-3.0-or-later
import type {BackupRemote} from '@progressive-web-office/ardoisix-web/catalogue';

export function fileRemote(handle:FileSystemFileHandle,limit:number):BackupRemote {
  const read:BackupRemote['read']=async()=>{
    const file=await handle.getFile();
    if(file.size>limit)throw Error('file-too-large');
    if(!file.size)return {kind:'missing'};
    const bytes=new Uint8Array(await file.arrayBuffer());
    const revision=await fingerprint(bytes);
    return {kind:'found',bytes,revision};
  };
  return {read,async write(bytes,expected){
    // Acquire the browser write lock before rechecking the file. An unrelated
    // native process may still write outside this browser's locking protocol.
    const stream=await handle.createWritable({mode:'exclusive'} as FileSystemCreateWritableOptions);
    try {
      const current=await read();
      if((current.kind==='found'?current.revision:null)!==expected)throw Object.assign(Error('conflict'),{code:'conflict'});
      await stream.write(bytes);
      await stream.close();
    } catch(error){await stream.abort().catch(()=>{});throw error;}
    return {kind:'saved',revision:await fingerprint(bytes)};
  }};
}

/** Mobile browsers can exchange a File and a download. Only a selected
 * matching file acknowledges that the user actually saved the proposed bytes. */
export function manualFileRemote(file:File|null,limit:number,saveAndVerify:(bytes:Uint8Array<ArrayBuffer>)=>Promise<File|null>):BackupRemote {
  const snapshot=async(value:File)=>{
    if(value.size>limit)throw Error('file-too-large');
    const bytes=new Uint8Array(await value.arrayBuffer());
    return {kind:'found' as const,bytes,revision:await fingerprint(bytes)};
  };
  return {
    read:async()=>file?await snapshot(file):{kind:'missing'},
    async write(bytes,expected){
      const initial=file?(await snapshot(file)).revision:null;
      if(expected!==initial)throw Object.assign(Error('conflict'),{code:'conflict'});
      const selected=await saveAndVerify(bytes);
      if(!selected || (await snapshot(selected)).revision!==await fingerprint(bytes))throw Error('unverified-file');
      return {kind:'saved',revision:await fingerprint(bytes)};
    }
  };
}
async function fingerprint(bytes:Uint8Array<ArrayBuffer>) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
