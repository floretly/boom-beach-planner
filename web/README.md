# 海岛升级助手 · 网页版

单文件离线预览。用 Chrome 或 Edge 打开 `海岛升级助手.html` 即可。无需登录或连接原服务。此项目是基于提供的升级规划工具和存档开发的玩家辅助页面，不能操作游戏。

## 试用

### 查看升级所需资源

首页、推荐队列和下一项确认框按各自的目标等级展示花费。建筑显示所需的木材、石材、钢材，兵种和其他研究显示金币。为零的材料省略。点开项目可查看精确数量和完成时获得的经验。在「等级管理」里预览不同等级时，花费会随当前等级一起变化。已开工项目显示开工时的表列成本。

资源数量满一万时用「万」显示，不足一万保留原数。巨型加农炮从 7 级升至 8 级需木材 95万、石材 85万、钢材 37万，完成后获得 54 经验。资源取自原项目逐级表，未计活动折扣，游戏实际数值优先。资源仅供查看，不扣库存，也不影响排程顺序、省时券或存档格式。

### 加速规划

- 首页「进行中」的每张建筑卡片都在进度条下显示用券建议。还没填库存时按 100 张试算，点「填库存」换成真实张数。看到「暂不用券」即可继续等。建议用券时会显示张数和加速后的完工时间。在游戏用过后，点「确认使用」直接更新计时和后续安排。研究所不使用省时券。

- 打开「升级队列」，点「填写库存」录入实际券数和保留量，再保存。没填过时还可以直接点「预览 100 张」，查看不入账的示例。每张省时券抵 15 分钟，只给建筑使用。以后领到券，点「调整库存与目标」里的「新兑换」，输入新增数量再保存。
- 队列的黄色提示条展示用券时刻、建议张数和预计完工变化。同名建筑按编号区分，同一建筑的连续升级按目标等级区分。点「只看用券」筛选，点「全部」恢复。预计时间含计划中的加速，首页真实倒计时只在确认记录后改变。
- 先在游戏里实际加速，再点对应建筑下的「确认使用 X 张」，网页会扣除本机库存、缩短计时、重排后续项目与用券建议。张数不同可点「改张数」。尚未开工或未到可操作时间的建议不能直接扣券。若新的建议超出原设置的队列长度，会多显示相关项目及前置升级。
- 默认比较接下来 48 小时，支持 24、48、72 小时或直接指定北京时间。保存后固定本轮截止时间，截止后再次打开时按接下来的 48 小时试算。若只想用一部分券，可把余下的填在「保留不用」里。点「比较不同用券量的经验收益」并选择某行，可以看该档的详细分配。
- 默认不计钻石。打开「加入钻石计算」，填入余额、本轮预算及游戏里各在建或研究中项目直接完工的钻石报价。报价只在当前打开的页面内保留，刷新或修改对应计时后需重新填写，空白项目不参与钻石计算。队列里的钻石加速需再核价并记录。
- 「保存库存与截止时间」按可用量重新规划，不会改变计时。在试算中选择更省券的档位后，点「按此方案排队」会把余下的券计入保留数。倒计时归零后仍需手动确认完工。「加速记录」保留最近 20 笔，若对应项目的等级、计时和开工信息未变，可撤销最近一次误记。完成记录和加速记录分开处理，撤销网页记录不影响游戏。
- 在默认「作息优先」下，填好库存或试算后，助手会同时选择升级项目、工人、开工顺序和每项用券数。研究所单独排队，也遵守作息。先比较截止前可确认的总经验，同分时先省钻石，再省券。「不加速」会独立安排顺序。「原顺序」表示按原队列在相同预算下分配加速资源。切到「经验优先」等其他策略时，保留对应策略的工位顺序。
- 计划假定资源充足，能按时接续。建筑和研究分别最多向后试排 30 项。换序搜索从当前可解锁的等级开始，比较有限数量的升级组合、跨工人交接和用券量，并保留原顺序方案参与比较。不同存档、预算和截止时间不保证都能找到全局最优解。尚未兑换的券不会预支。
- 验证示例使用初始存档，从北京时间 2026 年 12 月 31 日 10:36 到 2027 年 1 月 2 日 10:36，双工人、23:00 至 09:00 休息。预计不加速 648 经验，100 张预算沿用原顺序 748 经验，重新安排后 761 经验，使用 99 张券、0 钻。开工时间和剩余计时变化会改变结果。

### 进度与作息

