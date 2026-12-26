# SportTV Android TV 显示端（APK + 浏览器手机）

日期：2026-12-19  
决策：电脑运行 SportTV Node 服务，负责静态资源和配对/信令转发；Android TV 做 WebView 壳 APK，在电视上加载并执行球场页面（渲染、AI 和体感解算都在电视 WebView 内）；手机不做 APK，继续用 Android Chrome 浏览器访问 `/controller` 采集并发送传感器帧。

## 1. 形态与数据流

```
Android TV APK（WebView：加载页面，执行 Three.js 渲染 / AI / 体感解算）
        │  HTTPS 获取静态资源；WSS 收发信令与手机传感器帧
        ▼
电脑 SportTV Node 服务（静态资源、配对、房间、消息转发；端口 5173/5443，不跑游戏渲染或 AI）
        ▲  WSS 信令 / HTTPS 静态资源
        │
手机 Android Chrome（/controller，采集传感器、扫码配对）
```

- 电脑始终运行 `tsx server/index.ts`；`127.0.0.1:5173` 仅本机，`0.0.0.0:5443` 为局域网 HTTPS/WSS。
- 电视 APK 是原生 Android WebView 外壳：启动设置页输入电脑局域网 HTTPS 地址和电视授权码 → 校验本地根证书 → 全屏加载 `/game?tvdiag=1#tv=<code>`；`display/lab.ts` 读取并立即从地址栏清除授权码。页面脚本、球场/AI 模型加载、Three.js 渲染、游戏状态、AI 决策和体感姿态/挥拍解算都在电视 WebView 的 JS 引擎和 GPU 上执行。
- 电视显示端通过 WSS 首次用一次性授权码注册 `display`，成功后获得独立显示端密钥；后续刷新用该密钥重连同一房间。电脑 Node 服务只做静态服务与消息转发；它不解码传感器、不运行 AI、不绘制球场。
- 手机流程不变：浏览器打开 `https://<电脑IP>:5443/controller`，扫码/输入配对码；手机不需要 WebGL 2，电视不需要传感器。电视上的二维码 `shared/link.tsx` 现在优先选择页面实际访问的局域网地址，避免默认选中虚拟网卡。

## 2. 本轮改动文件

| 文件 | 改动 |
|---|---|
| `server/tvAuth.ts`（新） | 电视授权码/显示端密钥状态机：一次性、TTL、尝试上限、撤销 |
| `server/relay.ts` | 保留本机 display 默认路径；非本机 display 必须用有效电视码或活跃 TV 密钥；新增 `issueTvCode` / `tvStatus` / `revokeTv`；支持测试注入 `isLocal`/时钟/TTL |
| `server/index.ts` | 本机回环限定的 `/api/tv/code`（POST）、`/api/tv/status`（GET）、`/api/tv/revoke`（POST） |
| `shared/link.tsx` | `link` 支持电视授权码与 TV 显示端密钥的 sessionStorage 记忆；`Pair` 二维码优先使用页面实际访问的局域网 IP |
| `display/lab.ts` | `start()` 从 `#tv=` 或 `?tv=` 读取电视授权码，传给 `link` 并从地址栏清除 |
| `shared/Diagnostics.tsx` | 新增仅本机可见的“Android TV 显示端授权”区域：生成、倒计时、剩余尝试、在线数、撤销；新增 TV 诊断页沿用上一轮能力检查 |
| `game/Game.tsx` | 键鼠模式下 Enter/NumpadEnter 在非按钮、非链接、非输入框焦点时等同 Space 挥拍，便于电视遥控器无鼠标操作 |
| `tests/tv-auth.test.ts`（新） | TvAuth 单元测试 + 非本机 display 授权/拒绝/重放/重连/撤销的 relay 集成测试 |
| `tests/browser/tv-auth.pw.ts`（新） | 桌面 Chrome 通过局域网 IP 的 HTTPS/WSS 走实际非回环电视授权流程并验证刷新、重放、撤销 |
| `android-tv/`（新） | Android TV Gradle 工程：`MainActivity.java` WebView 壳、设置页、本地 CA 校验、返回键逻辑、图标/横幅、构建脚本与 README |
| `docs/android-tv.md`（新） | 本文档 |
| `docs/tv-phone-validation-report.md` | 顶部加后续进展说明，指向本文档 |

### M6.3 增量（电视端适配与联调）

