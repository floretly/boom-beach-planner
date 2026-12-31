"""Smoke-test one signed APK on a fresh, disposable Android emulator.

    python3 android/smoke.py path/to/app-release.apk

No third-party modules, app-data resets, upgrades, or uninstall operations.
"""
import argparse
from pathlib import Path
import re
import subprocess
import sys
import time
import uuid
import xml.etree.ElementTree as ET


APP = "com.floretly.islandplanner"


def adb(*args, timeout=30):
    result = subprocess.run(
        ["adb", *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        encoding="utf-8", errors="replace", timeout=timeout, check=False,
    )
    if result.returncode:
        raise RuntimeError((result.stderr or result.stdout).strip()[:500])
    return result.stdout.strip()


def run(apk):
    devices = [row.split() for row in adb("devices").splitlines()[1:] if row.strip()]
    if len(devices) != 1 or len(devices[0]) < 2 or devices[0][1] != "device":
        raise RuntimeError("Connect exactly one clean emulator and no other devices.")
    serial = devices[0][0]
    if not re.fullmatch(r"emulator-[0-9]+", serial):
        raise RuntimeError("Refusing to use a non-emulator serial.")

    def device(*args, timeout=30):
        return adb("-s", serial, *args, timeout=timeout)

    def shell(*args):
        return device("shell", *args)

    if not any(shell("getprop", p) == "1" for p in ("ro.kernel.qemu", "ro.boot.qemu")):
        raise RuntimeError("The device did not identify itself as an emulator.")
    packages = shell("pm", "list", "packages", "-u").splitlines()
    if not any(line.startswith("package:") for line in packages) or "package:" + APP in packages:
        raise RuntimeError("Use a fresh emulator without an existing installation or retained data.")

    install = device("install", "-R", str(apk), timeout=120)
    if "Success" not in install:
        raise RuntimeError("Fresh install failed: " + install[:300])
    launch = shell("am", "start", "-W", "-n", APP + "/.MainActivity")
    if "Status: ok" not in launch:
        raise RuntimeError("Activity launch failed: " + launch[:300])
    print("PASS Fresh emulator install and launch", flush=True)

    def snapshot():
        # A unique path prevents stale XML from passing after an unsuccessful dump.
        path = "/data/local/tmp/island-" + uuid.uuid4().hex + ".xml"
        try:
            shell("uiautomator", "dump", path)
            tree = ET.fromstring(device("exec-out", "cat", path))
        finally:
            shell("rm", "-f", path)
        return [node for node in tree.iter("node") if node.get("package") == APP]

    def label(node):
        return " ".join(node.get(field, "") for field in ("text", "content-desc")).strip()

    def capture(stage):
        image = subprocess.check_output(["adb", "-s", serial, "exec-out", "screencap", "-p"], timeout=15)
        Path("smoke-" + stage + ".png").write_bytes(image)

    def wait_for(name, predicate):
        deadline = time.monotonic() + 60
        detail = "waiting for accessibility"
        while time.monotonic() < deadline:
            try:
                nodes = snapshot()
                text = " ".join(label(node) for node in nodes)
                if predicate(text):
                    print("PASS " + name, flush=True)
                    return nodes
                detail = "app nodes: %d, WebView: %s" % (
                    len(nodes), any("WebView" in n.get("class", "") for n in nodes))
            except (RuntimeError, ET.ParseError, subprocess.TimeoutExpired) as exc:
                detail = str(exc)[:300]
            time.sleep(1)
        capture("failed")
        Path("smoke.log").write_text(detail + "\n" + (text[:900] if 'text' in locals() else "") + "\n"
                + shell("logcat", "-b", "crash", "-d")[-4000:] + "\n"
                + shell("logcat", "-d", "-s", "chromium:E", "chromium:I")[-2500:], encoding="utf-8")
        raise RuntimeError("Timed out: " + name + " (" + detail + ")")

    def tap(nodes, name):
        matches = []
        for node in nodes:
            if node.get("enabled") != "true" or name not in label(node):
                continue
            coords = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
            if not coords:
                continue
            x1, y1, x2, y2 = map(int, coords.groups())
            if x2 > x1 and y2 > y1:
                matches.append((name != label(node), node.get("clickable") != "true",
                                (x2 - x1) * (y2 - y1), (x1 + x2) // 2, (y1 + y2) // 2))
        if not matches:
            raise RuntimeError("No visible control for " + name)
        _, _, _, x, y = min(matches)
        shell("input", "tap", str(x), str(y))

    def home(text):
        return all(s in text for s in ("海岛升级助手", "升级队列", "设置", "加速规划", "进行中")) \
            and "导入备份" not in text and "规划策略" not in text

    nodes = wait_for("Home and planner controls", home)
    capture("home")
    tap(nodes, "小加农炮")
    wait_for("Building upgrade cost in the timer dialog", lambda t:
             all(s in t for s in ("管理进度", "木材", "石材", "钢材", "1,480,000", "770,000")))
    capture("cost")
    shell("input", "keyevent", "KEYCODE_BACK")
    nodes = wait_for("Back dismisses resource details", lambda t: home(t) and "管理进度" not in t)
    tap(nodes, "设置")
    wait_for("Settings dialog", lambda t: "规划策略" in t and "导出备份" in t)
    capture("settings")
    shell("input", "keyevent", "KEYCODE_BACK")
    nodes = wait_for("Back dismisses settings, home still rendered", home)
    tap(nodes, "升级队列")
    wait_for("Upgrade queue", lambda t: "升级队列" in t and "建筑" in t
             and "研究所" in t and ("预览 100 张" in t or "填写库存" in t or "队列项目" in t))
    capture("queue")
    shell("input", "keyevent", "KEYCODE_BACK")
    wait_for("Back returns from queue to home", home)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path)
    args = parser.parse_args()
    if not args.apk.is_file() or args.apk.suffix.lower() != ".apk":
        parser.error("Specify the signed release APK file.")
    try:
        run(args.apk.resolve())
    except (RuntimeError, OSError, subprocess.TimeoutExpired) as error:
        sys.exit("Smoke test failed: " + str(error))
