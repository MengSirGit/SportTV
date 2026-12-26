# SportTV M6.3 电视端适配与联调报告

日期：2026-12-19  
依据：`docs/tv-phone-validation.md`（M6.3）

## 1. 结论

在已有 Android TV WebView APK 与电视授权功能基础上，本轮补齐了**注入式遥控器菜单导航、可关闭的性能诊断、连接/授权恢复提示、Android 网络安全配置与主机名校验、WebView 能力预检**，并完成可独立验证的测试与 APK 重建。真实 Android TV 仍未接入本机（`adb devices` 为空），电视真机结果保持空白，桌面 Chrome 验证不写作电视实测。

同时修正了交付文档中“渲染在电脑端执行”的错误描述：实际是**电视 WebView 加载 `/game` 后，在电视上执行页面脚本、Three.js 渲染、AI 决策和体感姿态/力度解算**；电脑 Node 服务只提供静态资源、配对/房间和 WSS 消息转发。手机仍用 Android Chrome 采集并通过电脑中转样本。

## 2. 改动清单

| 文件 | 改动 |
|---|---|
| `android-tv/app/src/main/assets/tv-remote.js`（新） | 注入式遥控器模块：方向键在菜单/弹窗/暂停/结果页移动焦点，确认键激活，弹窗打开记录并聚焦关闭按钮，关闭恢复原焦点，暂停自动聚焦继续，结果页聚焦再来一组；活动回合内不抢方向键/确认（仅将 OK 键码 23 翻译为 Space）；提供 `__sporttvTvRemote.back()` 处理弹窗关闭→暂停/继续→结果页回自由试挥→返回设置页 |
| `android-tv/app/src/main/res/xml/network_security_config.xml`（新） | 明文禁用，信任锚仅为构建时从 `.certs/SportTV.crt` 复制的 `@raw/sporttv_ca` |
| `android-tv/app/src/main/AndroidManifest.xml` | 声明 `android:networkSecurityConfig`，保留 `usesCleartextTraffic=false` |
| `android-tv/app/src/main/java/com/sporttv/tv/MainActivity.java` | 加载并注入 `tv-remote.js`；`onPageFinished` 能力预检（WebGL2/roundRect/dialog/isSecureContext）并给出可读提示；SSL 仅 `SSL_UNTRUSTED` 可回退到固定本地根，同时校验证书链/有效期/SAN 主机名，其它错误取消；`TvBridge.onAuthExpired()` 显示恢复提示；返回键调用遥控模块；菜单/信息键切换性能面板；设置页可选“限制渲染分辨率（最多 1280 像素宽）”；默认加载 `/game?tvdiag=1#tv=<code>` |
| `shared/perf.ts`（新） | `FrameMonitor`（rAF FPS/长帧 >25 ms/最近 1 s 长帧/最差帧）与连接快照订阅存储 |
| `shared/TvPerf.tsx`（新） | `?tvdiag=1` 独立性能面板：FPS、长帧、屏幕/视口/DPR、手机运动/姿态采样率、姿态过旧次数、RTT、断流/重连、主循环 FPS；可关闭/重开；`__sporttvPerfToggle`/`__sporttvPerfHistory`（约 600 秒内存记录，不写盘） |
| `main.tsx` | 根据 `?tvdiag=1` 挂载 `TvPerf`，不修改 Game 渲染与布局 |
| `display/lab.ts` | 每秒发布连接快照；统计 `stalePoseCount`、`disconnectCount`、`reconnectCount`（离线重试不重复计数），不改变玩法 |
| `shared/link.tsx` | 授权失效/撤销关闭（4001/1008）时调用 Android 注入的 `SportTvTv.onAuthExpired()`，随后清除 TV 密钥 |
| `game/Game.tsx` | 仅保留/包含 Enter 等同 Space 的键鼠输入映射，不改玩法、AI、球路、力度、时机或模型 |
| `tests/perf.test.ts`（新） | FrameMonitor、连接快照订阅、Lab 姿态过旧与断流/重连去重测试（3 项） |
| `tests/browser/tv-remote.pw.ts`（新） | 桌面 Chrome 注入遥控模块：菜单焦点移动、连接手机弹窗焦点与恢复、AI 对拉确认启动、返回暂停聚焦继续、方向键至退出、结果页再来一组/自由试挥焦点 |
| `tests/browser/tv-perf.pw.ts`（新） | `?tvdiag=1` 面板显示实时帧/连接行、内存历史、关闭/重开与全局切换 |
| `tests/browser/tv-auth.pw.ts` | 增加撤销时原生 `onAuthExpired` 桥调用断言 |
| `docs/android-tv.md`、`android-tv/README.md` | 修正渲染端描述，补充 M6.3 功能、构建/使用/安全/待验证说明 |
| `docs/android-tv-m6.3-report.md`（新） | 本报告 |

