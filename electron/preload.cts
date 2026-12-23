import { contextBridge, ipcRenderer } from 'electron';
import type { MoodBridge } from './shared.js';

const bridge: MoodBridge = {
  ready: () => ipcRenderer.send('mood:ready'),
  onSettings: (cb) => {
    ipcRenderer.on('mood:settings', (_e, s) => cb(s));
  },
  onEnv: (cb) => {
    ipcRenderer.on('mood:env', (_e, env) => cb(env));
  },
  onCommand: (cb) => {
    ipcRenderer.on('mood:command', (_e, c, arg) => cb(c, arg));
  },
};

contextBridge.exposeInMainWorld('mood', bridge);