| 文件 | 改动 |
|---|---|
| `android-tv/app/src/main/assets/tv-remote.js`（新） | 注入式遥控器/焦点模块：方向键菜单焦点、高亮、弹窗初始焦点与返回恢复、暂停/继续/退出/再来一组；与键鼠瞄准挥拍隔离 |
| `android-tv/app/src/main/res/xml/network_security_config.xml`（新） | 仅信任打包进 APK 的 `@raw/sporttv_ca`，禁止明文流量 |
| `android-tv/app/src/main/java/com/sporttv/tv/MainActivity.java` | 注入遥控模块、能力预检（WebGL 2/roundRect/dialog/HTTPS）、SSL 仅 `SSL_UNTRUSTED` 回退且校验主机名、授权失效桥接回设置页、返回键调用遥控模块、菜单/信息键切换性能面板、可选 1280 像素渲染宽度上限 |
| `shared/perf.ts`（新） | `FrameMonitor`（rAF FPS/长帧/最差帧）与连接统计快照订阅 |
| `shared/TvPerf.tsx`（新） | 仅在 `?tvdiag=1` 时挂载的可关闭诊断面板：FPS、长帧、分辨率、手机采样率、姿态过旧、RTT、断流/重连、最近 1 秒/最差帧；内存历史环形记录 |
| `main.tsx` | `?tvdiag=1` 时在页面旁挂载独立 `TvPerf`；不改 `Game` 内部渲染逻辑 |
| `display/lab.ts` | 发布每秒连接统计；累计 `stalePoseCount`、`disconnectCount`、`reconnectCount`（去重），不改变玩法 |
| `shared/link.tsx` | TV 授权失效/撤销（close 4001/1008）时调用原生桥 `SportTvTv.onAuthExpired()`，随后清除密钥 |
| `game/Game.tsx` | 仅补充键鼠/遥控器 Enter 等同 Space 挥拍的按键映射（上一轮已加，不改玩法判定） |
| `tests/perf.test.ts`（新） | FrameMonitor、连接快照订阅、Lab 计数去重测试 |
| `tests/browser/tv-remote.pw.ts`（新） | 注入 `tv-remote.js` 后验证方向键焦点、弹窗焦点恢复、AI 对拉暂停与退出 |
| `tests/browser/tv-perf.pw.ts`（新） | 验证 `?tvdiag=1` 面板、实时帧/连接数据、历史记录、关闭/重开与全局切换 |
| `tests/browser/tv-auth.pw.ts` | 增加原生授权失效桥调用的断言 |

另外重建了 `dist`；已重启电脑上的 SportTV 服务以加载新服务端代码（重启前 PID 1560，最终服务 PID 31280，日志在 `%TEMP%\sporttv-server.out.log`）。旧页面/手机连接会短暂断开，刷新/重扫即可恢复；其他工程文件未改。

## 3. 电视授权安全设计

- **独立授权码：** `TvAuth.issue()` 生成 6 位数字码（`crypto.randomInt`），TTL 默认 **120000 ms**，最多 **5 次**错误尝试；新码会替换未使用的旧码，旧码不能再用。授权成功后 pending 码立即清空，重放同一码会得到错误并关闭连接（4001）。
- **本机 API：** `/api/tv/code`、`/api/tv/status`、`/api/tv/revoke` 检查 `req.socket.remoteAddress` 为 `127.0.0.1`、`::1` 或 `::ffff:127.0.0.1`；局域网设备访问返回 HTTP 403。带 Origin 的浏览器请求还必须是 `http://localhost:5173` 或 `http://127.0.0.1:5173`（按实际 PORT），拒绝跨站请求。手机/电视无法自行生成电视码。
- **显示端门禁：** `relay` 对非本机 `display` 连接：无 key 时必须在 pair 消息中携带有效 `code` 才能创建房间并得到 TV 密钥；带 key 重连时 `tv.isKey(key)` 必须为 true 且能找到原房间；本机 PC display 保持原流程。房间、角色、Origin/Host、`allowed()` 消息校验和 `maxPayload` 不变。
- **撤销：** `revokeTv()` 清空 pending 和所有 TV 密钥，遍历房间对所有 TV display 发送 close 4001 并轮换其 display key；客户端 `sessionStorage` 中的 TV 密钥在 close 4001 时清除，不再自动重连。重新授权需要生成新码。
- **密钥存储：** TV 显示端密钥只在页面 `sessionStorage`（WebView 会话内），不写入 APK SharedPreferences；授权码本身也不保存。刷新可重连，关闭应用/清 WebView 数据后需新码。
- **TLS：** APK 禁止明文 HTTP（`usesCleartextTraffic=false`、`MIXED_CONTENT_NEVER_ALLOW`、仅允许 https 服务器地址）。`network_security_config.xml` 将信任锚限定为构建时从 `.certs/SportTV.crt` 复制进 APK 的 `@raw/sporttv_ca`，不信任系统其它根。WebView 的 `onReceivedSslError` 仅在错误为 `SSL_UNTRUSTED`、叶证书由内置本地根签发且未过期、并且叶证书 SAN/CN 与输入服务器主机名匹配时才 `proceed()`（兼容旧 WebView 不读取网络安全配置的情况）；`SSL_IDMISMATCH`、过期、日期无效等其它错误一律 `cancel()` 并显示可读错误。电脑证书轮换后必须重新构建 APK。
- **电视设置页与恢复：** 服务器地址只接受 `https://host[:port]` 形式（不接受 userinfo/query/fragment/路径），保存最近使用的服务器地址；授权码使用数字键盘与长度限制。收到撤销/过期/无效连接时 `shared/link.tsx` 调用原生 `SportTvTv.onAuthExpired()`，TV 设置页显示“授权已失效、已过期或被撤销，请在电脑诊断页重新生成”的可操作提示。返回键调用注入的 `__sporttvTvRemote.back()`：先关闭 `<dialog>`，否则切换暂停/继续，结果页回到自由试挥，没有可处理控件时回设置页。

