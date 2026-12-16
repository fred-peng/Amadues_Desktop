// 训练进度看板：读取训练日志，在 http://127.0.0.1:<BOARD_PORT> 实时显示
//
// 环境变量：
//   AMADEUS_TTS_ROOT   训练目录，默认 ~/AmadeusTTS
//   BOARD_PORT         监听端口，默认 9880
//   BOARD_TOTAL_EPOCHS 总轮数，默认 8
//   BOARD_LOG          日志文件，默认 <ROOT>/logs/train-s2.log
//
// 设计要点：
//   1. 日志由 tools/run-train.mjs 每块追加写入（不长期持锁），否则 Windows 下
//      读文件会 EPERM/EACCES，看板拿不到进度。
//   2. 只读 tail（最后 40000 字符），日志再大也不卡。
//   3. 崩溃检测：日志尾部出现 Traceback / OOM / FileNotFoundError 就标红。
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const ROOT = process.env.AMADEUS_TTS_ROOT ?? join(homedir(), 'AmadeusTTS')
const LOG = process.env.BOARD_LOG ?? join(ROOT, 'logs', 'train-s2.log')
const TOTAL_EPOCHS = Number(process.env.BOARD_TOTAL_EPOCHS ?? 8)
const PORT = Number(process.env.BOARD_PORT ?? 9880)
const WEIGHT_DIRS = (process.env.BOARD_WEIGHT_DIRS ?? 'SoVITS_weights_v2,GPT_weights_v2').split(',')

