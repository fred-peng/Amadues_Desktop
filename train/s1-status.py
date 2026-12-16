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

os.makedirs(os.path.dirname(out_path), exist_ok=True)

ea = None
current_file = None
last_epoch = None
last_step = None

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
    except Exception as e:
        try:
            with open(out_path + ".err", "a", encoding="utf-8") as f:
                f.write(f"{time.time()} {e}\n")
        except Exception:
            pass
    time.sleep(3)
