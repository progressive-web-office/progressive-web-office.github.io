// SPDX-License-Identifier: AGPL-3.0-or-later
import {createGitHubBackup,openVaultManager,type BrowserVault,type BrowserVaultManager,type BackupRemote} from '@progressive-web-office/ardoisix-web/catalogue';
import {askText,askConfirm,askChoice,tell} from '../app/dialogs';
import {h,button} from '../app/dom';
import {t} from '../i18n';
import {vaultFields} from './vault-fields';
import {fileRemote,manualFileRemote} from './vault-file';

async function password(){
  const data=await vaultFields(t('vault.unlock'),{password:{type:'password',label:t('vault.password')}});
  return data?String(data.get('password')):null;
}
function download(blob:Blob,name:string){
  const href=URL.createObjectURL(blob);
  const a=h('a',{href,download:name});
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(href),60000);
}
export async function importVault(){
  const data=await vaultFields(t('vault.import'),{
    file:{label:t('vault.file'),type:'file',accept:'.kdbx,.ardoisix.json'},
    name:{label:t('vault.newName')}
  });
  if(!data)return;
  const file=data.get('file') as File;
  const secret=file.name.toLowerCase().endsWith('.kdbx')?await password():'';
  if(secret===null)return;
  const manager=await openVaultManager();
  try{await manager.restore(file,String(data.get('name')),secret);}finally{manager.close();}
}
async function sync(vault:BrowserVault,manager:BrowserVaultManager){
  const choice=await askChoice(t('vault.syncTo',{name:vault.name}),[t('vault.disk'),t('vault.peer'),'GitHub']);
  if(choice===null)return;
  if(choice===1){
    const {syncPairedVault}=await import('./paired-vault-ui');
    return syncPairedVault(vault,manager);
  }
  const encrypted=vault.kind==='encrypted';
  const suffix=encrypted?'.kdbx':'.ardoisix.json';
  let remote:BackupRemote,target:string,dispose:(()=>void)|undefined;
  let destination:string;
  if(choice===0){
    const picker=(window as Window & {showSaveFilePicker?:(options:object)=>Promise<FileSystemFileHandle>}).showSaveFilePicker;
    const limit=(encrypted?16:64)*1024*1024;
    if(picker){
      const handle=await picker.call(window,{suggestedName:vault.name+suffix});
      if(!handle.name.toLowerCase().endsWith(suffix))throw Error('invalid-input');
      destination=handle.name;
      target='file:'+handle.name;
      remote=fileRemote(handle,limit);
    }else{
      const data=await vaultFields(t('vault.disk'),{file:{type:'file',label:t('vault.pickManual'),accept:suffix,optional:true}});
      if(!data)return;
      const selected=data.get('file') as File;
      const file=selected.name?selected:null;
      if(file&&!file.name.toLowerCase().endsWith(suffix))throw Error('invalid-input');
      const name=file?.name??vault.name+suffix;
      destination=name;
      target='manual-file:'+name;
      remote=manualFileRemote(file,limit,async bytes=>{
        download(new Blob([bytes]),name);
        const verification=await vaultFields(t('vault.verify'),{file:{type:'file',label:t('vault.savedFile'),accept:suffix}});
        return verification?.get('file') as File|null;
      });
    }
  } else {
    const data=await vaultFields(t('vault.github'),{
      repository:{label:t('vault.repo')},branch:{label:t('vault.branch'),value:'main'},
      path:{label:t('vault.path'),value:vault.name+suffix},token:{label:t('vault.token'),type:'password'}
    });
    if(!data)return;
    const repository=String(data.get('repository')).trim(),branch=String(data.get('branch')).trim(),path=String(data.get('path')).trim();
    const [owner,repo]=repository.split('/');
    if(!owner||!repo||repository.split('/').length!==2||!path.toLowerCase().endsWith(suffix))throw Error('invalid-input');
    const transport=createGitHubBackup({owner,repo,branch,path,token:String(data.get('token'))});
    destination=repository+' · '+branch+' · '+path;
    target=JSON.stringify(['github',repository.toLowerCase(),branch,path]);
    remote=transport;dispose=()=>transport.dispose();
  }
  try{
    const result=await manager.sync(vault.id,target,remote,{password,confirm:direction=>
      askConfirm(t(direction==='receive'?'vault.pull':encrypted?'vault.pushEncrypted':'vault.pushClear',{name:vault.name,destination}),t('vault.sync'),{focusCancel:true})});
    if(result!=='cancelled')await tell(t(({unchanged:'vault.unchanged',sent:'vault.sent',received:'vault.received'} as const)[result]));
  }finally{dispose?.();}
}
export function vaultActions(vault:BrowserVault,refresh:()=>Promise<void>,report:(error:unknown)=>void){
  const details=h('details',{class:'vault-actions'},h('summary',{},t('vault.actions')));
  const add=(label:string,action:(manager:BrowserVaultManager)=>Promise<void>)=>{
    const control=button(label,async()=>{
      details.open=false;
      try{
        const manager=await openVaultManager();
        try{await action(manager);}finally{manager.close();}
      }catch(error){report(error);}
    });
    details.append(control);
  };
  add(t('vault.rename'),async manager=>{
    const ticket=await manager.prepare(vault.id);
    if(!ticket||ticket.name!==vault.name)throw Error('conflict');
    const name=await askText(t('vault.newName'),ticket.name);
    if(name===null)return;
    if(!await ticket.rename(name))throw Error('conflict');
    await refresh();
  });
  add(t('vault.backup'),async manager=>{const backup=await manager.backup(vault.id);download(backup.blob,backup.filename);});
  add(t('vault.sync'),manager=>sync(vault,manager));
  add(t('vault.delete'),async manager=>{
    const ticket=await manager.prepare(vault.id);
    if(!ticket||ticket.name!==vault.name)throw Error('conflict');
    const answer=await askText(t('vault.confirmDelete',{name:ticket.name}), '', {okLabel:t('vault.delete')});
    if(answer===null)return;
    if(!await ticket.confirm(answer))throw Error('conflict');
    await refresh();
  });
  return details;
}
