"""把 Lightning 的 tensorboard 事件转成一个 JSON，供进度看板读取（s1 的 stdout 没有进度条）。

用法: python s1-status.py <events_dir> <out_json> [progress_log] [total_steps] [total_epochs]
每 3 秒更新一次，内容:
  {"epoch": 5.0, "step": 449, "rate": 3.2, "scalarWallTime": 1797425410.9,
   "etaSec": 120, "epochElapsedSec": 15, "updatedAt": 1234567890}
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


def compute_rate(points):
    """用最近一小段时间的标量估计步速（步/秒）。标量默认每 50 步写一次。"""
    if len(points) < 2:
        return None
    recent = points[-8:]
    last = recent[-1]
    first = recent[0]
    dt = last.wall_time - first.wall_time
    ds = last.step - first.step
    if dt <= 0 or ds <= 0:
        # 回退：用最后两个点
        first, last = recent[-2], recent[-1]
        dt = last.wall_time - first.wall_time
        ds = last.step - first.step
    if dt <= 0 or ds <= 0:
        return None
    return ds / dt


while True:
    try:
        files = glob.glob(os.path.join(events_dir, "**", "events.out.tfevents*"), recursive=True)
        rate = None
        scalar_wall = None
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
                points = ea.Scalars("total_loss_step")
                last_step = int(points[-1].step)
                scalar_wall = float(points[-1].wall_time)
                rate = compute_rate(points)

        eta_sec = None
        epoch_elapsed = None
        if rate and total_steps and last_step is not None:
            eta_sec = max(0.0, (total_steps - last_step) / rate)
            per_epoch = total_steps / total_epochs if total_epochs else 0
            if per_epoch:
                epoch_elapsed = max(0.0, ((last_step % per_epoch) / rate))

        payload = {
            "epoch": last_epoch,
            "step": last_step,
            "rate": rate,
            "scalarWallTime": scalar_wall,
            "etaSec": eta_sec,
            "epochElapsedSec": epoch_elapsed,
            "updatedAt": int(time.time()),
        }
        tmp = out_path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(payload, f)
        os.replace(tmp, out_path)

        # 供 tail 看的逐行进度（step 变化就写一行）
        if progress_log and last_step is not None and last_step != last_logged_step:
            pct = (last_step / total_steps * 100) if total_steps else 0
            ep = int(last_epoch) + 1 if last_epoch is not None else 1
            line = (
                f"[{time.strftime('%H:%M:%S')}] epoch {ep}/{total_epochs or '?'}"
                f"  step {last_step}/{total_steps or '?'}  {pct:.1f}%"
                f"  {rate:.1f} 步/秒\n" if rate else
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
