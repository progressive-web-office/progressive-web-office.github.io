// SPDX-FileCopyrightText: 2026 Progressive Web Office contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/** MODULE-017: the canonical declarative title-filter module, scoped to one open vault. */
export function mountBrowserExtensions({host, shell, container, loadDefinition = () => import(/* @vite-ignore */ new URL('./notebook-plugins.js', import.meta.url).href)}) {
  if (!container || typeof host?.list !== 'function' || typeof host?.listIndexable !== 'function' || typeof shell?.open !== 'function')
    return {dispose() {}};
  const doc = container.ownerDocument;
  const element = (tag, text) => {const node=doc.createElement(tag); if (text !== undefined) node.textContent=text; return node;};
  const button = (text, click) => {const node=element('button',text); node.type='button'; node.addEventListener('click',click); return node;};
  const trigger=button('Modules complémentaires',()=>dialog.showModal());
  trigger.setAttribute('aria-haspopup','dialog');
  const dialog=element('dialog'); dialog.className='plugin-dialog'; dialog.setAttribute('aria-label','Modules complémentaires');
  const title=element('h2','Filtre de titres');
  const explanation=element('p','Vue personnelle déclarative : la recherche lit les titres autorisés de ce coffre uniquement après votre demande. Aucun code externe n’est installé.');
  const status=element('p'); status.setAttribute('role','status'); status.setAttribute('aria-live','polite');
  const label=element('label','Titre contenant'); const input=element('input'); input.type='search'; input.maxLength=96; input.disabled=true; label.append(input);
  const results=element('div'); results.setAttribute('aria-live','polite');
  let epoch=0, enabled=false, destroyed=false, parse;
  const valid=id=>!destroyed && enabled && dialog.open && id===epoch;
  const disable=()=>{++epoch;enabled=false;parse=undefined;input.disabled=true;input.value='';search.disabled=true;deactivate.hidden=true;activate.hidden=false;results.replaceChildren();status.textContent='';};
  const activate=button('Activer le filtre de titres',async()=>{
    const id=++epoch; activate.disabled=true; status.textContent='Chargement…';
    try {
      const module=await loadDefinition();
      if (destroyed || !dialog.open || id!==epoch) return;
      if (typeof module?.parsePluginDefinition !== 'function') throw Error('missing module');
      parse=module.parsePluginDefinition; enabled=true; input.disabled=false; search.disabled=false;
      activate.hidden=true; deactivate.hidden=false; status.textContent='Activé pour ce coffre et cette session.'; input.focus();
    } catch { if (!destroyed && id===epoch) status.textContent='Module indisponible.'; }
    finally {if (!destroyed) activate.disabled=false;}
  });
  const search=button('Rechercher les titres',async()=>{
    if (!enabled || !parse) return;
    const id=++epoch; results.replaceChildren(); status.textContent='Recherche…';
    try {
      const definition=parse(JSON.stringify({schema:1,id:'title-filter',name:'Filtre de titres',permissions:['notes.titles.read'],view:{kind:'title-contains',text:input.value}}));
      const [catalog, grants]=await Promise.all([host.list(),host.listIndexable()]);
      if (!valid(id)) return;
      const currentGrants=await host.listIndexable();
      if (!valid(id)) return;
      const latest=new Set(currentGrants);
      const allowed=new Set(grants.filter(noteId=>latest.has(noteId)));
      const fold=value=>value.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('fr');
      const matches=catalog.filter(note=>allowed.has(note.noteId) && typeof note.path==='string' && /\.md$/i.test(note.path)).map(note=>({id:note.noteId,path:note.path,title:note.path.split('/').pop().replace(/\.md$/i,'')})).filter(note=>fold(note.title).includes(fold(definition.needle)));
      for (const note of matches) results.append(button(note.title,async()=>{
        try {
          const current=await host.listIndexable();
          if (!valid(id) || !current.includes(note.id)) return;
          const latest=await host.list();
          if (!valid(id) || !latest.some(entry=>entry.noteId===note.id && entry.path===note.path)) return;
          const again=await host.listIndexable();
          if (!valid(id) || !again.includes(note.id)) return;
          await shell.open(note.path);
        } catch {if (valid(id)) status.textContent='Note indisponible.';}
      }));
      status.textContent=matches.length ? `${matches.length} titre(s).` : 'Aucun titre correspondant.';
    } catch {if (valid(id)) status.textContent='Recherche impossible.';}
  });
  search.disabled=true;
  input.addEventListener('keydown',event=>{if (event.key==='Enter' && !event.isComposing && !search.disabled) {event.preventDefault();search.click();}});
  const deactivate=button('Désactiver',disable); deactivate.hidden=true;
  const close=button('Fermer',()=>dialog.close());
  dialog.addEventListener('close',disable);
  dialog.append(title,explanation,activate,label,search,deactivate,status,results,close);
  container.append(trigger); doc.body.append(dialog);
  return {open(){if (!destroyed && !dialog.open) dialog.showModal();},dispose(){if (destroyed) return;disable();destroyed=true;if (dialog.open) dialog.close();dialog.remove();trigger.remove();}};
}
