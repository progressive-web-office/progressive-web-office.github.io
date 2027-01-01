// SPDX-License-Identifier: AGPL-3.0-or-later
import {mountSharedNotebook} from './ardoisix-shared-shell.mjs';
import {mountBrowserExtensions} from './ardoisix-extensions.js';
window.mountArdoisixWorkspace = async ({host, name, protection, openExternal, loadPropertyEngine}) => {
  let extensions;
  const capabilities={protection,openExternal,loadPropertyEngine};
  if (typeof host.listIndexable === 'function') capabilities.openTitleFilter=()=>extensions?.open();
  const pane = await mountSharedNotebook({host, name, capabilities});
  try {
    extensions = mountBrowserExtensions({host,shell:window.ardoisixShell,container:document.querySelector('.deskbar')});
  } catch (error) {pane.dispose();throw error;}
  document.querySelector('.scope').textContent = protection === 'encrypted' ? 'Coffre chiffré' : 'Coffre non chiffré';
  window.addEventListener('beforeunload', event => {
    if (window.ardoisixShell?.canUpdate() === false) {event.preventDefault(); event.returnValue = true;}
  });
  return {...pane,dispose(){try {extensions.dispose();} finally {pane.dispose();}}};
};