未修改 `server/relay.ts`、`server/tvAuth.ts`、`server/index.ts`、`motion/`、AI/球路等核心文件；前一轮已实现的电视授权保持。`dist` 重建后当前运行服务（PID 31280，5173/5443）直接加载新前端，无需重启。

## 3. 验证结果（电脑模拟，不是电视真机）

| 命令/验证 | 实际结果 |
|---|---|
| `npm.cmd run typecheck` | 通过，退出码 0 |
| `npm.cmd test` | **19 个测试文件、153 项测试全部通过**（最终源码） |
| `npm.cmd run build` | 通过，退出码 0（仅原有 chunk 大小提示） |
| `npm.cmd run test:e2e` | **18 项 Playwright 测试全部通过（1 worker，约 1.9 分钟）**：原 15 项 + `tv-auth` + `tv-remote` + `tv-perf`；随后新增结果页焦点断言的 `tv-remote.pw.ts` 单独复跑通过 |
| `gradle :app:assembleDebug --no-daemon` | BUILD SUCCESSFUL，11 秒；生成 `android-tv/app/build/outputs/apk/debug/app-debug.apk`（32,373 字节，2026-12-19 19:34，注意构建时间以文件为准） |
| `apksigner verify` | APK Signature Scheme v2 通过（debug 签名 2048-bit RSA）；APK 内含 `assets/tv-remote.js`（8,448 字节）与 `res/xml/network_security_config.xml` |
| CA 一致性 | APK `res/raw/sporttv_ca.pem` 与当前 `.certs/SportTV.crt` 均为 1,142 字节，SHA-256 `969ae223fbb608c7d7cdc5871ab06a988e61d81762c69666b220c462c19de8b0` 一致 |
| `aapt2 dump badging` | 包名 `com.sporttv.tv`、versionCode 1、versionName 0.1.0、minSdk 24、targetSdk/compileSdk 35；INTERNET/ACCESS_NETWORK_STATE/WAKE_LOCK；普通与 Leanback 启动入口存在 |

远程/性能浏览器测试的实际行为：

- `tv-remote.pw.ts`：桌面 Chrome 载入真实 `/game` 页面，通过 CDP evaluate 注入 APK 同款 `tv-remote.js`（模拟 WebView `evaluateJavascript`，绕过页面严格 CSP），验证方向键从首页聚焦“AI 对拉”→右移到“接球训练”“连接手机”→确认打开配对弹窗→弹窗初始焦点为“关闭”→调用 `back()` 关闭弹窗并恢复焦点“连接手机”→回到“AI 对拉”确认启动→`back()` 暂停并聚焦“继续对拉”→右移到“退出对拉”确认退出；另用结果页控件验证“再来一组/自由试挥”焦点路径。该测试是桌面 Chrome 的 DOM/键盘自动化，不是电视遥控器实测。
- `tv-perf.pw.ts`：`/game?tvdiag=1` 显示面板，2.3 秒后 FPS/长帧行有数字、手机采样率显示未配对状态、内存历史长度 >0、`__sporttvPerfToggle` 可关闭/重开面板；`RTT 不等于动作到显示总延迟` 提示可见。
- `tv-auth.pw.ts`：在非回环 WLAN 地址 `https://192.168.8.106:5443` 上通过一次性电视码加入 display，重放拒绝、刷新密钥重连、撤销断开并调用 `SportTvTv.onAuthExpired()`；局域网 `POST /api/tv/code` 返回 403。
- 上述浏览器测试中 HTTPS 证书错误由 Playwright `ignoreHTTPSErrors` 跳过（测试环境未安装用户 CA）；APK 的本地 CA 固定与主机名校验只能通过构建产物检查和真机安装验证，测试通过不代表电视系统信任或 APK 已在电视上运行。

