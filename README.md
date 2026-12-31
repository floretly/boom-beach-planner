# 海岛升级助手

个人使用的离线升级规划工具。支持浏览器和 Android，界面与计算逻辑在两端共用。应用不会连接游戏、读取游戏账户、自动消耗道具或代替玩家操作。请勿公开分发含个人存档的安装包。

## 安装和迁移

1. 在本仓库的 Releases 下载签名 APK，用 Android 8.0 或更新系统安装。请使用更新过的 Android 系统 WebView。
2. 在有最新进度的网页上打开「设置 → 导出备份」。把 JSON 文件传到手机，在 App 的「设置 → 导入备份」中检查档案后确认。首次启动使用示例快照，玩家昵称已替换，快照包含原存档的建筑等级和时间。
3. 如果已有 App 进度，导入前先导出备份。浏览器和手机不会自动同步。卸载、清除数据或换设备前请导出备份。升级使用同一签名直接覆盖安装。

在首页每张工人卡中查看本次是否用券和用量。先在游戏内使用，再在对应卡片确认。作息优先默认按北京时间 23:00 至次日 09:00 休息，48 小时比较不同升级安排的经验。研究所单独排队，省时券只给建筑。更多操作见 [网页版说明](web/README.md)。

## 构建

从 1.0.2 起，可在工人卡片和升级队列查看各级所需的木材、石材、钢材或金币，点开详情查看精确数额与经验奖励。价格读取逐级表，不影响规划。构建网页后，可在 web 目录执行 `node check-cost.mjs` 验证不同目标等级的显示。

需要 JDK 17、Android SDK 35、Build Tools 35.0.0、Node.js 22 和 Bun 1.3。设置 ANDROID_HOME 和 JAVA_HOME 后执行以下命令。

```sh
cd web
npm ci --ignore-scripts
bun test
node node_modules/typescript/bin/tsc --noEmit
bun run build
cd ../android
./gradlew :app:assembleDebug
```

Windows 使用 `gradlew.bat`。APK 位于 `android/app/build/outputs/apk/debug/`。网页输出为 `web/dist/海岛升级助手.html`。安卓构建时会自动重新打包网页并放入 APK，离线页面只使用本地资源。系统文件选择器处理备份，无网络权限和全盘存储权限。

正式构建使用 `:app:assembleRelease` 生成未签名 APK，再用 Android SDK 的 zipalign 和 apksigner 校验、签名。签名材料保留在本机，未写入仓库或工作流。发布新版本时递增 versionCode，并使用原签名。工作流 Verify signed Android release 只下载指定版本，按输入的 SHA-256 校验后在一次性模拟器中测试，不连接个人设备。

## 实现

应用复用 TypeScript 排程引擎和 React 界面。安卓层采用一个原生 Activity，固定本地 HTTPS 来源，只响应内置的 index.html。参考 [Android WebView 示例](https://github.com/android/views-widgets-samples/tree/main/WebView) 和 [Capacitor 的本地资源服务](https://github.com/ionic-team/capacitor/blob/main/android/capacitor/src/main/java/com/getcapacitor/WebViewLocalServer.java) 的设计。前者已归档，Apache-2.0 许可，后者为 MIT 许可。当前单文件页面通过限定地址直接读取内置资源，无需额外插件和本地监听端口。依赖许可随网页打包。

本工具与游戏发行方无关联。游戏参数基于原项目和用户修正数据。时间或等级不一致时，请先在「等级管理」中进行核对。
