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

换任务（s1、别的模型）只要改 `BOARD_LOG` / `BOARD_TOTAL_EPOCHS` / `BOARD_WEIGHT_DIRS`。

### 两个训练脚本的参数不一样

- `s2_train.py` 用 `--config`
- `s1_train.py` 用 `--config_file`（`-c`）

`run-train.mjs` 会按脚本名自动选，另外它会给子进程设 `hz=25hz`
（s1 的数据集读这个环境变量，不设也能跑，但显式写更稳）。

### 跑 GPT（s1）训练时

```bash
# 看板换成监听 s1 的日志 / 15 轮 / GPT 权重目录
BOARD_LOG=E:/deepseek/AmadeusTTS/logs/train-s1.log \
BOARD_TOTAL_EPOCHS=15 \
BOARD_WEIGHT_DIRS=GPT_weights_v2 \
node train/progress-board.mjs

node train/run-train.mjs GPT_SoVITS/s1_train.py \
  E:/deepseek/AmadeusTTS/configs/s1-v2-amadeus.yaml \
  E:/deepseek/AmadeusTTS/logs/train-s1.log
```

s1 的进度条是 Lightning 的格式（`Epoch 0:  42%|██▎| 108/258 [00:24<00:33]`），
已经用样本验证过看板的正则能匹配；轮次靠"进度条回退"识别，不依赖 Lightning 的 epoch 行。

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
