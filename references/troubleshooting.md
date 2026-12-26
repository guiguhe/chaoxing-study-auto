# 故障与对策（chaoxing-study-auto 踩坑记录）

## 1. 视频被后台降速（0.27x）

**现象**：日志 `playing 122/553` 十几秒只涨 3-4 秒，页面 `document.visibilityState = hidden`。窗口被别的窗口盖住或最小化时 Chromium 触发 occlusion 降速。

**对策**：Edge 必须带这组启动参数（start-runner.cmd 已带）：
```
--disable-backgrounding-occluded-windows
--disable-renderer-backgrounding
--disable-background-timer-throttling
--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling
```
实测最小化（`IsIconic=true`，visibilityState=hidden）时 videojs 仍 2x 满速（10 秒 wall 涨 21-24 秒内容）。
不要用「置顶窗口」当方案——置顶会挡住用户；不要靠 AppActivate 抢前台——会不停把窗口从最小化拽回来。

**代价**：自己手动重开 Edge 不带这些参数，降速会回来。用 start-runner.cmd 起的就行。

## 2. 重启 Edge 后登录掉了？

答：只要用 `--user-data-dir="%LOCALAPPDATA%\Microsoft\Edge\User Data" --profile-directory=Default` 启动就不会掉。
学习通登录 cookie 有持久项（`_uid` / `UID` / `vc3` / `uf` / `p_auth_token` / `cx_p_token`，到期约次年），但有会话 cookie（`k8s-ed`、`jrose` 等）。
如果真掉登录（`.chaoxing.com` 的 `vc3` 没了）：让用户在 Edge 里扫码/验证码登录一次，然后继续。脚本不处理验证码。

**切记**：不要用 `--user-data-dir` 指到别处（会变新 profile、没有登录态）。

## 3. 跑了一半页面被顶掉 / iframe 全没（frame not found）

**现象**：日志 `poll err frame not found /modules/video/index.html`、`fincheck err frame not found knowledge/cards`，随后 `card#N type=none`，同时 Edge 可能弹出 `i.mooc.chaoxing.com/space/index` 新标签。
**原因**：学习通页面自己跳转/新开标签（未 100% 确认；疑似会话或站内跳转）。
**已做的自愈**（runner.mjs）：
- `readSidebarPending()` 在 `.posCatalog_select` 数=0 时 → throw（而不是把空表当「全完成」）；
- 主循环 catch 后 → `openCourse(sc, n.kid)` 重开该课程再试；
- 节点 kid 不在侧栏表里 → 同样 reopen。
- continue.mjs 会在 runner 结束后重新 survey2，把被跳过的点重新计入并再跑。

**操作建议**：出现双开标签时关掉多余的（只留一个 chaoxing 页面），保证 runner 的 CDP 连接指向活页面。

## 4. 幽灵待办（卡片全 finished，pending 不归零）

**现象**：例：形势与政策 3 个节点（学习新知 2.1.1.3 / 2.1.3.3 / 2.1.5.3）共 7 个 pending；节点 4 个 tab 的 `.ans-job-finished` 都在，但 `knowledgeJobCount` 还显示、`已完成任务点` 67/74 不动。
**已查**：`knowledge/cards?knowledgeid=1256293232&num=4` 起返回「暂无内容」，说明该节点只有 4 张卡。
**结论**：这 7 个点没有可操作的页面（学习通计数问题/老师在章节里挂了别的任务）。每轮 survey 都会看到它们，会被跳过，不影响其它任务。
**可试**：学习通里打开该课程「任务」页看有没有别的任务（讨论/作业）；或问老师。

## 5. 测验自动作答低分

- 网页测验题面用 `font-cxsecret` 字体混淆（DOM 里是替换字），DOM 文本不可读。
- 脚本启发式：单选选最长选项、多选选长度≥均值的（≤3 个）、判断选「对」。
- 分数：大约 20-60 分。任务点照常变「已完成」。
- 补分：许多测验有「重做 (剩余 5 次)」——手动重做即可。脚本不自动重做（重做也会是同样启发式）。
- 想读题：`quizshot.mjs` 截整页 → `splitocr.ps1` 切块 Windows OCR（zh-Hans-CN）→ 得到可读题面（OCR 准确率尚可，但选项字母与文字行序会错位，只作参考）。

## 6. 其他

- **`#iframe` 的 src 用 `num=` 切卡**：poll `#iframe`.src 是否含 kid，是判断内容加载的最简单方法。
- **切 tab 的点击**：`document.querySelectorAll('.prev_ul li')[i].click()`（它自带 onclick=`changeDisplayContent(i+1,N,kid,cid,clazzid,'')`）
- **在 iframe 里调用页面 JS 必须用 main world**：cdp.mjs 的 `evalf` 是隔离世界（只有 DOM），`evalm` 才是主世界（有 videojs/finishJob/getTeacherAjax）。
- **Node 的 WebSocket 在 connect 后要维持**：每次 eval 用 `Runtime.evaluate`（awaitPromise:true, returnByValue:true）。
- **`node --check`** 可以快速校验改过的脚本语法。
- **CDP 断开**：Edge 重启后端口 9222 要重新监听；cdp.mjs 用 `http://127.0.0.1:9222/json/version` 探活。
- **窗口位置**：随时可以最小化/挪走；不依赖窗口位置。只要别关、别切到一个会把 9222 端口断掉的环境。

## 7. 幽灵待办的真因：一个卡里多个任务点

