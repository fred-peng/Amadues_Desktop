# 训练进度看板（GPT-SoVITS 微调用）

一个单文件 Node 看板：读训练日志，在浏览器里实时显示 epoch / 步数 / 百分比 / 剩余时间 / 已产出权重。
2026-12-14 为 Kurisu 语音微调（E:\deepseek\AmadeusTTS）写的，记录在这里备以后复用。

![看板](board-preview.png)

## 怎么用

```bash
# 1) 起看板（默认 9880 端口，读 E:/deepseek/AmadeusTTS/logs/train-s2.log）
node train/progress-board.mjs

# 2) 用包装器启训练（它会同时把输出写进日志，供看板读取）
node train/run-train.mjs GPT_SoVITS/s2_train.py configs/s2-v2-amadeus.json logs/train-s2.log

# 3) 浏览器打开
http://127.0.0.1:9880
```

环境变量（都有默认值，指向当前这台机器的目录）：

| 变量 | 默认 | 说明 |
|---|---|---|
| `AMADEUS_TTS_ROOT` | `E:/deepseek/AmadeusTTS` | 训练目录 |
| `BOARD_PORT` | `9880` | 看板端口 |
| `BOARD_TOTAL_EPOCHS` | `8` | 总轮数（显示 `epoch n / N`） |
| `BOARD_LOG` | `<ROOT>/logs/train-s2.log` | 要监听的日志 |
| `BOARD_WEIGHT_DIRS` | `SoVITS_weights_v2,GPT_weights_v2` | 权重目录（相对 `GPT-SoVITS/`） |
| `BOARD_S1_JSON` | 空 | s1 的进度 JSON（由 `s1-status.py` 生成）；设置后看板用它算步数 |
| `BOARD_TOTAL_STEPS` | 0 | s1 总步数（配合 `BOARD_S1_JSON` 算百分比/ETA） |

换任务（s1、别的模型）只要改 `BOARD_LOG` / `BOARD_TOTAL_EPOCHS` / `BOARD_WEIGHT_DIRS`。

### 两个训练脚本的参数不一样

- `s2_train.py` 用 `--config`
- `s1_train.py` 用 `--config_file`（`-c`）

`run-train.mjs` 会按脚本名自动选，另外它会给子进程设 `hz=25hz`
（s1 的数据集读这个环境变量，不设也能跑，但显式写更稳）。

### 跑 GPT（s1）训练时

s1 用 PyTorch Lightning，**进度条只在真正的终端里渲染**；用管道写进日志文件时它不输出进度，
日志里只有开头的模型摘要，训练期间基本不动。所以看板改从 TensorBoard 事件读进度：

```bash
# 1) 事件监测：把 events 里的 epoch/total_loss_step 转成 JSON（可同时写进度日志、算步速/ETA）
python train/s1-status.py \
  E:/deepseek/AmadeusTTS/logs/amadeus2/logs_s1_v2 \
  E:/deepseek/AmadeusTTS/logs/s1-status.json \
  E:/deepseek/AmadeusTTS/logs/s1-progress.log 6804 12

# 2) 看板：多指两个环境变量
BOARD_LOG=E:/deepseek/AmadeusTTS/logs/train-s1-2.log \
BOARD_TOTAL_EPOCHS=12 \
BOARD_WEIGHT_DIRS=GPT_weights_v2 \
BOARD_S1_JSON=E:/deepseek/AmadeusTTS/logs/s1-status.json \
BOARD_TOTAL_STEPS=6804 \
node train/progress-board.mjs

# 3) 训练
node train/run-train.mjs GPT_SoVITS/s1_train.py \
  E:/deepseek/AmadeusTTS/configs/s1-v2-amadeus2.yaml \
  E:/deepseek/AmadeusTTS/logs/train-s1-2.log
```

- Lightning 每 50 步才写一次标量；看板用最近几个标量估步速并**外推当前步**，进度条才平滑
- `BOARD_TOTAL_STEPS` = 每轮批次数 × 总轮数（如 567 × 12 = 6804），用来算百分比和「剩余」
- 6GB 显卡实测：batch 8 → 约 5.9GB 后 OOM；batch 6 在重启时也会 OOM；**batch 4 + 12 轮约 12 分钟**跑完，
  显存仍约 5.9GB（占用主要是模型/优化器/碎片，不是激活值）
- `python train/s1-status.py` 的 `total_steps / total_epochs` 参数与看板保持一致

## 看板读什么

