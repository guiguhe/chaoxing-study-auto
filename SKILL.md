---
name: chaoxing-study-auto
description: "学习通（超星）课程任务点自动完成：用 Edge 的 CDP 驱动已登录的网页，自动完成 学情调研/学习目标/学习内容 的文档与视频任务点，自动作答并提交 学习自测/章节测验，统计每门课待办、查漏补缺、后台续跑。当用户说「学习通」「超星」「刷课」「帮我完成课程任务点」「学习通进度」「把学习通的任务做了」时使用。"
whenToUse: "用户要在已登录的学习通里把各门课的「任务点」刷完（文档/PPT/视频/章节测验），或要查进度、查漏补缺。需要 Windows + Edge + Node 22+；要求课程的 courseid/clazzid/cpi 已填入 config/courses.json。"
metadata:
  version: "1.0"
  language: zh-CN
  outputs: "work/survey2.json（待办统计）+ work/census.json（卡片类型）+ work/runner.log / quiz.log / continue.log + 实际完成的课程任务"
  source: "2026-12-25 在学习通 PC 网页版（mooc1/mooc2-ans/i.chaoxing.com）上跑通的自动化：文档 finishJob、视频 2 倍速播放、测验 doHomeWorkNew 自动提交、survey→runner 守护循环。"
---

# 学习通课程任务点自动完成

## 〇、能做什么 / 不能保证什么

- **做**：把 `config/courses.json` 里课程的「任务点」——文档(学情调研/学习目标/学习内容)、视频、章节测验/学习自测——逐个完成，让「已完成任务点」计数清零。
- **不做**：考试作弊、逆/改学习通服务端、改成绩。
- **测验分数不保证**：测验题面在学习通网页里是 `font-cxsecret` 字体加密的，脚本按选项长度启发式作答并提交（任务点会变「已完成」，分数一般 20–60 分，部分课程允许重做）。在意分数就自己重做。
- **视频必须真实播放**：平台要求观看 ≥90% 总时长、未完成任务点时不可拖拽；脚本用播放器自带 2 倍速（`playbackRate(2)`）真实播完。慢是正常的。

## 一、前置条件

1. **Windows + Edge + Node 22+**（用到 `node:sqlite`、全局 `WebSocket`/`fetch`）。Node 命令在 PATH 里（`node -v` 能跑）。
2. **Edge 已登录学习通**（`https://i.chaoxing.com/base` 能看到「我学的课」）。登录 cookie 是持久化的（`_uid/vc3/uf` 等到次年才过期），重启 Edge 不会掉登录。
3. **Edge 必须以 CDP + 反降速参数启动**（否则自动化连不上，或被后台降速）。用 `scripts/start-runner.cmd` 里的那行，或手动：

```
msedge.exe --remote-debugging-port=9222 --remote-allow-origins=* --no-first-run ^
  --disable-backgrounding-occluded-windows --disable-renderer-backgrounding ^
  --disable-background-timer-throttling ^
  --disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling ^
  --user-data-dir="%LOCALAPPDATA%\Microsoft\Edge\User Data" --profile-directory=Default ^
  https://i.chaoxing.com/base
```

4. **课程清单** `config/courses.json`：每门课一行 `{name, id, clazzid, cpi}`。取自「我学的课」里每门课链接
   `.../mooc-ans/visit/stucoursemiddle?courseid=<id>&clazzid=<clazzid>&cpi=<cpi>...`
   换学期/换课只需改这个文件。
5. **工作目录**：默认是 技能目录 的 `../work`（即 `~/.dsh/skills/chaoxing-study-auto/work`），可用环境变量 `CX_WORK` 改。

## 二、快速开始（命令行）

```powershell
cd ~\.dsh\skills\chaoxing-study-auto\scripts

node cdp.mjs targets          # 1) 看 9222 上连着的页面（确认学习通页面在）
node survey2.mjs              # 2) 统计各课待办 → work/survey2.json
node census.mjs               # 3) 统计每张卡片类型 → work/census.json
node runner.mjs               # 4) 跑文档+视频（可带课程名片段过滤）
node quizrun.mjs              # 5) 跑测验（自动作答提交）
node continue.mjs             # 6) 无人值守：等 runner 结束→重新统计→再跑，直到 pending=0
```

不想守终端就双击 `scripts/start-runner.cmd`（检查 9222 → 没有就拉起 Edge → 无 continue 进程就后台起 `continue.mjs`）。
停掉用 `scripts/stop-runner.cmd`。

**顺序含义**：`survey2` 只读页面 DOM（改 survey2.json）→ `census` 读 survey2.json 生成 census.json → `runner`/`quizrun` 读这两个 json → `continue` 循环执行 survey2→runner。
单独跑 `runner` 前先跑过 `survey2`+`census`。

## 三、脚本清单

