"""Smoke-test a signed APK on a fresh, disposable Android emulator.

    python3 android/smoke.py path/to/app-release.apk
    python3 android/smoke.py planner.apk --previous-apk previous.apk --expected-version 1.0.8

The optional in-place upgrade only touches the older app installed by this run.
Validate both APK digests before running. Never approve an in-app installation.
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


def run(apk, previous_apk=None, previous_version="1.0.7", expected_version=None):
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

    def install_and_launch(path, version, *, replace=False):
        action = "In-place upgrade" if replace else "Fresh install"
        result = device("install", "-r" if replace else "-R", str(path), timeout=120)
        if "Success" not in result:
            raise RuntimeError(action + " failed: " + result[:300])
        if version:
            details = shell("dumpsys", "package", APP)
            reported = re.search(r"(?m)^\s*versionName=(\S+)", details)
            if not reported or reported.group(1) != version:
                raise RuntimeError(f"{action} did not install {APP} v{version}")
        launch = shell("am", "start", "-W", "-n", APP + "/.MainActivity")
        if "Status: ok" not in launch:
            raise RuntimeError("Activity launch failed: " + launch[:300])
        print("PASS " + action + " and launch " + (version or ""), flush=True)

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

    if previous_apk is not None:
        install_and_launch(previous_apk, previous_version)
        nodes = wait_for("Previous version rendered before upgrade", home)
        # Give this clean emulator a profile distinct from the bundled sample.
        tap(nodes, "设置")
        nodes = wait_for("Previous settings", lambda t: "规划策略" in t and "玩家档案" in t)
        tap(nodes, "玩家档案")
        nodes = wait_for("Previous profile", lambda t: "编辑玩家档案" in t and "保存" in t)
        tap(nodes, "海岛指挥官")
        # Let the emulator finish first-time keyboard initialization and resize.
        time.sleep(2)
        shell("input", "keyevent", "KEYCODE_MOVE_END")
        shell("input", "text", "Test42")
        wait_for("Edited test profile", lambda t: "Test42" in t)
        if "mInputShown=true" in shell("dumpsys", "input_method"):
            shell("input", "keyevent", "KEYCODE_BACK")
        nodes = wait_for("Profile form", lambda t: "编辑玩家档案" in t and "保存" in t)
        tap(nodes, "保存")
        wait_for("Saved profile in previous version", lambda t: home(t) and "Test42" in t)
        shell("am", "force-stop", APP)
    install_and_launch(apk, expected_version, replace=previous_apk is not None)
    nodes = wait_for("Home and planner controls", home)
    if previous_apk is not None:
        nodes = wait_for("Saved profile retained after upgrade", lambda t: home(t) and "Test42" in t)
    capture("home")
    tap(nodes, "加农炮 #4，调整时间或完成")
    wait_for("Building upgrade cost in the timer dialog", lambda t:
             all(s in t for s in ("管理进度", "木材", "石材", "钢材", "148万", "77万")))
    capture("cost")
    shell("input", "keyevent", "KEYCODE_BACK")
    wait_for("Back dismisses resource details", lambda t: home(t) and "管理进度" not in t)
    # The lab follows both workers and is below the first screen on a phone.
    width, height = map(int, re.findall(r"(\d+)x(\d+)", shell("wm", "size"))[-1])
    x = str(width // 2)
    shell("input", "swipe", x, str(height*3//4), x, str(height//3), "650")
    # The card is one accessibility button. Its cost has a separate node
    # in the dialog, where we check the exact amount below.
    nodes = wait_for("Research card visible", lambda t:
                     "极冻先锋，调整时间或完成" in t and "研究下一项" in t)
    capture("research-card")
    tap(nodes, "极冻先锋")
    wait_for("Research timer and cost", lambda t:
             all(s in t for s in ("管理进度", "极冻先锋", "金币", "760万")))
    capture("research")
    shell("input", "keyevent", "KEYCODE_BACK")
    wait_for("Back dismisses research details", lambda t: "极冻先锋" in t and "管理进度" not in t)
    shell("input", "swipe", x, str(height//5), x, str(height*9//10), "500")
    nodes = wait_for("Home after research review", home)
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
    nodes = wait_for("Back returns from queue to home", home)
    if expected_version is None:
        return

    # Keep the original offline UI smoke tests independent of GitHub availability.
    tap(nodes, "设置")
    nodes = wait_for("Manual update entry in settings", lambda text:
                     "规划策略" in text and "检查更新" in text)
    tap(nodes, "检查更新")
    version = re.compile(r"当前版本\s*v?" + re.escape(expected_version) + r"(?![\d.])")

    def update_dialog(text):
        return "应用更新" in text and version.search(text)

    wait_for("Application update dialog with installed version " + expected_version, update_dialog)
    outcomes = ("已是最新版本", "发现新版本", "检查更新失败")
    nodes = wait_for("Manual version check completed", lambda text:
                     update_dialog(text) and any(status in text for status in outcomes))
    capture("update")
    text = " ".join(label(node) for node in nodes)
    if "检查更新失败" in text:
        if any(word in text for word in ("频繁", "限流", "限制了请求", "限频", "额度", "请求过多", "429", "403")):
            reason = "GitHub request limit on the runner"
        elif any(word in text for word in ("网络", "连接", "超时", "离线", "无法访问")):
            reason = "Network unavailable or timed out"
        elif any(word in text for word in ("GitHub 暂时不可用", "暂时没有可查看的公开正式版本")):
            reason = "GitHub is temporarily unavailable or no public release is available"
        else:
            raise RuntimeError("Unexpected release metadata or client error. Check smoke-update.png.")
        print("::warning::" + reason + ". Check smoke-update.png for details.", flush=True)
    else:
        print("PASS Version check returned " + next(s for s in outcomes if s in text), flush=True)
    # Only dismiss the dialog. Never interact with a download or install prompt.
    shell("input", "keyevent", "KEYCODE_BACK")
    wait_for("Back dismisses update dialog", lambda text: home(text) and "应用更新" not in text)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path)
    parser.add_argument("--previous-apk", type=Path)
    parser.add_argument("--previous-version", default="1.0.7")
    parser.add_argument("--expected-version", help="Verify this installed version and check for updates.")
    args = parser.parse_args()
    for path in (args.apk, args.previous_apk):
        if path is not None and (not path.is_file() or path.suffix.lower() != ".apk"):
            parser.error("Specify a signed APK file.")
    for version in (args.expected_version, args.previous_version):
        if version is not None and not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version):
            parser.error("Versions must use a numeric MAJOR.MINOR.PATCH format.")
    if args.previous_apk is not None:
        if not args.expected_version or tuple(map(int, args.previous_version.split("."))) >= tuple(
                map(int, args.expected_version.split("."))):
            parser.error("The new APK must have a higher --expected-version than the previous APK.")
    try:
        run(args.apk.resolve(), args.previous_apk.resolve() if args.previous_apk else None,
            args.previous_version, args.expected_version)
    except (RuntimeError, OSError, subprocess.TimeoutExpired) as error:
        sys.exit("Smoke test failed: " + str(error))
