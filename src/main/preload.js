'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const call = async (ch, ...a) => {
  const r = await ipcRenderer.invoke(ch, ...a);
  if (r.error) throw new Error(r.error);
  return r.ok;
};
contextBridge.exposeInMainWorld('api', {
  boot: () => call('boot'), steam: () => call('steam'), save: (k, v) => call('save', k, v),
  host: (o) => call('host', o), join: (o) => call('join', o), leave: () => call('leave'), send: (m) => call('send', m),
  search: (q) => call('search', q), importLink: (l) => call('import', l), prepare: (t) => call('prepare', t),
  full: (t) => call('full', t), audio: (t) => call('audio', t), fetchAudio: (u) => call('fetchAudio', u), artists: (q) => call('artists', q),
  update: () => call('update'), updateRun: () => call('updateRun'), updatePost: () => call('updatePost'),
  friends: () => call('friends'), copy: (t) => call('copy', t),
  on: (fn) => ipcRenderer.on('msg', (_, m) => fn(m)),
});
