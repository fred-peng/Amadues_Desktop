"""把 Lightning 的 tensorboard 事件转成一个 JSON，供进度看板读取（s1 的 stdout 没有进度条）。

用法: python s1-status.py <events_dir> <out_json>
每 3 秒更新一次，内容: {"epoch": 5.0, "step": 449, "updatedAt": 1234567890}
"""
import glob
import json
import os
import sys
import time

events_dir = sys.argv[1]
out_path = sys.argv[2]
# 可选：进度日志（给 tail 用）与总步数
progress_log = sys.argv[3] if len(sys.argv) > 3 else None
total_steps = int(sys.argv[4]) if len(sys.argv) > 4 else 0
total_epochs = int(sys.argv[5]) if len(sys.argv) > 5 else 0

os.makedirs(os.path.dirname(out_path), exist_ok=True)

ea = None
current_file = None
last_epoch = None
last_step = None
last_logged_step = -1

while True:
    try:
        files = glob.glob(os.path.join(events_dir, "**", "events.out.tfevents*"), recursive=True)
        if files:
            newest = max(files, key=os.path.getmtime)
            if newest != current_file:
                from tensorboard.backend.event_processing.event_accumulator import EventAccumulator

                ea = EventAccumulator(newest)
                ea.Reload()
                current_file = newest
            else:
                ea.Reload()

            tags = ea.Tags().get("scalars", [])
            if "epoch" in tags:
                last_epoch = float(ea.Scalars("epoch")[-1].value)
            if "total_loss_step" in tags:
                last_step = int(ea.Scalars("total_loss_step")[-1].step)

        payload = {
            "epoch": last_epoch,
            "step": last_step,
            "updatedAt": int(time.time()),
        }
        tmp = out_path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(payload, f)
        os.replace(tmp, out_path)

        # 供 tail 看的逐行进度（step 变化超过 100 或每 30 秒写一行）
        if progress_log and last_step is not None and last_step != last_logged_step:
            pct = (last_step / total_steps * 100) if total_steps else 0
            ep = int(last_epoch) + 1 if last_epoch is not None else 1
            line = (
                f"[{time.strftime('%H:%M:%S')}] epoch {ep}/{total_epochs or '?'}"
                f"  step {last_step}/{total_steps or '?'}  {pct:.1f}%\n"
            )
            with open(progress_log, "a", encoding="utf-8") as f:
                f.write(line)
            last_logged_step = last_step
    except Exception as e:
        try:
            with open(out_path + ".err", "a", encoding="utf-8") as f:
                f.write(f"{time.time()} {e}\n")
        except Exception:
            pass
    time.sleep(3)
