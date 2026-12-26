# 架构与速查（chaoxing-study-auto）

## 数据流

```
config/courses.json
      │  survey2.mjs  (逐课程: stucoursemiddle → 点「章节」→ studentcourse 页)
      ▼
work/survey2.json   [{name,id,clazzid,cpi, done,total, nodes:[{kid,text,pending}]}]
      │  census.mjs  (fetch knowledge/cards?knowledgeid=kid&num=0..pending-1)
      ▼
work/census.json    { "<课程名>": { id, clazzid, cpi, nodes: { "<kid>": {text,pending,types:"insertvideo,insertdoc,..."} } } }
      │
      ├─ runner.mjs   → 文档 + 视频   (work/runner.log)
      ├─ quizrun.mjs  → 测验 auto 提交 (work/quiz.log)
      └─ continue.mjs → runner 结束后重新 survey2 → 若 pending>0 再 spawn runner（≤6 轮，work/continue.log）
```

环境变量：`CX_WORK` = 工作目录（默认 `<skill>/work`）；`CDP_PORT`（cdp.mjs 用，默认 9222）。

## 关键页面 / 接口

### 1) 课程入口与目录

- 入口：`https://mooc1-1.chaoxing.com/mooc-ans/visit/stucoursemiddle?courseid=<id>&clazzid=<clazzid>&vc=1&cpi=<cpi>&ismooc2=1&v=2`
- 有的课程默认落在「任务」页：点顶部 `li` 文本为「章节」的导航（`li.click()`；它的 `.nav_content` 再点一次也行）
- 章节 iframe：`iframe[src*="studentcourse"]` → `https://mooc2-ans.chaoxing.com/mooc2-ans/mycourse/studentcourse?...`
- 该页 DOM：
  - `.chapter_item[id^="cur"]`：`id = cur<knowledgeid>`，`title=节点名`，`onclick="toOld('<cid>','<kid>','<clazzid>',0)"`
  - 内部 `input.knowledgeJobCount` 的 `value` = 该节点待完成任务点数
  - 页头「已完成任务点: X/Y」= done/total
- `toOld(cid, kid, clazzid, 0)`（该页主世界）→ `top.location = https://mooc1.chaoxing.com/mycourse/transfer?moocId=&clazzid=&linkTime=&ut=s&refer=<enc(studentstudy?...&enc=<enc>&cpi=<cpi>&mooc2=1...)>` → 落到 `学生学**生**页面`（studentstudy）

### 2) studentstudy（学生学习页面）

- URL：`https://mooc1.chaoxing.com/mycourse/studentstudy?chapterId=<kid>&courseId=&clazzid=&cpi=&enc=&mooc2=1&hidetype=0&fanyaVersion=0`
- 侧栏：`.posCatalog_select` → `.posCatalog_name`（`onclick="getTeacherAjax('<cid>','<clazz>','<kid>')"`）；其父 li 的 `input.jobUnfinishCount.value` = 待办数
- 顶部标签：`.prev_ul li`（onclick `changeDisplayContent(i, N, kid, cid, clazzid, '')`，i 从 1）
- 内容 iframe：`#iframe`（name=iframe）→ `https://mooc1.chaoxing.com/mooc-ans/knowledge/cards?clazzid=&courseid=&knowledgeid=<kid>&num=0&ut=s&cpi=&v=2025-0424-1038-3&mooc2=1&isMicroCourse=false&editorPreview=0`
- 在 `#iframe` 里有一层模块 iframe：`/ananas/modules/<type>/index.html?...`；卡片容器 `.ans-attach-ct`（带 `.ans-job-finished` = 任务点已完成；`.ans-job-icon` 的 aria-label=「任务点未完成/已完成」）

### 3) 模块类型（census 用 `module="..."` 属性，页面里 iframe 的 src 由 JS 填入）

| module 属性 | 模块 | 处理 |
|---|---|---|
| `insertvideo` | `/ananas/modules/video/index.html` | 播放：`videojs.getPlayers()` 取唯一 player → `playbackRate(2); play()`；等 `ended`/`currentTime≥duration-1`，或容器 `.ans-job-finished` |
| `insertdoc` | `/ananas/modules/pdf/index.html` 或 ppt | 主世界执行 `finishJob()` → `/mooc-ans/job/document?...` → 容器 `.ans-job-finished` |
| `work` | `/ananas/modules/work/index.html` → `.../mooc-ans/work/doHomeWorkNew?...` | 测验（见下） |
| 其他/空 | — | 日志 `no module frame found`（通常是「多出来的 tab」或该节点无内容） |

### 4) 测验页（doHomeWorkNew）

- 题块 `.TiMu`；选项 `li[onclick*="addChoice"]`（`qtype`：0=单选，1=多选，3=判断）；选项字母在 `span.num_option[data]`
- 作答：`li.click()` 会 toggle 选中（addChoice）
- 提交：`.btnSubmit`.click() → 弹 `#confirmSubWin` → 点其中 `a.bluebtn`（onclick=`submitCheckTimes()`）
- 提交后 frame URL 变成 `.../mooc-ans/work/selectWorkQuestionYiPiYue?...`（结果页，文本有「已完成 ... 本次成绩N分」）
- 若进节点后没有 work frame：节点可能有多个 tab（如 文档+测验），需要点 `.prev_ul li` 逐个切

### 5) 视频模块内部

- `videojs.getPlayers()` → `{video: player}`；`p.playbackRate(2)`、`p.play()`、`p.currentTime()`、`p.duration()`
- 该模块允许的倍速：0.75/1/1.25/1.5/2
- 完成条件文案：观看时长需 ≥ 总时长的 90%（未完成任务点前不可拖拽）
- 播完（或达标）时页面发出 `ed_complete` → 卡容器加 `.ans-job-finished`

## 依赖的 DOM 文案/类名（改版时最容易变的地方）

- `.posCatalog_select` / `.posCatalog_name` / `input.jobUnfinishCount`
- `.chapter_item` / `input.knowledgeJobCount` / `toOld(...)` / `getTeacherAjax(...)` / `changeDisplayContent(...)`
- `.prev_ul li`、`#iframe`、`knowledge/cards`
- `.ans-job-finished`、`.TiMu`、`.btnSubmit`、`#confirmSubWin`、`submitCheckTimes`
- `videojs`（全局）

## 状态语义

- survey2 `.pending` / runner 侧栏 `jobUnfinishCount`：该节点「未完成任务点数」
- 一个节点有 N 个 tab（`.prev_ul li` 数），pending 数可能 > tab 数（多出来的点在页面上找不到对应 tab → 跑不掉）
- 每完成一个点，pending 减 1（sidebar 的 `jobUnfinishCount` 会随页面刷新/重读而变化）
