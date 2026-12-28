import { contextBridge, ipcRenderer, webUtils } from 'electron';

const on = (channel: string, f: (...a: never[]) => void) => {
  const h = (_e: unknown, ...a: unknown[]) => f(...(a as never[]));
  ipcRenderer.on(channel, h);
  return () => { ipcRenderer.off(channel, h); };
};

contextBridge.exposeInMainWorld('desktop', {
  call: (method: string, args: unknown[]) => ipcRenderer.invoke('engine', method, args),
  shell: (method: string, args: unknown[]) => ipcRenderer.invoke('shell', method, args),
  pathOf: (f: File) => webUtils.getPathForFile(f),
  onChanged: (f: (id: string) => void) => on('changed', f as never),
  onJob: (f: (id: string, job: unknown) => void) => on('job', f as never),
});