| 文件 | 作用 |
|---|---|
| `scripts/cdp.mjs` | CDP 小工具：`targets` / `eval <target> <expr>` / `evalf`（iframe 隔离世界）/ `evalm`（iframe 主世界）/ `frames` / `nav` / `shot` |
| `scripts/survey2.mjs` | 遍历 courses.json：进 stu 页 → 点「章节」→ 进 studentcourse → 读全部 `.chapter_item` 的 `input.knowledgeJobCount`；写 survey2.json（含 已完成/总数、每个节点 pending） |
| `scripts/census.mjs` | 对 survey2.json 里每个 pending 节点，fetch `knowledge/cards?knowledgeid=N&num=0..pending-1`，按 `module="..."` 分类（insertvideo/insertdoc/work...）→ census.json |
| `scripts/runner.mjs` | 文档+视频执行器：openCourse → getTeacherAjax(kid) → 切 tab(changeDisplayContent) → 视频播放轮询 / 文档 finishJob / work 跳过。日志 work/runner.log |
| `scripts/quizrun.mjs` | 测验执行器：进节点（必要时切 tab 找 work frame）→ doHomeWorkNew 里点选项→提交→确认。日志 work/quiz.log |
| `scripts/continue.mjs` | 守护：runner 不在时跑 survey2，pending>0 就 spawn runner，最多 6 轮。日志 work/continue.log |
| `scripts/ocr.ps1` / `splitocr.ps1` | Windows OCR（zh-Hans-CN）读整页截图 / 切块 OCR（测验题面读取备用） |
| `scripts/quizshot.mjs` | 整页截图测验 iframe（供 splitocr 用） |
| `scripts/getfont.mjs` | 抽出 `font-cxsecret` 的 base64 TTF（研究字体加密用） |
| `scripts/start-runner.cmd` / `stop-runner.cmd` | 一键起/停 |
| `references/architecture.md` | DOM 选择器/接口/文案速查（改版时先改这里） |
| `references/troubleshooting.md` | 踩过的坑与对策 |

## 四、核心机制速查（改版先看这里）

- **侧栏 pending**（studentstudy 页）：`.posCatalog_select` → 里面 `.posCatalog_name` 的 `onclick="getTeacherAjax('<cid>','<clazz>','<kid>')"`；父级 li 里的 `input.jobUnfinishCount` 的 value 就是待办数
- **目录 pending**（studentcourse 页）：`.chapter_item`（id=`cur<kid>`，title=节点名，onclick=`toOld(cid,kid,clazzid,0)`）+ `input.knowledgeJobCount`
- **进节点**：`getTeacherAjax(courseid, clazzid, kid)`；内容在 `#iframe`（`knowledge/cards?...&knowledgeid=kid&num=0`）
- **多标签**：`.prev_ul li`，onclick=`changeDisplayContent(i, N, kid, cid, clazzid, '')`（i 从 1 起）；单节点也可能 1 个标签
- **文档**：模块 iframe（`ananas/modules/pdf/index.html` 或 ppt 等）主世界里调 `finishJob()` → `/mooc-ans/job/document?...` → 容器加 `.ans-job-finished`（pending 减 1）
- **视频**：`ananas/modules/video/index.html` → `videojs.getPlayers()` 里唯一 player；`p.playbackRate(2); p.play()`；`p.currentTime()` 到 `p.duration()`（或 `.ans-job-finished`）；播放中 10s 轮询，暂停就补 play
- **测验**：`ananas/modules/work/index.html` → iframe `.../mooc-ans/work/doHomeWorkNew?...`；题目 `.TiMu`，选项 `li[onclick*="addChoice"]`（`qtype`: 0 单选 / 1 多选 / 3 判断）；提交 `.btnSubmit`.click() → 确认框 `#confirmSubWin a.bluebtn` (submitCheckTimes)；交完 URL 变 `selectWorkQuestionYiPiYue`
- **课程入口**：`https://mooc1-1.chaoxing.com/mooc-ans/visit/stucoursemiddle?courseid=&clazzid=&cpi=&vc=1&ismooc2=1&v=2` → 点 li「章节」→ iframe `studentcourse`；在其主世界调 `toOld(cid,kid,clazzid,0)` → studentstudy 页（标题「学生学习页面」）
- **完成标记**：卡片容器带 `.ans-job-finished`（阅读 `knowledge/cards` iframe 里的 DOM）

## 五、坑与对策（完整版见 references/troubleshooting.md）

1. **窗口被遮挡/最小化 → 视频降速到 ~0.27x**：用上面的反降速启动参数（已实测最小化时 2x 满速）。窗口别关；关了用 start-runner.cmd 带参数重开（自己手开不带参数会复发）。
2. **会话丢了**：重启 Edge 只要带 `--user-data-dir`（默认用户资料）登录 cookie 就在；若真的掉登录，让用户扫码/验证码重登一次即可。
3. **中途页面被顶掉（iframe 全没了，弹出 i.mooc.chaoxing.com）**：runner 已自愈——侧栏读不到会 `openCourse` 重开该课程；节点不在侧栏里也重开。
4. **幽灵待办**：卡片全 `.ans-job-finished` 但 pending 不归零（例：形势与政策 3 个节点 7 个点）。survey/runner 会一直看到它们、每轮重试。需要人工看「任务」页或问老师（脚本层没法消）。
5. **测验低分**：启发式作答；讲解见上。部分测验有「重做 (剩余 N 次)」可手动重做。
6. **读取页面必须用 main world**：页面里的 JS 函数（getTeacherAjax/changeDisplayContent/videojs/finishJob/addChoice）在 `evalf`（隔离世界）里是看不到的，要用 `evalm`（主世界）。`evalf` 只适合读 DOM。

## 六、验证进度

- `work/runner.log`：`video done t=xxx/xxx`、`doc: finishJob called`、`playing a/b rate=2`（进度）；`== <课程>: queue done` 表示该课一轮跑完
- `work/continue.log`：每轮的 `total pending = N`（总待办）
- 页面侧栏：`node cdp.mjs eval studentstudy "document.querySelectorAll('.posCatalog_select').length"` 之类自查
- 「已完成任务点: X/Y」在 studentcourse 页（`survey2.json` 的 `done/total`）

7. **一卡多任务点**：一个 tab 的 knowledge/cards 里可能有多个 .ans-attach-ct（多个视频/文档）。runner 现在枚举全部附件逐个处理；模块窗口用 cards 帧主世界的 iframe.contentWindow 访问。
8. **最小化时冷视频起不来**：窗口保持未最小化（可移到屏幕外）让 visibilityState=visible。