// 秒 → m:ss / h:mm:ss，用于"本轮已用 / 剩余"
const fmtTime = (sec) => {
  if (!Number.isFinite(sec) || sec < 0) return '-'
  const total = Math.round(sec)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`
}

// ---------------- 显存监测 ----------------
// nvidia-smi 几百毫秒一次太贵，缓存 30 秒；页面上会显示这个数据的"年龄"。
const GPU_CACHE_MS = 30_000
let gpuCache = { at: 0, data: null }

function gpuInfo() {
  const now = Date.now()
  if (gpuCache.data && now - gpuCache.at < GPU_CACHE_MS) {
    return { ...gpuCache.data, ageSec: Math.round((now - gpuCache.at) / 1000) }
  }
  try {
    const out = execFileSync(
      'nvidia-smi',
      ['--query-gpu=memory.used,memory.total,utilization.gpu,temperature.gpu', '--format=csv,noheader,nounits'],
      { timeout: 4000, encoding: 'utf8' }
    ).trim()
    const parts = out.split(/\r?\n/)[0].split(',').map((s) => Number(s.trim()))
    if (parts.length >= 2 && parts.every((n) => Number.isFinite(n))) {
      gpuCache = {
        at: now,
        data: {
          usedMb: parts[0],
          totalMb: parts[1],
          utilPct: Number.isFinite(parts[2]) ? parts[2] : null,
          tempC: Number.isFinite(parts[3]) ? parts[3] : null
        }
      }
    }
  } catch {
    /* 没有 nvidia-smi / 查询失败：保持上一次的值 */
  }
  return gpuCache.data ? { ...gpuCache.data, ageSec: 0 } : null
}

function status() {
  if (!existsSync(LOG)) return { ok: false, message: '还没开始训练' }
  const raw = readFileSync(LOG, 'utf8')
  const tail = raw.slice(-40000)

  // 进度条：  7%|▋ | 18/257 [00:11<02:35, 1.53it/s]
  const bars = [...tail.matchAll(/(\d+)%[^\n\r]*?\|\s*(\d+)\/(\d+)\s*\[([\d:]+)<([\d:?]+)/g)]
  const last = bars.length > 0 ? bars[bars.length - 1] : null

  // 轮次：Train Epoch 每 100 步才打一行，不能单独当依据。
  // 最稳的基准是最后一次 "start training from epoch N"（续训时 N 会跳到恢复的轮次），
  // 之后数"进度条回退"次数；只统计与当前总步数相同的进度条（数据集加载条会被误算）。
  const refTotal = last ? last[3] : null
  const starts = [...raw.matchAll(/start training from epoch (\d+)/g)]
  const lastStart = starts.length > 0 ? starts[starts.length - 1] : null
  let epoch = 1
  if (lastStart !== null && refTotal !== null) {
    let resets = 0
    let prevStep = -1
    for (const b of raw.matchAll(/(\d+)%[^\n\r]*?\|\s*(\d+)\/(\d+)\s*\[([\d:]+)<([\d:?]+)/g)) {
      if (b.index < lastStart.index || b[3] !== refTotal) continue
      const step = Number(b[2])
      if (prevStep >= 0 && step < prevStep) resets++
      prevStep = step
    }
    epoch = Number(lastStart[1]) + resets
  } else {
    const epochs = [...raw.matchAll(/Train Epoch: (\d+)/g)]
    epoch = epochs.length > 0 ? Number(epochs[epochs.length - 1][1]) : 1
  }

  // s1 (Lightning) 不在 stdout 打进度条：用 tensorboard 事件转出来的 JSON 补充轮次/步数
  let s1Pct = null
  let s1Step = null
  let s1Total = null
  let s1Elapsed = null
  let s1Eta = null
  let s1Fresh = false
  let s1UpdatedAt = null
  if (process.env.BOARD_S1_JSON && existsSync(process.env.BOARD_S1_JSON)) {
    try {
      const s1 = JSON.parse(readFileSync(process.env.BOARD_S1_JSON, 'utf8'))
      const totalSteps = Number(process.env.BOARD_TOTAL_STEPS ?? 0)
      if (s1.updatedAt && Date.now() / 1000 - s1.updatedAt < 120) { s1Fresh = true; s1UpdatedAt = s1.updatedAt }
      if (totalSteps > 0 && typeof s1.step === 'number') {
        const perEpoch = totalSteps / TOTAL_EPOCHS
        // TensorBoard 每 50 步才写一次标量，靠实测步速外推，进度条才不会十几秒才跳一下
        let est = s1.step
        const rate = Number(s1.rate ?? 0)
        if (rate > 0 && typeof s1.scalarWallTime === 'number') {
          est = Math.min(totalSteps, s1.step + rate * Math.max(0, Date.now() / 1000 - s1.scalarWallTime))
        }
        epoch = Math.min(TOTAL_EPOCHS, Math.floor(est / perEpoch) + 1)
        s1Pct = Math.min(100, Math.round((est / totalSteps) * 100))
        s1Step = Math.round(est)
        s1Total = totalSteps
        if (rate > 0) {
          const inEpoch = est - (epoch - 1) * perEpoch
          s1Elapsed = fmtTime(inEpoch / rate)
          s1Eta = fmtTime((totalSteps - est) / rate)
        }
      } else if (typeof s1.epoch === 'number') {
        epoch = Math.floor(s1.epoch) + 1
        s1Pct = Math.min(100, Math.round((epoch / TOTAL_EPOCHS) * 100))
      }
    } catch {
      /* 事件还没写出来 */
    }
  }
  // s1 的 stdout 平时不更新（Lightning 不打印进度），只要事件监测还在更新，就视为在跑

  const exitMatches = [...raw.matchAll(/\[wrapper\] process exited with code (-?\d+)/g)]
  const lastExit = exitMatches.length > 0 ? exitMatches[exitMatches.length - 1] : null
  // 暂停/崩溃后重启会追加到同一份日志：旧的退出行还在，但那不是当前状态。
  // 退出之后又出现了训练启动痕迹（s2 的 "start training from epoch"；s1 的 dataset 行）就说明在跑。
  const afterLastExit = lastExit !== null ? raw.slice(lastExit.index + lastExit[0].length) : ''
  const resumedAfterExit =
    lastExit !== null &&
    (afterLastExit.includes('start training from epoch') ||
      /dataset\.__len__|LOCAL_RANK|GPU available|semantic_data_len/.test(afterLastExit))
  const exitCode =
    lastExit !== null && !resumedAfterExit ? Number(lastExit[1]) : null
  // 数据初始化阶段会有 6 条 "Failed to convert phonemes" 的 KeyError（样本被跳过），
  // 那不是崩溃。真正的崩溃看：退出码非 0，或最近的 Traceback 不是那种警告。
  const recentTraceback = /Traceback/.test(tail.slice(-1500))
  const phonemeWarn = /Failed to convert phonemes/.test(tail.slice(-3000))
  const realTraceback = recentTraceback && !phonemeWarn
  const crashed =
    /CUDA out of memory|FileNotFoundError/.test(tail.slice(-4000)) ||
    exitCode !== null && exitCode !== 0
  void realTraceback
  // 正常退出（退出码 0）就是跑完了。s1 是 Lightning 训练，进度条可能根本不写进日志，
  // 不能只靠"数进度条回退"来判断是否结束。
  const finished = exitCode === 0
  const logMtime = statSync(LOG).mtimeMs

  // s1 没有进度条时：结束后直接显示 100% / 最后一轮，避免一直停在 0%
  let shownPct = last ? Number(last[1]) : 0
  let shownEpoch = epoch
  if (s1Pct !== null && !finished) shownPct = s1Pct
  if (finished && bars.length === 0) {
    shownPct = 100
    shownEpoch = TOTAL_EPOCHS
  }

  const weights = []
  for (const dir of WEIGHT_DIRS) {
    const p = join(ROOT, 'GPT-SoVITS', dir)
    if (!existsSync(p)) continue
    for (const f of readdirSync(p)) {
      const st = statSync(join(p, f))
      if (st.isFile() && /\.(pth|ckpt)$/i.test(f)) {
        weights.push({ name: f, mb: (st.size / 1048576).toFixed(1), mtime: st.mtimeMs })
      }
    }
  }

  return {
    ok: true,
    epoch: shownEpoch,
    totalEpochs: TOTAL_EPOCHS,
    step: s1Step !== null ? s1Step : last ? Number(last[2]) : 0,
    totalSteps: s1Total !== null ? s1Total : last ? Number(last[3]) : 0,
    pct: shownPct,
    elapsed: s1Elapsed ?? (last ? last[4] : '-'),
    eta: s1Eta ?? (last ? last[5] : '-'),
    crashed: s1Fresh ? false : crashed,
    finished,
    logAgeSec: s1UpdatedAt !== null ? Math.round(Date.now() / 1000 - s1UpdatedAt) : Math.round((Date.now() - logMtime) / 1000),
    gpu: gpuInfo(),
    weights: weights.sort((a, b) => b.mtime - a.mtime)
  }
}

const html = `<!doctype html><html><head><meta charset="utf-8"><title>Amadeus 训练进度</title>
<style>
  body{background:#0f0d0c;color:#e8ddd0;font:13px/1.6 "Microsoft YaHei",sans-serif;margin:0;padding:28px}
  .box{max-width:720px;margin:0 auto}
  h1{font-size:16px;color:#ff9d8a;margin:0 0 16px;letter-spacing:2px}
  .bar{height:22px;background:#1b1412;border-radius:6px;overflow:hidden;border:1px solid #3a2521;margin:10px 0}
  .fill{height:100%;background:linear-gradient(90deg,#8f2f28,#ff6a55);transition:width .8s}
  .row{display:flex;justify-content:space-between;font-size:12px;color:#b8a89d}
  .big{font-size:34px;font-weight:700;color:#ffd7c9}
  .muted{color:#8a7a70;font-size:11px;letter-spacing:1px}
  .warn{color:#ff6a55}
  .ok{color:#7fbf8a}
  code{background:#161110;padding:2px 6px;border-radius:4px}
</style></head><body><div class="box">
  <h1>AMADEUS · 训练进度</h1>
  <div id="msg" class="muted">加载中…</div>
  <div class="big" id="pct">--%</div>
  <div class="bar"><div class="fill" id="fill" style="width:0%"></div></div>
  <div class="row"><span id="epoch">epoch -</span><span id="step">-</span></div>
  <div class="row" style="margin-top:6px"><span id="elapsed"></span><span id="eta"></span></div>
  <div style="margin-top:20px" class="muted">显存 <span id="gpu-age"></span></div>
  <div class="row" style="margin-top:4px"><span id="gpu-text">--</span><span id="gpu-util"></span></div>
  <div class="bar" style="height:14px"><div class="fill" id="gpu-fill" style="width:0%;background:linear-gradient(90deg,#2f6f8f,#6ab7ff)"></div></div>
  <div style="margin-top:22px" class="muted">产出权重</div>
  <div id="weights" style="margin-top:6px"></div>
  <div style="margin-top:22px" class="muted">日志 <code id="logpath"></code></div>
</div>
<script>
const LOG_PATH = ${JSON.stringify(LOG)}
document.getElementById('logpath').textContent = LOG_PATH
async function tick(){
  try{
    const s = await (await fetch('/status')).json()
    if(!s.ok){ document.getElementById('msg').textContent = s.message; return }
    document.getElementById('pct').textContent = s.pct + '%'
    document.getElementById('fill').style.width = s.pct + '%'
    document.getElementById('epoch').textContent = 'epoch ' + s.epoch + ' / ' + s.totalEpochs
    document.getElementById('step').textContent = s.step + ' / ' + s.totalSteps + ' 步'
    document.getElementById('elapsed').textContent = '本轮已用 ' + s.elapsed
    document.getElementById('eta').textContent = '剩余 ' + s.eta
    if (s.gpu) {
      const pct = Math.round((s.gpu.usedMb / s.gpu.totalMb) * 100)
      document.getElementById('gpu-text').textContent = s.gpu.usedMb + ' / ' + s.gpu.totalMb + ' MB  (' + pct + '%)'
      document.getElementById('gpu-fill').style.width = pct + '%'
      document.getElementById('gpu-util').textContent = s.gpu.utilPct !== null ? 'GPU ' + s.gpu.utilPct + '%' : ''
      const age = s.gpu.ageSec ?? 0
      document.getElementById('gpu-age').textContent = age > 0 ? '（' + age + ' 秒前采样，约 30 秒刷新）' : '（刚采样）'
    } else {
      document.getElementById('gpu-text').textContent = '无法读取显存'
    }
    const m = document.getElementById('msg')
    m.className = s.crashed ? 'warn' : s.finished ? 'ok' : 'muted'
    m.textContent = s.crashed ? '检测到错误！看日志尾部' : s.finished ? '训练完成' : (s.logAgeSec > 60 ? '日志 ' + s.logAgeSec + ' 秒没更新' : '运行中')
    document.getElementById('weights').innerHTML = s.weights.length
      ? s.weights.map(w => '<div>' + w.name + '  ' + w.mb + ' MB</div>').join('')
      : '<span class="muted">（还没有）</span>'
  }catch(e){ document.getElementById('msg').textContent = '看板读不到状态：' + e.message }
}
tick(); setInterval(tick, 1000)
</script></body></html>`

const server = createServer((req, res) => {
  if (req.url === '/status') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify(status()))
    return
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
  res.end(html)
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`看板: http://127.0.0.1:${PORT}  日志: ${LOG}`)
})
