// SPDX-License-Identifier: AGPL-3.0-or-later
import {button,h} from '../app/dom';
import {t} from '../i18n';

/** Keep file selection and passwords in the modal until the user submits it. */
export function vaultFields(title:string, fields:Record<string,{label:string;type?:'file'|'password';accept?:string;value?:string;optional?:boolean}>):Promise<FormData|null>{
  return new Promise(resolve=>{
    const dialog=h('dialog',{class:'dialog vault-fields','aria-label':title});
    const form=h('form',{},h('h2',{},title));
    for(const [name,field] of Object.entries(fields)){
      const input=h('input',{name,type:field.type??'text',value:field.value,required:!field.optional,accept:field.accept,autocomplete:'off'});
      form.append(h('label',{},field.label,input));
    }
    const finish=(answer:FormData|null)=>{dialog.close();dialog.remove();resolve(answer);};
    form.append(h('div',{class:'dialog-actions'},button(t('common.cancel'),()=>finish(null)),h('button',{type:'submit',class:'primary'},title)));
    form.onsubmit=e=>{e.preventDefault();finish(new FormData(form));};
    dialog.oncancel=e=>{e.preventDefault();finish(null);};
    dialog.onkeydown=event=>event.stopPropagation();
    dialog.onkeyup=event=>event.stopPropagation();
    dialog.append(form);document.body.append(dialog);dialog.showModal();
  });
}
