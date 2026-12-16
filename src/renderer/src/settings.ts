import type { SettingsView } from '../../shared/api'

const api = window.amadeus

export {}

const llmBase = document.getElementById('llm-base') as HTMLInputElement
const llmModel = document.getElementById('llm-model') as HTMLInputElement
const llmKey = document.getElementById('llm-key') as HTMLInputElement
const llmTemp = document.getElementById('llm-temp') as HTMLInputElement
const tempValue = document.getElementById('temp-value') as HTMLElement
const ttsProvider = document.getElementById('tts-provider') as HTMLSelectElement
const ttsModel = document.getElementById('tts-model') as HTMLInputElement
const ttsKey = document.getElementById('tts-key') as HTMLInputElement
const perf = document.getElementById('perf') as HTMLInputElement
const voiceState = document.getElementById('voice-state') as HTMLElement
const status = document.getElementById('status') as HTMLElement
const pathData = document.getElementById('path-data') as HTMLElement
const pathAssets = document.getElementById('path-assets') as HTMLElement
const btnPreview = document.getElementById('btn-preview') as HTMLButtonElement
const btnClearVoice = document.getElementById('btn-clear-voice') as HTMLButtonElement
const btnLogs = document.getElementById('btn-logs') as HTMLButtonElement
const btnExport = document.getElementById('btn-export') as HTMLButtonElement
const btnClearMemory = document.getElementById('btn-clear-memory') as HTMLButtonElement
const autoLaunch = document.getElementById('auto-launch') as HTMLInputElement
const closeToTray = document.getElementById('close-to-tray') as HTMLInputElement
const shortcutInput = document.getElementById('shortcut') as HTMLInputElement
const memoryInfo = document.getElementById('memory-info') as HTMLElement
const form = document.getElementById('form') as HTMLFormElement

function setStatus(text: string, kind: '' | 'ok' | 'error' = ''): void {
  status.textContent = text
  status.className = `status ${kind}`
}

function applyView(v: SettingsView): void {
  llmBase.value = v.llm.baseUrl
  llmModel.value = v.llm.model
  llmKey.value = ''
  llmKey.placeholder = v.llm.hasKey ? '已配置（留空不修改）' : '未配置'
  llmTemp.value = String(v.llm.temperature)
  tempValue.textContent = v.llm.temperature.toFixed(1)

  ttsProvider.value = v.tts.provider
  ttsModel.value = v.tts.model
  ttsKey.value = ''
  ttsKey.placeholder = v.tts.hasKey ? '已配置（留空不修改）' : '未配置'

  perf.checked = v.debug.perf
  voiceState.textContent =
    v.tts.provider === 'local'
      ? '本地模型：amadeus2-e12 + amadeus2_e8（自动启动侧车，首次加载约十几秒）'
      : v.tts.voiceSet
        ? '音色：已克隆'
        : '音色：未克隆（首次朗读会自动上传参考音频）'

  // 主进程可能是旧版本（没重启），这里给默认值，避免整页报错
  const behavior = v.behavior ?? {
    autoLaunch: false,
    closeToTray: true,
    globalShortcut: ''
  }
  autoLaunch.checked = behavior.autoLaunch === true
  closeToTray.checked = behavior.closeToTray !== false
  shortcutInput.value = behavior.globalShortcut ?? ''

  const memory = v.memory ?? { facts: [], turns: 0, summary: '' }
  const facts = Array.isArray(memory.facts) ? memory.facts.length : 0
  const summary = memory.summary && memory.summary.length > 0 ? ` · ${memory.summary}` : ''
  memoryInfo.textContent = `记忆：${facts} 条长期事实 · ${memory.turns ?? 0} 轮对话${summary}`

  pathData.textContent = v.paths?.data ?? ''
  pathAssets.textContent = v.paths?.assets ?? ''

  if (v.behavior === undefined) {
    setStatus('主进程仍是旧版本，请从托盘「退出」后重新启动，设置项才会完整生效', 'error')
  }
}

async function load(): Promise<void> {
  try {
    applyView(await api.settingsGet())
    setStatus('')
  } catch (e) {
    setStatus(`读取配置失败：${String(e)}`, 'error')
  }
}

llmTemp.addEventListener('input', () => {
  tempValue.textContent = Number(llmTemp.value).toFixed(1)
})

form.addEventListener('submit', async (e) => {
  e.preventDefault()
  setStatus('保存中…')
  try {
    const view = await api.settingsSave({
      llm: {
        baseUrl: llmBase.value,
        model: llmModel.value,
        temperature: Number(llmTemp.value),
        ...(llmKey.value.trim().length > 0 ? { apiKey: llmKey.value.trim() } : {})
      },
      tts: {
        provider: ttsProvider.value as SettingsView['tts']['provider'],
        model: ttsModel.value,
        ...(ttsKey.value.trim().length > 0 ? { apiKey: ttsKey.value.trim() } : {})
      },
      debug: { perf: perf.checked },
      behavior: {
        autoLaunch: autoLaunch.checked,
        closeToTray: closeToTray.checked,
        globalShortcut: shortcutInput.value.trim()
      }
    })
    applyView(view)
    setStatus('已保存', 'ok')
  } catch (e) {
    setStatus(`保存失败：${String(e)}`, 'error')
  }
})

btnPreview.addEventListener('click', async () => {
  btnPreview.disabled = true
  setStatus('正在合成试听…（首次会先克隆音色，可能要几秒）')
  try {
    const r = await api.settingsPreview()
    if (!r.ok || !r.data) {
      setStatus(`试听失败：${r.message ?? '未知错误'}`, 'error')
      return
    }
    const audio = new Audio(`data:${r.mime ?? 'audio/mpeg'};base64,${r.data}`)
    await audio.play()
    setStatus('试听播放中', 'ok')
    await load()
  } catch (e) {
    setStatus(`试听失败：${String(e)}`, 'error')
  } finally {
    btnPreview.disabled = false
  }
})

btnClearVoice.addEventListener('click', async () => {
  setStatus('正在清除已克隆音色…')
  try {
    const view = await api.settingsSave({ tts: { clearVoice: true } })
    applyView(view)
    setStatus('已清除，下次朗读会重新克隆', 'ok')
  } catch (e) {
    setStatus(`清除失败：${String(e)}`, 'error')
  }
})

document.getElementById('btn-open-data')?.addEventListener('click', () => api.openDataDir())
document.getElementById('btn-open-logs')?.addEventListener('click', () => api.openLogDir())

btnLogs.addEventListener('click', () => api.openLogsWindow())

btnExport.addEventListener('click', async () => {
  setStatus('正在导出…')
  try {
    const file = await api.exportChat()
    if (file === null) setStatus('已取消')
    else setStatus(`已导出：${file}`, 'ok')
  } catch (e) {
    setStatus(`导出失败：${String(e)}`, 'error')
  }
})

btnClearMemory.addEventListener('click', async () => {
  if (!window.confirm('清空长期记忆与对话历史？此操作不可撤销。')) return
  setStatus('正在清空…')
  try {
    await api.memoryClear()
    await load()
    setStatus('记忆已清空', 'ok')
  } catch (e) {
    setStatus(`清空失败：${String(e)}`, 'error')
  }
})

void load()
