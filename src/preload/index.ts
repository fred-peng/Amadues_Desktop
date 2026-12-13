import { contextBridge, ipcRenderer } from 'electron'
import type { AmadeusApi, AppConfig, AssetsInfo } from '../shared/api'

const api: AmadeusApi = {
  setIgnoreMouse: (ignore: boolean) => ipcRenderer.send('window:ignore-mouse', ignore),
  dragStart: (x: number, y: number) => ipcRenderer.send('window:drag-start', { x, y }),
  dragMove: (x: number, y: number) => ipcRenderer.send('window:drag-move', { x, y }),
  dragEnd: () => ipcRenderer.send('window:drag-end'),
  fitWindow: (size) => ipcRenderer.send('window:fit', size),
  getConfig: () => ipcRenderer.invoke('config:get') as Promise<AppConfig>,
  setConfig: (patch: Partial<AppConfig>) =>
    ipcRenderer.invoke('config:set', patch) as Promise<AppConfig>,
  getAssets: () => ipcRenderer.invoke('assets:info') as Promise<AssetsInfo>,
  onModelChanged: (cb: (id: string | null) => void) => {
    ipcRenderer.on('model:changed', (_e, id: string | null) => cb(id))
  },
  log: (level, message) => ipcRenderer.send('renderer:log', level, message)
}

contextBridge.exposeInMainWorld('amadeus', api)
