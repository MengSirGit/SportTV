# SportTV Android TV 显示端（WebView APK）

这是电视端的原生外壳：首次启动输入电脑的局域网 HTTPS 地址和电脑诊断页生成的 6 位电视授权码，然后全屏加载现有 `/game?tvdiag=1`。页面、Three.js 球场渲染、AI 和体感解算都在电视 WebView 内执行；电脑上的 Node 服务只提供静态资源和 WSS 配对/消息转发，手机继续用浏览器打开 `/controller` 采集传感器。

## 构建

环境：JDK 17、Android SDK（platform 35 与 build-tools 35）、Gradle 9.3.1（本机已安装；AGP 8.13.1）。项目使用 `local.properties` 的 `sdk.dir=C\:\\Android`。`.certs/SportTV.crt` 会在构建时复制进 APK，作为固定信任的本地根证书；电脑证书更换后必须重新构建。

~~~powershell
Set-Location 'C:\Users\wangm\Desktop\SportTV\android-tv'
gradle :app:assembleDebug --no-daemon
~~~

产物：`app/build/outputs/apk/debug/app-debug.apk`（debug 签名，个人侧载使用）。成功构建时输出 `BUILD SUCCESSFUL`。Gradle 的 wrapper 下载在本机网络下不可用，因此直接使用已安装的 `gradle` 命令。

## 安装到 Android TV

- 开启电视开发者选项/USB 调试并用 USB 连接：`adb connect <电视IP>:5555`（网络调试需先在电视允许），然后 `adb install -r app\build\outputs\apk\debug\app-debug.apk`。
- 或把 APK 复制到 U 盘/下载器，在 Android TV 上允许安装未知来源应用后打开安装。
- 电视与电脑必须位于同一可信局域网；电脑保持 SportTV 服务运行（端口 5173/5443）。

## 使用

1. 电脑 Chrome 打开 `http://localhost:5173/diagnostics`，找到 **Android TV 显示端授权（仅本机可见）**，点击“生成电视授权码”。授权码为 6 位数字，2 分钟内有效，一次性，最多尝试 5 次。
2. 电视启动“SportTV 电视端”，服务器地址填电脑的 WLAN 地址，例如 `https://192.168.8.106:5443`；输入授权码并点“连接电视”。
3. 电视通过内置的本地根证书校验电脑 HTTPS 证书，成功后全屏加载球场并显示手机配对二维码。手机仍用浏览器扫码，不需要安装 APK。
4. 遥控器：方向键移动焦点/瞄准，确认或回车在球场上相当于空格挥拍；返回键优先关闭配对弹窗，其次切换游戏暂停/继续，没有可处理控件时返回设置页。游戏内的鼠标/键盘仍可用。
5. 在电脑诊断页点击“撤销电视显示端”会立即断开所有电视显示端；电视授权码是一次性的，旧码不能重放。电视刷新页面会用 WebView 会话内的显示端密钥重连；授权被撤销/过期时 APK 会回到设置页并提示重新生成授权码；彻底关闭电视应用或系统清理 WebView 数据后需要重新生成授权码。

## M6.3 遥控器、性能诊断与兼容

- 注入的 `assets/tv-remote.js` 为遥控器提供明显焦点高亮、方向键菜单导航、弹窗初始焦点与关闭后的焦点恢复；暂停时方向键用于菜单（继续/退出等），活动回合内方向键/确认仍交给游戏瞄准/挥拍；返回键依次处理关闭弹窗、暂停/继续、结果页回自由试挥、回设置页。
- APK 默认带 `?tvdiag=1` 加载；右下角“TV 性能诊断”显示渲染 FPS、>25 ms 长帧、最近 1 秒长帧/最差帧、屏幕/视口/DPR、手机运动与姿态采样率、姿态过旧次数、网络 RTT、断流/重连次数和主循环 FPS。可用“关闭诊断”收起；遥控器“菜单/信息”键可随时切换。`window.__sporttvPerfHistory` 保留最近约 600 秒的内存记录（刷新/关闭即清空，不写盘）。
- 设置页可勾选“限制渲染分辨率（最多 1280 像素宽）”，仅对本次加载尝试覆盖 `devicePixelRatio`，降低渲染像素以换帧率；默认不启用，阴影降级等更多选项暂未实现。
- 设置页与 WebView 能力预检：缺少 WebGL 2、roundRect、dialog 或安全上下文时回到设置页给出可读提示；TLS 仅信任构建时打包的 `.certs/SportTV.crt`（Android 网络安全配置 + 主机名匹配），仅 `SSL_UNTRUSTED` 可用固定根回退，证书过期/主机名不匹配不会被放行。

## 安全边界

- 生成/查询/撤销电视码的 `/api/tv/*` 只接受回环地址请求；局域网设备返回 403。
- 电视授权码与手机配对码/重连密钥分离；默认拒绝非本机的 `display`，只有成功用电视码换取显示端密钥后才允许作为 TV display 连接。
- WebView 禁止明文 HTTP、文件访问和混合内容；Android 网络安全配置只信任内置的本地根，`onReceivedSslError` 仅对 `SSL_UNTRUSTED` 且叶证书由该根签发、未过期并匹配服务器主机名时继续，否则取消并显示可读错误。
- 授权码不保存在 APK 设置中；电视显示端密钥保存在 WebView `sessionStorage`，不落盘到 SharedPreferences。
