/** MODULE-017: scoped declarative extension in a browser notebook. */
import {afterEach, describe, expect, it, vi} from 'vitest';
import {mountBrowserExtensions} from '../src/host/ardoisix-extensions.js';

const flush = () => new Promise(resolve => setTimeout(resolve, 0));
function fixture() {
  document.body.innerHTML='<header class="deskbar"></header>';
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
  const host={list:vi.fn(async()=>[{noteId:'1',path:'Docs/Terrain.md'},{noteId:'2',path:'Private.md'}]),listIndexable:vi.fn(async()=>['1'])};
  const shell={open:vi.fn(async(_path:string)=>true)};
  const parse=vi.fn((text:string)=>{const data=JSON.parse(text); if (!data.view.text.trim()) throw Error('empty'); return {id:data.id,name:data.name,needle:data.view.text};});
  const loadDefinition=vi.fn(async()=>({parsePluginDefinition:parse}));
  const view=mountBrowserExtensions({host,shell,container:document.querySelector('.deskbar'),loadDefinition});
  const click=(text:string)=>[...document.querySelectorAll('button')].find(button=>button.textContent===text)?.click();
  return {host,shell,parse,loadDefinition,view,click};
}
afterEach(()=>document.body.replaceChildren());
describe('MODULE-017 bundled title filter',()=>{
  it('only reads titles after activation and an explicit request; opens authorised results',async()=>{
    const f=fixture();
    expect(f.host.list).not.toHaveBeenCalled();
    f.click('Modules complémentaires');
    expect(f.loadDefinition).not.toHaveBeenCalled();
    f.click('Activer le filtre de titres'); await flush();
    expect(f.loadDefinition).toHaveBeenCalledOnce();
    expect(f.host.list).not.toHaveBeenCalled();
    document.querySelector('input')!.value='terrain';
    f.click('Rechercher les titres'); await flush();
    expect(document.body.textContent).toContain('Terrain');
    expect(document.body.textContent).not.toContain('Private');
    f.click('Terrain'); await flush();
    expect(f.shell.open).toHaveBeenCalledWith('Docs/Terrain.md');
    f.click('Désactiver');
    expect(document.body.textContent).not.toContain('Terrain');
    f.view.dispose();
  });
  it('revokes an outstanding read on disable and on disposal',async()=>{
    const f=fixture(); f.click('Modules complémentaires'); f.click('Activer le filtre de titres'); await flush();
    let resolve!: (value:{noteId:string;path:string}[])=>void; f.host.list.mockImplementation(()=>new Promise(done=>{resolve=done;}));
    document.querySelector('input')!.value='terrain'; f.click('Rechercher les titres'); await flush();
    f.click('Désactiver'); resolve([{noteId:'1',path:'Docs/Terrain.md'}]); await flush();
    expect(document.body.textContent).not.toContain('Terrain');
    f.view.dispose(); expect(document.querySelector('dialog')).toBeNull();
  });
  it('rechecks permission before opening a result',async()=>{
    const f=fixture(); f.click('Modules complémentaires'); f.click('Activer le filtre de titres'); await flush();
    document.querySelector('input')!.value='terrain'; f.click('Rechercher les titres'); await flush();
    f.host.listIndexable.mockResolvedValue([]);
    f.click('Terrain'); await flush(); expect(f.shell.open).not.toHaveBeenCalled(); f.view.dispose();
  });
  it('does not display titles revoked while the catalogue is loading',async()=>{
    const f=fixture(); f.click('Modules complémentaires'); f.click('Activer le filtre de titres'); await flush();
    let resolve!: (value:{noteId:string;path:string}[])=>void;
    f.host.list.mockImplementation(()=>new Promise(done=>{resolve=done;}));
    document.querySelector('input')!.value='terrain'; f.click('Rechercher les titres'); await flush();
    f.host.listIndexable.mockResolvedValue([]);
    resolve([{noteId:'1',path:'Docs/Terrain.md'}]); await flush();
    expect(document.body.textContent).not.toContain('Terrain'); f.view.dispose();
  });
  it('does not activate after the dialog is closed while loading',async()=>{
    document.body.innerHTML='<header class="deskbar"></header>';
    let resolve!: (value:{parsePluginDefinition:(text:string)=>{needle:string}})=>void;
    const host={list:vi.fn(async()=>[]),listIndexable:vi.fn(async()=>[])};
    const view=mountBrowserExtensions({host,shell:{open:vi.fn()},container:document.querySelector('.deskbar'),loadDefinition:()=>new Promise(done=>{resolve=done;})});
    const buttons=()=>[...document.querySelectorAll('button')];
    buttons().find(button=>button.textContent==='Modules complémentaires')!.click();
    buttons().find(button=>button.textContent==='Activer le filtre de titres')!.click();
    buttons().find(button=>button.textContent==='Fermer')!.click();
    resolve({parsePluginDefinition:()=>({needle:'terrain'})}); await flush();
    expect(document.querySelector('input')!.disabled).toBe(true);
    expect(host.list).not.toHaveBeenCalled();
    view.dispose();
  });
});