- **进度**：正则匹配 tqdm 的进度条 `7%|▋| 18/257 [00:11<02:35, 1.53it/s]`，取最后一条
- **epoch**：`Train Epoch: N`
- **崩溃**：日志尾部 4000 字符里出现 `Traceback` / `CUDA out of memory` / `FileNotFoundError` 就标红
- **权重**：直接 `readdir` 权重目录里已产出的 `.pth` / `.ckpt`
- **卡死**：日志超过 60 秒没更新，页面提示"日志 N 秒没更新"

只读日志最后 40k 字符，日志再大也不卡。

## 踩过的坑（重要）

1. **训练进程会独占锁日志。** 直接把 `p.stdout` 重定向到文件，Windows 上外部程序
   读这个文件会报 `EPERM/EACCES`，看板读不到进度。
   所以加了 `run-train.mjs`：它用 `appendFileSync` 每次打开-写-关，不长期持锁。
2. **`Get-Content -Wait` 也能看**，但当日志被独占时它一样卡住——所以必须用包装器。
3. **训练目录要提前建好。** `s2_train.py` 自己不会建 `logs_s2_v2/`，保存权重时会
   报 `FileNotFoundError`（我们第一次训练跑到第 4 轮就死在这里）。
   现在由训练前的准备步骤 `mkdir -p logs/<exp>/logs_s2_v2` 负责。

## 复用

它是按"进度条 + 行内状态"写的，换别的长任务只要日志里有类似进度条就能用；
如果任务输出不是 tqdm，改一下 `status()` 里的正则即可。

截图是看板本身的实拍（Electron 离屏渲染，900x720 @1.25x）。

---

# 本地 TTS 侧车（应用内使用）

第二轮微调（2295 条 / 姓名假名化）的效果已确认可用，应用默认改用**本地 GPT-SoVITS**。

## 组成

| 文件 | 位置 | 说明 |
|---|---|---|
| 侧车服务 | `E:\deepseek\AmadeusTTS\tools\tts-server.py`（源码 `train/tts-server.py`） | 常驻进程，加载模型后提供 HTTP 接口 |
| 应用侧 | `src/main/local-tts.ts` | 探测/拉起侧车、`POST /tts` 合成 |
| TTS 抽象 | `src/main/tts.ts` | `provider: 'local'`，与云端 `siliconflow`/`fish` 并列 |
| 设置 | `src/renderer/settings.html` | 提供方下拉增加「本地 GPT-SoVITS」 |

## 接口

```
GET  /health                    → {"ok":true,"gpt":"amadeus2-e12.ckpt","vits":"amadeus2_e8_s4472.pth","sr":32000}
POST /tts  {"text":"..."}        → audio/wav（32kHz / 16bit / 单声道）
```

模型加载约 4~5 秒；推理串行加锁。重量：

- GPT：`GPT_weights_v2/amadeus2-e12.ckpt`
- SoVITS：`SoVITS_weights_v2/amadeus2_e8_s4472.pth`
- 参考音频：`data/raw/001__game_ja_SGRE_kurisu_00604.wav`（4 秒，转写见脚本）
- 推理参数与 A/B 一致（`top_k=15`、`temperature=1`、`repetition_penalty=1.35`、固定 `seed=1234`）

## 应用怎么用

`provider: 'local'` 时：

1. 启动时探测 `http://127.0.0.1:9889/health`，不在就自动拉起侧车（`AMADEUS_TTS_HOME` 下的 Python 环境）
2. 所有句子仍先过 `normalizeSpeech`（`牧瀬紅莉栖 → まきせクリス` 等），再交给 TTS——**text 是假名化后的**
3. 侧车日志写到 `.data/logs/local-tts.log`；启动失败会报错并发 `speech:error`，**不静默降级到云端**
4. 应用退出时停掉自己拉起的侧车

**默认本地、云端可选**：设置里可随时切回「硅基流动（克隆音色）」。配置迁移 v3 会把旧配置的 `siliconflow` 自动切到 `local`。
环境变量：`AMADEUS_LOCAL_TTS_URL`、`AMADEUS_TTS_HOME`、`AMADEUS_TTS_PYTHON`、
`AMADEUS_GPT_WEIGHTS`、`AMADEUS_VITS_WEIGHTS`、`AMADEUS_TTS_REF_AUDIO`、`AMADEUS_TTS_REF_TEXT`。

## 已知代价

- **首句延迟 4~7 秒**（CPU 侧文本前端 + GPU 推理，不是流式），比云端慢
- 需要显卡：应用 + 侧车合计约 1.8 GB 显存，训练时 5.9 GB 的占用另算
- 模型不随应用打包，依赖 `E:\deepseek\AmadeusTTS` 目录