## 4. 构建与安装

环境已具备：JDK 17（`JAVA_HOME=C:\Program Files\Eclipse Adoptium\jdk-17.0.19.10-hotspot`）、Android SDK `C:\Android`（platforms 35/36、build-tools 34/35/36）、Gradle 9.3.1、AGP 8.13.1（缓存）。`android-tv/local.properties` 指向 `C:\Android`。Gradle wrapper 下载在本机网络超时，因此直接使用已安装的 `gradle`，未提交 wrapper。

~~~powershell
Set-Location 'C:\Users\wangm\Desktop\SportTV\android-tv'
gradle :app:assembleDebug --no-daemon
~~~

- 产物：`android-tv/app/build/outputs/apk/debug/app-debug.apk`（约 32.4 KB，debug 签名，`apksigner verify` v2 通过；APK 内 `res/raw/sporttv_ca.pem` 与 `.certs/SportTV.crt` 的 SHA-256 一致）。
- 包名 `com.sporttv.tv`，版本 `0.1.0`（versionCode 1），minSdk 24、targetSdk/compileSdk 35；带 `LEANBACK_LAUNCHER` 与普通 `LAUNCHER`，声明不要求 touchscreen/wifi/leanback 特性。
- 安装：USB 调试 `adb connect <电视IP>:5555` → `adb install -r android-tv\app\build\outputs\apk\debug\app-debug.apk`；或复制 APK 到 U 盘/下载器，在电视允许未知来源安装。debug 签名仅适合个人侧载，正式分发需自备 release keystore。

### 使用步骤

1. 电脑保持服务运行（当前 PID 31280；如重启电脑先运行 `npm.cmd start` 或 `npm.cmd run dev`）。电视与电脑同一可信 Wi-Fi。
2. 电脑 Chrome 打开 `http://localhost:5173/diagnostics`，找到 **Android TV 显示端授权（仅本机可见）**，点击“生成电视授权码”。显示 6 位数字、剩余秒数、剩余尝试次数；2 分钟内有效、一次性、最多尝试 5 次。
3. 电视打开“SportTV 电视端”，服务器地址填 `https://192.168.8.106:5443`（以电脑当前 WLAN IPv4 为准；不要填 172.x 虚拟网卡），输入授权码，点“连接电视”。
4. 成功后全屏加载球场，电视显示手机二维码。手机用 Android Chrome 打开 `https://192.168.8.106:5443/controller` 或直接扫码；如手机未信任证书，由用户核对根证书指纹后安装 `.certs/SportTV.crt`（测试后移除），不要传私钥。
5. 手机沿用原流程：选择惯用手→启用体感→授权→按电脑/电视提示横握静止校准→训练/AI 对拉/自由试挥。手机端不需要 WebGL 2，电视端不需要传感器。
6. 结束或换机：在电脑诊断页点“撤销电视显示端”（会关闭所有已授权 TV 显示端），必要时在手机端暂停/断开。电视授权码过期或尝试用尽后，回到电脑诊断页重新生成。

## 5. 实测结果（电脑模拟，不是电视真机）

