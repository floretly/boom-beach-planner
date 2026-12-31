# 海岛升级助手

支持浏览器和 Android 的离线升级规划工具，两端共用界面与计算逻辑。应用不会连接游戏、读取游戏账户、自动消耗道具或代替玩家操作。个人存档请保留在本机。

本工具为非官方玩家攻略，与 Supercell 无关联，未获其认可。游戏配图版权归 Supercell 所有。详见 [Supercell 玩家内容政策](https://supercell.com/en/fan-content-policy/)、[建筑图片来源](web/buildings/README.md) 和 [研究所图片来源](web/research/README.md)。

## 安装和迁移

1. 在本仓库的 Releases 下载签名 APK，用 Android 8.0 或更新系统安装。请使用更新过的 Android 系统 WebView。
2. 在有最新进度的网页上打开「设置 → 导出备份」。把 JSON 文件传到手机，在 App 的「设置 → 导入备份」中检查档案后确认。首次启动使用示例快照，玩家昵称已替换，快照包含原存档的建筑等级和时间。
3. 如果已有 App 进度，导入前先导出备份。浏览器和手机不会自动同步。卸载、清除数据或换设备前请导出备份。升级使用同一签名直接覆盖安装。

在首页每张工人卡中查看本次是否用券和用量。先在游戏内使用，再在对应卡片确认。作息优先默认按北京时间 23:00 至次日 09:00 休息，48 小时比较不同升级安排的经验。研究所单独排队，省时券只给建筑。更多操作见 [网页版说明](web/README.md)。

从 1.0.5 起，工人卡片和升级队列按目标等级选图，等级管理按当前等级选图。30 类建筑均有离线配图，部分等级共用该建筑的代表图。图片不影响等级、资源、经验或计时。

从 1.0.6 起，研究所的 13 个兵种、7 项战舰能力和 3 种地雷各有独立图标。等级管理、研究计时、升级队列和完成记录都可离线查看。每个研究项目的各等级共用同一张图。

1.0.7 校正了[研究所简体中文名称](web/research/README.md)。在等级管理中仍可用旧称或别名搜索，例如输入「冰妹」即可找到「极冻先锋」。原有存档无需转换。

1.0.8 核对了[所有 30 种建筑的名称](web/buildings/README.md)，修正了其中 5 种。等级管理中可继续按旧名搜索。输入「加农炮」只显示加农炮，输入「农炮」可同时查看加农炮和巨型加农炮。名称后可加编号，例如「加农炮 #4」。

## 应用更新

首次安装或从 1.0.2 及更早版本升级，请到 [GitHub 最新正式版](https://github.com/floretly/boom-beach-planner/releases/latest) 下载 APK，直接覆盖安装，保留原有进度。请勿先卸载。

从 1.0.3 起，打开或返回应用时会检查是否已到检查时间。应用在前台时，默认每 6 小时检查一次，失败后 15 分钟可自动重试。发现新版时首页显示提醒，可稍后再看。随时可以在「设置 → 检查更新」中手动检查或关闭自动检查。网络不可用时仍可离线规划。

点击「下载更新」后，应用会检查文件大小、SHA-256、包名、版本、系统兼容性和签名。按需在系统设置中允许此来源安装应用，返回后点「确认安装」，再按 Android 提示完成安装。也可从更新窗口打开 GitHub 下载。检查和下载只访问 GitHub，无需登录，不会上传游戏进度。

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

Windows 使用 `gradlew.bat`。APK 位于 `android/app/build/outputs/apk/debug/`。网页输出为 `web/dist/海岛升级助手.html`。安卓构建时会自动重新打包网页并放入 APK，离线页面只使用本地资源。系统文件选择器处理备份，无需全盘存储权限。网络及请求安装权限用于安卓原生更新功能。

## 发布新版

1. 递增 `android/app/build.gradle` 的 versionCode 和 versionName。例如从 1.0.3 升到 1.0.4 时，使用 5 和 1.0.4。正式构建使用 `:app:assembleRelease` 生成未签名 APK，再用 Android SDK 的 zipalign 和 apksigner 校验、用原密钥签名。签名材料保留在本机，不写入仓库或工作流。
2. 创建标签为 `v1.0.4` 的 GitHub Release，填写更新说明，上传 `IslandPlanner-1.0.4.apk`。先设为预发布，等待 GitHub 生成文件 SHA-256。通过工作流 Verify signed Android release 输入标签和 APK 的 SHA-256，即可在一次性模拟器中验证覆盖安装、档案保留及更新界面。
3. 验证后转为正式版并设为 Latest。只推送代码、创建标签或预发布不会触发更新提示。客户端只读取本仓库的最新正式版。

网页构建后在 web 目录运行 `node check-update.mjs` 可模拟检查、提示、下载和安装确认。原生版本比较及响应解析测试位于 `android/tests`，使用 JDK 和 org.json 运行。

## 实现

应用复用 TypeScript 排程引擎和 React 界面。安卓层采用一个原生 Activity，固定本地 HTTPS 来源，只响应内置的 index.html。参考 [Android WebView 示例](https://github.com/android/views-widgets-samples/tree/main/WebView) 和 [Capacitor 的本地资源服务](https://github.com/ionic-team/capacitor/blob/main/android/capacitor/src/main/java/com/getcapacitor/WebViewLocalServer.java) 的设计。前者已归档，Apache-2.0 许可，后者为 MIT 许可。当前单文件页面通过限定地址直接读取内置资源，无需额外插件和本地监听端口。依赖许可随网页打包。

本工具与游戏发行方无关联。游戏参数基于原项目和用户修正数据。时间或等级不一致时，请先在「等级管理」中进行核对。