## 4. 操作说明

1. 电脑运行服务（当前 PID 31280；重启电脑后运行 `npm.cmd start` 或 `npm.cmd run dev`），电脑 Chrome 打开 `http://localhost:5173/diagnostics`。
2. 在“Android TV 显示端授权”生成 6 位电视授权码。
3. 安装新 APK：`adb install -r android-tv\app\build\outputs\apk\debug\app-debug.apk`（或复制到 U 盘安装）。电视输入 `https://192.168.8.106:5443`（以当前 WLAN IPv4 为准）和授权码，点“连接电视”。可选勾选“限制渲染分辨率（最多 1280 像素宽）”。
4. 电视加载 `/game?tvdiag=1#tv=<code>` 后会显示性能诊断面板；用遥控器“菜单/信息”键或点“关闭诊断”可收起/展开。方向键移动焦点、确认键激活/在球场中挥拍、返回键关闭弹窗/暂停继续/回设置。
5. 电视显示手机二维码后，手机 Android Chrome 扫码（或打开 `https://192.168.8.106:5443/controller` 手动输入配对码）；手机端流程不变。
6. 授权被撤销/TV 密钥失效时，APK 会自动回到设置页并提示重新在电脑诊断页生成授权码；若电脑返回证书错误，会显示可读提示并取消连接，不会忽略证书错误。

## 5. 待真机验证事项

- **P0 电视设备：** 电视型号/系统/Android System WebView 版本、是否允许未知来源安装、实际安装新 APK（debug 签名）并启动；确认网络配置仅信任内置 CA 时 WebView 能成功加载 `https://192.168.8.106:5443/game?tvdiag=1#tv=<码>`、WSS 能建立、WebGL 2 能加载球场与 AI 模型；核对新 APK CA 与电脑当前根证书一致（当前哈希一致）。真机若替换/重建证书，需重新构建 APK。
- **遥控器真机：** 各品牌电视对 DPAD 方向/OK/返回的 keyCode 与 WebView 焦点行为（OK 可能为 23、66 或 Enter；菜单/信息键可能不存在）；软键盘输入服务器地址和 6 位码是否顺畅；配对弹窗初始焦点/恢复；活动回合内方向键仍用于手机瞄准还是遥控器菜单（手机已配对时菜单模式），手机配对后“回中”按钮的遥控焦点路径；结果页“再来一组/自由试挥”；暂停/退出后是否误挥或抢键；电视休眠、回主页再恢复、Android 杀 WebView 后的恢复与是否需要新授权码。
- **性能真机：** 1080p 与电视默认分辨率下实际 FPS、>25 ms 长帧、最差帧、手机运动/姿态采样率、姿态过旧计数、RTT、断流/重连次数；10 分钟持续运行、电视休眠/浏览器退出、内存与发热；勾选“限制渲染分辨率”后 `devicePixelRatio` 在 `onPageStarted` 的注入时序是否可靠、画质是否可接受；阴影降级等进一步质量选项尚未实现，需与 Codex 约定渲染文件接口后再加；动作到电视显示的总延迟仍需高速/慢动作录像单独测量，`navigator.connection` 自报与 RTT 不能替代。
- **连接/恢复：** 真机 Wi-Fi 下 AP 隔离/防火墙、手机切后台/断网再连/换机、电视刷新、显示端撤销/授权码过期、服务器重启后重新授权与自动重连；Android 无 `adb` 真机时当前均未测。
- **真机环境记录：** 本机目前 `adb devices` 为空，只有 HKC T2752U 显示器，没有 Android TV 设备认证结果；以上电脑端与浏览器测试不能替代电视实测。
