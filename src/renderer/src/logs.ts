const api = window.amadeus

export {}

const fileEl = document.getElementById('file') as HTMLElement
const contentEl = document.getElementById('content') as HTMLPreElement
const autoEl = document.getElementById('auto') as HTMLInputElement
const refreshBtn = document.getElementById('refresh') as HTMLButtonElement
const openBtn = document.getElementById('open') as HTMLButtonElement

let timer: number | undefined

async function refresh(): Promise<void> {
  try {
    const tail = await api.logsTail(400)
    fileEl.textContent = tail.file.length > 0 ? tail.file : '（还没有日志）'
    fileEl.title = tail.file
    contentEl.textContent = tail.lines.join('\n')
    contentEl.scrollTop = contentEl.scrollHeight
  } catch (e) {
    contentEl.textContent = `读取日志失败：${String(e)}`
  }
}

function setupAuto(): void {
  if (timer !== undefined) {
    window.clearInterval(timer)
    timer = undefined
  }
  if (autoEl.checked) {
    timer = window.setInterval(() => void refresh(), 2000)
  }
}

autoEl.addEventListener('change', setupAuto)
refreshBtn.addEventListener('click', () => void refresh())
openBtn.addEventListener('click', () => api.openLogDir())

void refresh()
setupAuto()
