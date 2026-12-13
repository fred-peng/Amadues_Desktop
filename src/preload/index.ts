import { contextBridge, ipcRenderer } from 'electron'
import type { AmadeusApi, AppConfig } from '../shared/api'

const api: AmadeusApi = {
  setIgnoreMouse: (ignore: boolean) => ipcRenderer.send('window:ignore-mouse', ignore),
  dragStart: (x: number, y: number) => ipcRenderer.send('window:drag-start', { x, y }),
  dragMove: (x: number, y: number) => ipcRenderer.send('window:drag-move', { x, y }),
  dragEnd: () => ipcRenderer.send('window:drag-end'),
  getConfig: () => ipcRenderer.invoke('config:get') as Promise<AppConfig>,
  setConfig: (patch: Partial<AppConfig>) =>
    ipcRenderer.invoke('config:set', patch) as Promise<AppConfig>,
  log: (level, message) => ipcRenderer.send('renderer:log', level, message)
}

contextBridge.exposeInMainWorld('amadeus', api)
