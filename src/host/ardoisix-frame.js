// SPDX-License-Identifier: AGPL-3.0-or-later
import {mountSharedNotebook} from './ardoisix-shared-shell.mjs';
window.mountArdoisixWorkspace = async ({host, name, protection, openExternal}) => {
  const pane = await mountSharedNotebook({host, name, capabilities:{protection,openExternal}});
  document.querySelector('.scope').textContent = protection === 'encrypted' ? 'Coffre chiffré' : 'Coffre non chiffré';
  window.addEventListener('beforeunload', event => {
    if (window.ardoisixShell?.canUpdate() === false) {event.preventDefault(); event.returnValue = true;}
  });
  return pane;
};