- 默认「作息优先」，按北京时间每天 23:00 至次日 09:00 休息。在首页点「作息优先」或「调整作息」，可修改时间，也可切回「经验优先」。后一模式按单项每小时经验排序，全天都可排开工。切换策略不会中断现有计时。首次读取未设置作息的旧版存档时启用新默认值，之后保留手动选择。
- 每个工人和研究所都可以跨夜施工。计划分别从建筑和研究可开工时起比较约 48 小时内的多步组合，权衡可确认的经验、休息时空闲的时长和临近睡前的操作。搜索保留一批较好的方案，无法保证全局最优。实际开工或确认时间变化会触发重新规划，未考虑资源是否充足。
- 队列表中的「预计完成」按游戏计时计算。休息期间完工的项目会列出起床时可接续的时间和空闲分钟数。首页有效经验按经验除以升级耗时与休息期间空闲时长之和计算。计时结束后仍请手动核对游戏进度。

- 点首页倒计时，可以修正天、小时和分钟或取消计时。点「标记完成」仅结算上一项。点「升级下一个」或「研究下一项」后核对推荐，也可用「换一个」选择同类其他项目。确认游戏中已经开始再点「完成并开始计时」，沿用该工位。底部提示支持 7 秒内快速撤销。超过 7 秒或重新打开网页，从「完成记录」找到对应条目，点「撤销」核对影响，再点「确认撤销」。保留最近 20 次手动确认。
- 撤销会恢复原等级、原完成时间和工位，并取消同时开始的下一项。已经到时的项目恢复成待确认。同一工位或项目有后续完工时，按从新到旧的顺序撤销。其他工位已确认的经验会重新计算。已手动修正的经验和等级以新值为准。
- 首次打开会读取旧版浏览器存档，之后使用新版独立存储。旧版完成记录没有保存原计时和经验差值，撤销后请在游戏中核对，并补录这些数值。卡片上的进度根据剩余时间和升级总时长估算。
- 在游戏内确认开工后，点空闲工位或从等级管理选择项目，记录开始。输入的时刻保存在本机，所有展示时间使用北京时间。关闭页面不会推送通知，再次打开后仍然保留待确认项目。时间到达只改变显示，不会释放工位、更新等级或计入经验。
- 点玩家名旁的铅笔编辑档案。填写升到下一级还差的经验后，建筑和研究按手动确认顺序结算。达到门槛后清空差值，请按游戏界面填写新一级需要的经验。
- 在等级管理里可按编号修改每一座建筑的等级，修正升级参数会影响同类建筑升到该级的时间与经验。
- 设置里可以导出、导入 JSON 和重置。浏览器对本地 HTML 的存储隔离方式可能不同，移动网页、清除浏览器数据或更换设备前请先导出备份。

## 数据

`seed.json` 是用户提供的 2026 年 12 月 31 日数据库快照，读取时已包含 WAL，保留 100 项、1 项修正和 3 个完成时间点，增加了工位编号和极冻先锋估算标志。极冻先锋的时间为估计，震爆地雷未录入。基础时间、经验与门槛沿用原项目 `catalog.ts`，没有重新核对国服数据。烟雾弹升至 6 级的经验为估值。HTML 与源码都含初始存档，请自行保管。

## 本地开发

使用 Node.js 22 和 Bun 1.3。解压后进入源码目录运行以下命令。

```sh
npm ci --ignore-scripts
bun test
node node_modules/typescript/bin/tsc --noEmit
bun run build
```

结果写入 `dist/海岛升级助手.html`。可选的浏览器验证需要本机 Chrome，在构建后运行 `node check-flow.mjs`、`node check-boost.mjs` 和 `node check-queue-boost.mjs`。源码中的浏览器测试固定为 2026 年 12 月 31 日，用独立浏览器上下文模拟时间。

`joint.ts` 按建筑的连续等级组合生成候选，再审核工人分配、前后级依赖、夜间可操作时间和整数张省时券。`zeroBoost.ts` 补充双工人不用券时的候选。`jointTail.ts` 保留选中方案并续排窗口外项目。`jointReplay.test.ts` 模拟两轮完整开工、用券、确认和重排。

`queuePlan.ts` 把建议投影到升级队列，重新计算各工位的可用时间、累计经验和升级时刻。`queueBoost.tsx` 显示每项建议，只有实际计时中的项目可以从对应行扣券。

`boost.ts` 用动态规划计算每个工位在不同用券量下最快可确认的时间，再合并可完成的任务集合。`boostWallet.ts` 处理库存、加速和单次撤销。`boostPlanner.tsx` 和 `boostRecord.tsx` 提供试算、记账与记录界面。

