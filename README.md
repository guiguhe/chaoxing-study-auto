# chaoxing-study-auto

**学习通（超星）课程任务点自动完成** —— 一个 [DSH](https://github.com) 技能包（SKILL.md + 脚本）。

用 Edge 的 CDP 驱动**已登录**的学习通网页，自动完成各门课的「任务点」：文档 / PPT（学情调研、学习目标、学习内容）、视频、章节测验 / 学习自测；统计每门课的待办数、查漏补缺、后台续跑。

> 仅供个人学习与研究使用。使用请遵守学习通平台规则。

## 能做什么

- **survey**：遍历课程清单，读出每门课「已完成任务点 X/Y」和每个节点的待办数
- **runner**：文档类调页面自带的 `finishJob()` 提交；视频类用播放器自带 2 倍速真实播放到完成；一个 tab 里有多个附件（多个视频/文档）也会逐个处理
- **quizrun**：章节测验/自测自动作答并提交（题面有字体加密，按选项长度启发式作答；**分数不保证**，任务点会变「已完成」）
- **continue**：守护循环，runner 结束后重新统计，还有待办就再跑，直到清零（最多 6 轮）

## 前置条件

1. Windows + Edge + **Node 22+**（用到全局 `WebSocket` / `fetch`）
2. Edge 已登录学习通（`https://i.chaoxing.com/base` 能看到「我学的课」）
3. Edge 必须以 CDP + 反降速参数启动（`scripts/start-runner.cmd` 已带）：

```
msedge.exe --remote-debugging-port=9222 --remote-allow-origins=* --no-first-run ^
  --disable-backgrounding-occluded-windows --disable-renderer-backgrounding ^
  --disable-background-timer-throttling ^
  --disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling ^
  --user-data-dir="%LOCALAPPDATA%\Microsoft\Edge\User Data" --profile-directory=Default ^
  https://i.chaoxing.com/base
```

4. 填 `config/courses.json`：每门课的 `name / id(clazzid/cpi)` 从「我学的课」→ 课程链接 `.../mooc-ans/visit/stucoursemiddle?courseid=<id>&clazzid=<clazzid>&cpi=<cpi>` 抄下来。
5. 工作目录默认是 `../work`（相对 `scripts/`），可用环境变量 `CX_WORK` 指定。

## 快速开始

```powershell
cd scripts
node cdp.mjs targets       # 看 9222 上是否有学习通页面
node survey2.mjs           # 统计各课待办 → ../work/survey2.json
node census.mjs            # 统计每张卡片类型 → ../work/census.json
node runner.mjs            # 跑文档 + 视频（可带课程名片段过滤）
node quizrun.mjs           # 跑测验（自动作答提交）
node continue.mjs          # 无人值守循环：survey → runner，直到 pending=0
```

或者直接双击 `scripts/start-runner.cmd`：检查 9222 → 没有就带参数起 Edge → 缺统计先 survey+census → 后台起 continue。
停：`scripts/stop-runner.cmd`。

## 目录结构

```
SKILL.md                     技能说明（机制速查 + 坑与对策）
README.md
LICENSE
config/courses.json          课程清单（示例占位，需自己填）
references/architecture.md   数据流 + 页面 DOM 选择器 / 接口速查
references/troubleshooting.md 踩坑记录（降速、多任务点、最小化冷启动、多终端告警…）
scripts/
  cdp.mjs                    CDP 工具（targets / eval / evalf / evalm / frames / nav / shot）
  survey2.mjs                各课待办统计
  census.mjs                 卡片模块类型（insertvideo / insertdoc / work …）
  runner.mjs                 文档 + 视频执行器
  quizrun.mjs                测验自动提交
  continue.mjs               守护循环
  quizshot.mjs / ocr.ps1 / splitocr.ps1 / getfont.mjs   测验题面截图/OCR/字体研究
  start-runner.cmd / stop-runner.cmd
  keep-visible.ps1          把被最小化的自动化 Edge 窗口恢复并移出屏幕（防止视频被暂停）
```

## 注意事项（详见 references/troubleshooting.md）

- **视频只能真实播放**：平台要求观看 ≥90% 时长；脚本用 2x 速播放，慢是正常的。
- **窗口最小化**时新视频起不来（`visibilityState=hidden`）：可以把窗口恢复后移到屏幕外。
- **一个 tab 多个任务点**：`knowledge/cards` 里可能有多个 `.ans-attach-ct`（多个视频/文档），runner 现在逐个处理。
- **别在另一终端同时登录学习通**，会弹「多终端登录」告警页。
- **测验低分**：启发式作答；部分测验可重做。
- 个别节点是「幽灵待办」（卡片都已完成但计数不归零），需要人工看任务页 / 问老师。

## License

MIT