- 现象：节点 pending 数 > tab 数；tab 的卡片全都 .ans-job-finished，计数却不归零。
- 原因：一个 tab 的 knowledge/cards 页可以放**多个 .ans-attach-ct**（多个 video / 多个 doc 的 iframe）。旧版 handleCard 用 rames.find(...) 只处理了第一个模块，其余一直 pending。
- 修法（已实现）：在 cards 帧里枚举 .ans-attach-ct，用 iframe.src 匹配 /modules/<type>/index.html 判类型，对未 finished 的逐个处理。
- 访问模块窗口：在 **cards 帧主世界**里用同源 iframe.contentWindow：
  const w=document.querySelectorAll('.ans-attach-ct')[i].querySelector('iframe').contentWindow;
  w.videojs.getPlayers()... / w.finishJob()。
  注意：隔离世界（evalf）里看不到 w.videojs，必须用主世界（evalm / evalFrame 的主世界 context）。
- 实测：形势与政策 1236040540 的 tab3 有 3 个视频（1 个已完成、2 个 pending），修复后依次播完 495s、945s。

## 8. 窗口最小化时“冷”视频起不来

- 现象：document.visibilityState === 'hidden'（最小化）时，对刚加载的页面调用 p.play() → paused=false 但 currentTime=0、duration=null，再 play 报 The play() request was interrupted by a call to pause()。
- 已在播放中的视频最小化不受影响（继续 2x）。
- 解决：让 Edge 窗口保持 **restored（未最小化）**，但可移到屏幕外：
  ShowWindow(hwnd, 9) 然后 SetWindowPos(hwnd, 0, -4000, -4000, 0, 0, SWP_NOSIZE|SWP_NOZORDER)（0x0001|0x0004）。
  此时 isibilityState=visible，用户看不到窗口也不占屏幕；配合反降速启动参数，离屏/被盖住也不降速。

## 9. 多终端登录告警页

- 页面跳到 detect.chaoxing.com/api/monitor_temp?...，文案「您的账号于…在一台Edge浏览器设备登入章节页面。多终端登录可能会被判定异常学习…」，随后落到 i.mooc.chaoxing.com/space/index。
- 含义：同账号在别处（手机 / 另一个浏览器窗口）也在登录学习。处理：重新导航回 studentstudy URL 即可（会话未失效）；别同时在另一终端登着学习通。

## 10. 健壮性加固（2026-12-26 通查）

| 问题（极端/傻瓜场景） | 处理 |
|---|---|
| survey 某门课失败（无页面/没登录/超时）→ 该课无 pendingSum → 总 pending 假 0 → continue 误报 ALL TASKS DONE 退出 | continue 校验：数组为空 / 有 fail 项 / 文件不是本轮写的 → 视为无效，60 秒后重试 |
| survey2.json 丢失/损坏被解析成 [] → 同上 | 同上（fresh mtime 校验） |
| 轮次卡死在无进展 | 连续 2 轮 pending 不下降 → 记录并退出（最多 50 轮） |
| 页面关闭/被挪走后 /json/list 为空 → 脚本 TypeError | 所有入口加 getPage 守卫：优先学习通页 → 任意 page → 用 PUT /json/new 新建 i.chaoxing.com/base 标签 |
| CDP send 无超时、WebSocket 断线 promise 永久挂起 | 全部 send 60s 超时返回 error；ws.onclose 清空 pending 并标记 closed |
| 双击两次 → 双 runner / 双 continue | 单实例锁 runner.lock / continue.lock（pid 存活检测，退出即删） |
| 登录丢失 → 每节点空转 30 分钟 | openCourse 打开后检测 location.href 命中 passport/login → 抛 LOGIN_LOST 快速失败 |
| 视频播放器还没起就 play → 空转一轮 | 启动前等 player 最多 30s；处理前等 .ans-attach-ct 出现最多 12s |
| 侧栏 onclick 里带空格就匹配不上 | getTeacherAjax 正则加 \s* 容错 |
| cdp.mjs cookies 报 Network.getAllCookies not found | 改 Storage.getCookies；shot 的 BringToFront 改 Page.bringToFront |
| 窗口最小化 → 视频暂停 | keep-visible.ps1 每 8 秒把 9222 窗口从最小化恢复并移出屏幕（start-runner.cmd 自动起，stop 自动关） |
| census 比 survey 旧 / 缺 survey2 | start-runner.cmd 任一缺失就重跑 survey2 + census |

## 11. 重启后 CDP 没起来：cmd 的 start 启动 Edge 不绑调试端口

- 症状：cmd start "" msedge.exe --remote-debugging-port=9222 ... 起的 Edge 命令行里明明有 --remote-debugging-port=9222，进程也活着，但 127.0.0.1:9222 不监听、没有 DevToolsActivePort。
- 原因：cmd start 走 ShellExecute 的启动路径，Chromium 在这条路径下不会真正启用 DevTools 监听（实测如此）；PowerShell Start-Process（CreateProcess）就正常，1 秒起端口。
- 修法：scripts/start-edge.ps1 用 Start-Process -FilePath msedge -ArgumentList @(flags...) 启动；start-runner.cmd 改调它，并在 30 秒起不来时 taskkill msedge 再试一次。
- 启动项 %APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\chaoxing-auto.cmd：登录后等 25 秒 → call D:\DSH\cdp\start-runner.cmd（本机路径；技能里换成自己的路径）。