| 验证 | 结果 |
|---|---|
| `npm.cmd run typecheck` | 通过，退出码 0 |
| `npm.cmd test` | **19 个文件、153 项测试全部通过**（含 `tests/tv-auth.test.ts` 2 项与 `tests/perf.test.ts` 3 项） |
| `npm.cmd run build` | 通过（只有原有 chunk 大小提示） |
| `gradle :app:assembleDebug --no-daemon` | BUILD SUCCESSFUL，生成 debug APK（32,373 字节，2026-12-19 19:34）；`aapt2 dump badging` 核对包名/权限/Leanback 入口通过；`apksigner verify` v2 通过；APK 内含 `assets/tv-remote.js`、`res/xml/network_security_config.xml`，内置 CA 与当前 `.certs/SportTV.crt` 哈希一致 |
| `tests/browser/tv-auth.pw.ts` | 通过：电脑诊断页生成码→桌面 Chrome 以 `https://192.168.8.106:5443/game#tv=<code>` 作为非回环 display 加入→地址栏无码、sessionStorage 有 TV 密钥→局域网请求 `/api/tv/code` 为 403→刷新后仍以密钥重连→电脑点撤销后连接关闭、密钥清除，并验证原生 `SportTvTv.onAuthExpired()` 桥被调用一次 |
| `tests/browser/tv-remote.pw.ts` | 通过：注入遥控模块后方向键聚焦/移动、连接手机弹窗初始焦点为关闭按钮、关闭后焦点恢复到“连接手机”、AI 对拉用确认键启动、返回键暂停并把焦点放到“继续对拉”、方向键到“退出对拉”后确认退出 |
| `tests/browser/tv-perf.pw.ts` | 通过：`?tvdiag=1` 显示诊断面板，约 2.3 秒内有 FPS/长帧/连接行与内存历史，关闭/重开按钮生效，全局 `__sporttvPerfToggle` 可切换 |
| `npm.cmd run test:e2e` | **18 项全部通过（1 worker，约 1.9 分钟）**：原 15 项 + `tv-auth` + `tv-remote` + `tv-perf`，在最终构建与运行中的新服务上执行 |

补充：额外手工用临时服务（5174/5444）验证过同一流程以及“旧码重放不增加在线显示端、不获得密钥”，随后已关闭临时服务；正式测试在主端口 5173/5443 新服务上通过。上述浏览器测试使用 `ignoreHTTPSErrors` 仅因为桌面自动化不安装用户 CA；真实 APK 走内置 CA 校验，证书信任必须在电视上真机确认。`127.0.0.1` 的测试只验证逻辑，非回环路径测试使用 Wi-Fi IP `192.168.8.106`（同一电脑）通过 WLAN 接口访问，仍不能证明手机/电视经过路由器、防火墙、AP 隔离后的可达性。

## 6. 待电视真机确认与未实现项

- **未在真实 Android TV 上安装/运行**：`adb devices` 为空，本机没有连接电视。待确认：电视 Android 版本/WebView 版本、WebGL 2/GPU 性能、实际 D-pad 焦点导航和确认键、返回键行为、系统返回/主页/休眠、遥控器输入服务器地址与 6 位码是否方便、WebView 加载 `/game` 是否完整渲染球场/AI 模型、音效输出、页面内存和长时稳定性。
- **遥控器**：网页侧已通过注入 `tv-remote.js` 验证方向键焦点/高亮、弹窗初始焦点和返回恢复、暂停/继续/退出、再来一组（结果页）逻辑；Android 原生层返回键调用该模块、菜单/信息键切换性能面板、确认键在球场内由 Game 的 Enter/Space 映射处理。真机仍需确认各品牌 Android TV 遥控器实际键码（尤其 OK 键 23/66）、软键盘输入、焦点在 WebView 内是否可见、手机配对后回中按钮的焦点路径，以及 TV 休眠/回主页再恢复。
- **APK** 为 debug 签名、无自动更新；已内置性能诊断（`?tvdiag=1` 面板、内存历史 600 条），但尚未在真实电视上采集帧率/长帧；没有离线资源包，必须能访问电脑服务；电脑证书或局域网 IP 轮换后必须重建 APK。可选的“限制渲染分辨率（最多 1280 像素宽）”复选框通过 onPageStarted 覆盖 devicePixelRatio 尝试生效，真实 WebView 时序/画质待真机验证；阴影降级等进一步质量选项尚未实现（需与游戏渲染文件约定接口）。
- **P1.3 手机配对**：继续复用原浏览器/二维码流程；手机二维码在电视页面显示，真实电视上的二维码远距离可读性、配对码更换/旧码失效/断流恢复需按验收表真机测试。
- **P1.5 性能/10 分钟持续运行**未在电视上测；动作到电视显示的总延迟未测（不能用 RTT 代替）。`TvPerf` 区分浏览器网络估计/RTT 与动作到显示总延迟，后者仍需慢动作录像。当前证书有效期至 2027-03-18；局域网 IP 变化或换 Wi-Fi 需重新签发证书并重启服务、重新构建 APK。
- 其他未验证风险：Android TV 可能默认禁止未知来源安装；部分电视 WebView 版本较旧（缺少 `roundRect`/`dialog.showModal`/WebGL 2），此时可能需要更新 Android System WebView 或回到 HDMI；电视浏览器直连（非 APK）仍未作为支持路径。
