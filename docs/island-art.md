# 海岛球场美术资源

[海岛空场背景](../game/assets/island.png) 由内置图像生成工具基于本次会话中的 SportTV 概念图生成。固定视角采用 16:9，木地板和远景已包含在背景中。保留场地中间的空间，运行时叠加球台和球拍。

[球拍](../game/assets/paddle.glb) 由 [Blender 后台脚本](../tools/build_paddle.py) 导出。Three.js 在加载时为胶皮和木柄生成细节贴图。球台和球网的尺寸、网格和光照在 [court.ts](../game/court.ts) 中定义。球拍使用独立的透视相机。[接球训练](../game/drill.ts) 按米和秒计算抛物线及反弹。[自动走位](../game/autoPosition.ts) 使用每球的时间和目标位置。[球与轨迹](../game/ball.ts) 使用球台相机投影。命中时球接触朝向球台的一面，前景球拍遮挡球体。

## 横拍与手部

![右手横拍双面近照，左图为红面，右图为黑面](hand-grip.png)

横拍模型中，食指贴在红面（局部 +Z），拇指抵住黑面（−Z），其余三指握柄。[握拍动画](../game/grip.ts) 根据横向位置和持拍手切换正反手，握点位于拍心沿局部 −Y 方向 11 厘米处。手掌和手指随拍转动，前臂和护腕由 [渲染器](../game/render.ts) 单独连接到手腕。

[手部建模脚本](../tools/hands.py) 使用毫米作为输入单位，按指节调整每根手指的粗细和弯曲角度，再用体素重建将指根、虎口和手掌连成一体。指甲沿末节表面贴合，指缝阴影和关节暖色烘焙到顶点颜色。陪练的空手呈半握状态，四指向掌心弯曲，拇指搭在外侧。

玩家和陪练共用同一只持拍手。左手模式在游戏中镜像玩家的整套球拍和手臂。手指保持固定握姿，随手腕整体运动。修改手型时应保留球拍局部坐标中的腕点 `(-47, -157, 0)` 毫米和陪练空手的 `Fist` 轴心。

## M6.2 海岛陪练

[全身预览](island-player.png)展示角色的横拍握法、发带和服装。[Blender 源文件](../tools/island-player.blend)包含预览用球拍、灯光和相机。身体按头、眼睛、躯干、上下臂和上下腿等部件拆分，用空物体作为关节轴心。模型以米为单位。角色面朝球场坐标的 +Z，右手在画面左侧。

[网页模型](../game/assets/island-player.glb)只导出身体。网页加载时复用已有球拍和握柄手指。[动作代码](../game/partner.ts)将拍心放在对拉计算出的触球点，按握点反推手腕，再用两段式逆向运动学计算肘部位置。浅球时上身前倾，空手后收。球台深度遮挡和人物相机与场地使用同一透视。待机有呼吸和眨眼，头部随来球转向。当前下肢跟随重心移动，尚无独立的踩步和脚底锁定。

在工程根目录运行下列命令可重建模型和预览。脚本会重写同名的 GLB、Blender 工程和预览图。如果已在 Blender 内做过手工修改，先另存副本。只修改陪练身体时可跳过前两条命令。修改共用手部脚本后需按顺序重新导出球拍和角色。省略 `-- --preview` 可跳过全身预览渲染。

~~~powershell
& 'D:\blender\blender.exe' -b --factory-startup --python-exit-code 1 -P tools/build_paddle.py
& 'D:\blender\blender.exe' -b --factory-startup --python-exit-code 1 -P tools/preview_grip.py
& 'D:\blender\blender.exe' -b --factory-startup --python-exit-code 1 -P tools/build_player.py -- --preview
npm.cmd run build
npm.cmd test -- tests/partner.test.ts tests/rally.test.ts
~~~

角色动作运行在网页中。Blender 文件保存的是准备姿势，未烘焙逐帧动画。[模型测试](../tests/partner.test.ts) 读取实际 GLB，检查手部网格连通性、顶点数、五指位置、腕部连接、正反手朝向、手臂可达性和台面间距。指腹贴合检查在每个指甲中心投影周围 6 毫米内取样，要求最靠近拍体的皮肤与对应胶皮或拍柄参考面的偏差小于 1 毫米。浏览器测试分别截取右深和左浅的触球及随挥画面。

## 背景生成提示词原文

~~~text
Create the CLEAN EMPTY BACKGROUND PLATE ONLY of this exact sunny 16:9 wide family sports game. Keep original style, architecture and sunny colors. Remove absolutely ALL gameplay objects including the entire blue ping pong table, net, rackets, ball, all people, all players, every spectator, seating, scores, SportTV text, logos, and UI. Fill in their space seamlessly. This must be a pristine empty open-air island sports pavilion. No table, no equipment, no people, no text. The camera angle stays EXACTLY as in reference, player eye height looking slightly DOWN, perfectly centered and symmetrical. CRITICAL: the BOTTOM 59 PERCENT of the entire image must be only EMPTY varnished light golden maple hardwood sports flooring extending to the bottom edge, beautiful subtle realistic plank seams in perspective, no painted lines, no objects whatsoever on the floor. Soft warm sunny reflections and diffused shadows from open pavilion at edges on the clean wood. The row of turquoise padded low barriers with a subtle silky pale wave graphic should traverse the picture horizontally with their bottom edges at 39 percent image height exactly (above vertical center), on left and right only they may be closer, enclosing the empty court. Above them show sunlit tropical beach, palms framing left and right, detailed distant green islands, bright aqua ocean with small white sailboats, summer blue sky with puffy clouds. Bright white sculpted canopy and slender cream curved pavilion support columns framing picture edges and top like reference, clear open view to sea in middle. Natural balanced daylight, vibrant stylized polished 3D console game art. Very high quality 16:9 widescreen exactly. Nothing superimposed. No people, NO pingpong equipment. The foreground must remain COMPLETELY empty.
~~~