`engine.ts` 负责并发队列与结算。`sleep.ts` 计算可操作时间，按未来 48 小时的经验收益与空闲代价筛选任务组合。`handoff.ts` 负责确认完工和接续开工。`rollback.ts` 计算撤销范围及经验变更。`storage.ts` 负责验证本地数据和备份。`main.tsx`、`views.tsx`、`tasks.tsx`、`preferences.tsx` 和 `shared.tsx` 构成 React 界面。打包时用 Bun 内联脚本、样式、WebP 和开源库许可。

## 配图

建筑使用 [Beachapedia 图鉴中的游戏配图](buildings/README.md)。本工具为非官方玩家攻略，未获 Supercell 认可，游戏配图版权归 Supercell 所有。详见 [Supercell 玩家内容政策](https://supercell.com/en/fan-content-policy/)。

`building-images.json` 按建筑和起始等级索引本地配图。工人卡与升级队列显示目标等级的外观，等级管理显示当前等级的外观。缺少某一等级的图片时沿用同类建筑配图。网页构建后执行 `node check-buildings.mjs` 可离线检验图片解码、队列、等级编辑和窄屏显示。

`research-images.json` 按研究项目的固定编号匹配 [兵种、战舰能力和地雷配图](research/README.md)，不同等级使用同一图标。可在构建后执行 `node check-research.mjs` 验证全部 23 项的离线显示。建筑和研究配图均内嵌到单文件网页。

以下两张项目配图由内置 imagegen 生成，已转为 WebP。新版页面只在首页使用 island.webp。原型使用过的 sprites.webp 不再打包。

### island.webp

Create an ORIGINAL premium mobile strategy videogame landscape illustration as a superwide 3.8:1 panoramic scenic header, in vivid sunny 3D painterly cartoon style. No text, no numbers, no UI, no border. Composition: a beautiful miniature tropical military outpost on an island, placed entirely on the RIGHT HALF, CENTERED at x=72%, occupying x=48% to x=96%. Creamy sand, emerald grassy hills, palm trees, terraced cliffs, a charming chunky cream and blue headquarters with distinctive BLUE ridged roof and tall mast with a small vivid orange flag, one little wooden watchtower and wooden dock reaching into clear turquoise shallow water. A tiny white and blue patrol craft at a wooden dock. White surf, sunlight, elegant colorful planes of light and deep shadow, polished stylized AAA mobile strategy game concept art. Blue ocean with painterly wavelets across the bottom, a few small distant desaturated blue islands, azure sky with soft puffy white clouds above. Camera just above sea level so island presents as a horizontal scene, the base is the main focus. LEFT 45% of entire image is EMPTY space uninterrupted rich saturated mid blue sky blending into blue seawater, minimal details and NO close land in that area (room for large white text added later). MOST IMPORTANT: Keep building and palm crowns and shore close to central horizontal band at vertical center, leave EXTRA SKY on top and EXTRA WATER on bottom so the artwork can be cropped to a very wide thin banner. No dark vignette. No characters.

### sprites.webp

A sprite sheet of SIX original beautifully stylized 3D miniature object icons for a polished tropical strategy game companion app. Equally spaced 3-column x 2-row grid on an entirely transparent 3:2 canvas. Each object centers in its own identical square cell and has clean transparent padding all around, never touching the cell boundary, each filling 77% of its square. Objects are crisp, very bold simple readable forms, chunky volumes, slightly exaggerated toy proportions, warm sunlight reflected on hard surfaces, smooth bevels, painted cartoon render with selective dark blue edge accents. All isolated, no background panels, no frames, no terrain tiles, no portraits or people. Top row from left to right: 1) short single gunmetal gray cannon barrel with cobalt blue bands pointing diagonally left and slightly up, mounted on orange wood plank base with bolts. 2) larger HEAVY chunky graphite gray cannon with red metal armored side plates and yellow hazard stripes, broad metallic barrel facing upper left on a solid concrete plinth. 3) a single icy blue futuristic freezing blaster backpack, frosted cylindrical glowing cyan tank with a gray nozzle and chunky silver casing plus snowflake emblem on front. Bottom row from left to right: 4) wooden lookout sniper tower made of crossed timber, tiny bright blue shaded pitched roof and ladder. 5) olive green round mechanical naval landmine with red pressure button, brass studs. 6) red and yellow wooden shipping crate with blue band and golden star on front. Do NOT add any lettering, shadows outside the icons or scenery. Optically centered grid at x=16.67%,50%,83.33%; y=25%,75%. All six icons have distinct silhouettes and are fully separated.

