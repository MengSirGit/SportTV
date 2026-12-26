# M6.1 AI 陪练决策参数与调优说明

实现位于 `game/ai.ts`，具名导出 `planOpponent: OpponentPlanner`，参数集中在 `AI_PARAMS`。输入、输出与 `game/opponent.ts` 共享类型一致；函数是纯函数：同一 `seed` 与输入逐位复现，不使用时钟、`Math.random`、跨球状态或浏览器 API。所有坐标均为玩家视角，左负右正。

示例输入 `{round: 1, shot: 1, startX: 0, interceptX: -0.06, availableMs: 650, power: 0.25, short: false, playerReach: 0.45, seed: 42}` 的输出为：`canReturn: true`、`reactionMs ≈ 157.956 ms`、`moveX = -0.06 m`、`target ≈ -0.6941`。`tests/ai.test.ts` 对此示例断言稳定回球与合法范围。

## 1. 算法设计

### 1.1 输入整理与随机数

- `power` 钳制到 `[0, 1]`；`playerReach` 钳制到 `[-1, 1]`。`startX`、`interceptX` 不按球台边界裁剪（台外触球保持原值，只有极端非现实值才被 ±1e6 m 的安全界限制）。
- `round`、`shot` 取正整数的 32 位值；`seed` 按 uint32 处理，`0` 有效。`NaN`/`±Infinity` 等异常输入有确定的有限回退值，保证输出有限（`availableMs` → 0 或上限、位置 → 0 或上/下限、`power` → 0/1）。
- 随机性来自纯函数 Mulberry32，种子混入 `seed`、`round`、`shot`。每次调用固定抽取 5 个 `[0, 1)` 随机数：反应抖动、失误判定、目标模式、目标幅度、中心落点侧向。无跨调用状态，因此调用顺序与历史不影响结果，也没有 `Math.random`/时钟依赖。

### 1.2 反应延迟与移动能力（D1）

反应延迟（毫秒）：

```
reactionMs = min(availableMs,
  max(0,
    150 + 30 × power + 6 × short + (2 × jitterRoll − 1) × 24
  ))
```

- 基准 150 ms 表示看清来球并决策；力度越大反应略慢（最高 +30 ms），短球额外 +6 ms 观察上步；`jitterRoll` 给出 ±24 ms 的可复现个体波动。
- 反应延迟与 `availableMs` 取小，保证输出在 `[0, availableMs]`。`availableMs < 140 ms` 时任何球都视为来不及组织回球（输出仍完整、`reactionMs = availableMs`）。
- 移动时间只扣一次反应延迟，不再扣弹起阶段（`availableMs` 已经包含它）：

```
moveMs    = max(0, availableMs − reactionMs)
speed     = 2.0 m/s × (short ? 0.95 : 1)
maxTravel = speed × moveMs / 1000      // 米
```

- `effort = clamp01(|interceptX − startX| / maxTravel)` 表示本次横移占满预算的比例（`maxTravel = 0` 时取 0）。

### 1.3 可达性与失误概率（D2）

```
physicallyReachable = availableMs ≥ 140 && |interceptX − startX| ≤ maxTravel

pressure = clamp01(
  0.50 × effort² + 0.28 × power² + 0.22 × effort × power
  + (short ? 0.04 : 0)
)

errorProbability = min(
  0.45,
  0.004 + 0.34 × pressure^1.35
)

canReturn = physicallyReachable && errorRoll ≥ errorProbability
```

- 不可达球永远漏接，不经过失误随机判定；可达球仍有少量由固定种子决定的小失误（最低 0.4%，随横移占比、力度、二者交互和短球压力上升）。
- 压力越高，可达球的失误率越高：普通中路慢球约 0.6%–0.7%，大力中路约 5%，重击大角度即使物理可达也有约 20%–30% 的失误；极端的重击大角度主要是物理不可达。
- 输出移动终点（米）：
  - `canReturn = true`：`moveX = interceptX`，必须精确相等，且不裁剪到台边。
  - `canReturn = false`：`travel = min(maxTravel, max(0, |interceptX − startX| − 0.12))`，`moveX = startX + sign(interceptX − startX) × travel`。球拍始终朝球移动、不越过目标，并在球距允许时至少留出 0.12 m 的可见间距；球就在原点附近时只能保持原地。
- `reactionMs`、`moveX`、`target`、`canReturn` 全部为有限值；漏接也有完整的 `target`。

### 1.4 回球方向与落点（D3）

`target` 是下一次玩家接球的归一化位置，范围 `[-0.8, 0.8]`。定义有符号基准 `signBase = sign(playerReach) || sign(interceptX) || sign(startX)`（从玩家位置开始，取第一个非零的横向线索）。

- `signBase = 0`（所有横向线索都为零）时 `target = 0`，这是横向镜像对称下唯一固定的落点；实际对拉中 `playerReach` 来自上一拍落点或发球目标，极少出现全零。
- `signBase ≠ 0` 时按固定顺序抽签选择模式（`modeRoll`）：
  - **空档**（概率 0.50）：向 `−signBase` 一侧，即远离玩家当前的站位，幅度 `0.60–0.80`（深角）。
  - **追身/同侧**（概率 0.28）：向 `signBase` 一侧，幅度 `0.35–0.62`（中深），避免每拍都固定打对角。
  - **近中路**（剩余概率 0.22）：幅度 `0.04–0.20`，方向由 `sideRoll` 取 `signBase` 或 `−signBase`，两侧都有。
- 幅度在区间内由 `magnitudeRoll` 连续插值，最终钳制到 `±0.8`。同一函数内固定随机抽取顺序，目标只依赖输入与种子，不依赖 `canReturn`，也不使用调用历史。
- 镜像性质：把 `startX`、`interceptX`、`playerReach` 同时取反、保持 `seed`、`round`、`shot` 与其余输入不变时，`canReturn` 与 `reactionMs` 不变，`moveX` 与 `target` 精确取反。压力、移动预算与随机数都只依赖横向距离的绝对值。
- 目标方向会在玩家跟随落点移动时自然切换：空档模式把下一拍打向另一侧；追身/近中路模式打断严格左右轮流；种子为每一拍提供独立变化，避免固定左右交替和长时间单边。

## 2. 参数总表

所有参数都定义在 `game/ai.ts` 的 `AI_PARAMS`，单位如下。最后一个“影响”列说明调大该参数时的大致效果。

| 参数 | 当前值 | 单位 | 含义 | 调大后的主要影响 |
|---|---:|---|---|---|
| `reactionBaseMs` | 150 | ms | 基础视觉反应与决策时间 | 更慢、接球率下降 |
| `reactionPowerMs` | 30 | ms | 力度 1 时的额外反应时间 | 重击更难接 |
| `reactionShortMs` | 6 | ms | 短球的额外观察时间 | 短球更难接 |
| `reactionJitterMs` | 24 | ms | 反应时间随机抖动幅度（±） | 边界附近更随机，快慢差异更模糊 |
| `minAvailableMs` | 140 | ms | 低于此可用时间一律无法回球 | 极短球更严格 |
| `moveSpeedMps` | 2 | m/s | 反应后的横向移动速度 | 横向覆盖更大、AI 更难被调动 |
| `shortSpeedFactor` | 0.95 | 倍率 | 短球时横向速度的折减 | 越接近 0 短球横移越慢 |
| `missGapM` | 0.12 | m | 漏接时尽量保留的球与拍间距 | 漏接画面间距更大、追球距离更短 |
| `pressureEffortWeight` | 0.50 | 权重 | 压力中横移占比 `effort²` 的权重 | 极限横移更容易失误 |
| `pressurePowerWeight` | 0.28 | 权重 | 压力中 `power²` 的权重 | 重击更容易失误 |
| `pressureInteractionWeight` | 0.22 | 权重 | `effort × power` 交互权重 | 大角度重击更容易失误 |
| `pressureShortWeight` | 0.04 | 权重 | 短球压力附加项 | 短球更容易失误 |
| `errorBase` | 0.004 | 概率 | 可达球的最低失误概率 | 轻微增加所有可达球的失误 |
| `errorPressureScale` | 0.34 | 概率 | 压力 1 时的失误概率增量系数 | 提高压力对失误的影响 |
| `errorPressureExponent` | 1.35 | 指数 | 压力到失误的幂指数（>1 时集中在高压力） | 压力影响更偏向高压区 |
| `errorMax` | 0.45 | 概率 | 可达球失误概率上限 | 限制最高压力下的可达球失误 |
| `targetOpenChance` | 0.50 | 概率 | 空档/远离玩家模式概率 | 更多大角度调动 |
| `targetBodyChance` | 0.28 | 概率 | 追身/同侧模式概率 | 更多同侧球、减少左右交替 |
| `targetOpenMin` | 0.60 | 归一化 | 空档落点幅度下限 | 空档球更偏边角 |
| `targetOpenMax` | 0.80 | 归一化 | 空档落点幅度上限 | 空档球更偏边角，须 ≤ `targetLimit` |
| `targetBodyMin` | 0.35 | 归一化 | 追身/同侧落点幅度下限 | 同侧球更偏外 |
| `targetBodyMax` | 0.62 | 归一化 | 追身/同侧落点幅度上限 | 同侧球更偏外，须 ≤ `targetLimit` |
| `targetCenterMin` | 0.04 | 归一化 | 近中路模式幅度下限 | 近中路球稍微离中心更远 |
| `targetCenterMax` | 0.20 | 归一化 | 近中路模式幅度上限 | 近中路球更偏外，须 ≤ `targetLimit` |
| `targetLimit` | 0.80 | 归一化 | 输出 `target` 的绝对值上限 | 落点范围整体放宽/收紧，须 ≤ 0.8 |

约束：`targetOpenChance + targetBodyChance < 1`（余数给近中路）；各幅度区间的上下限应满足 `0 ≤ min ≤ max ≤ targetLimit ≤ 0.8`；概率非负。若需要另一套难度，优先复制这些参数做档位，不要在 `planOpponent` 内加入隐藏分支。

## 3. 固定种子统计结果

统计方法：固定 `round = 1`、`shot = 1`、`seed = 0, 1, …, 999`（每个情景 1000 个样本），直接调用 `planOpponent`；不使用随机测试，不做人工挑选。下表 `基础飞行` 一列中 `ms` 是模拟输入 `availableMs`：深球典型值取 `150 ms + baseFlightSeconds(power) = 690 − 160×power`，短球用给定的 `availableMs`；所有情景均为单次决策输入，不代表完整回合的输入分布。

### 3.1 接球率

“物理可达”只由反应后移动预算判断；“动作失误”是物理可达但被固定 `errorRoll` 判定为失误的样本数；“接回”= 物理可达 − 动作失误。

| 情景 | startX (m) | interceptX (m) | availableMs | power | short | playerReach | 物理可达/1000 | 动作失误/1000 | 接回/1000 | 接球率 |
|---|---:|---:|---:|---:|:---:|---:|---:|---:|---:|---:|
| 中路慢球 centralSoft（示例） | 0 | -0.06 | 650 | 0.25 | 否 | 0.45 | 1000 | 7 | 993 | 99.3% |
| 中路正常 centralMedium | 0 | 0.12 | 600 | 0.50 | 否 | 0.20 | 1000 | 18 | 982 | 98.2% |
| 中路重击 centralHard | 0 | 0.10 | 546 | 0.90 | 否 | -0.20 | 1000 | 54 | 946 | 94.6% |
| 中路大角度 wideFromCentre | 0 | 0.70 | 610 | 0.50 | 否 | 0.40 | 1000 | 125 | 875 | 87.5% |
| 满力大角度 wideHardFull | 0 | 0.70 | 530 | 1.00 | 否 | 0.40 | 474 | 149 | 325 | 32.5% |
| 连续大角度·慢 repeatedWideSlow | -0.18 | 0.72 | 642 | 0.30 | 否 | 0.40 | 1000 | 143 | 857 | 85.7% |
| 连续大角度·中 repeatedWideMedium | -0.18 | 0.72 | 610 | 0.50 | 否 | 0.40 | 386 | 67 | 319 | 31.9% |
| 连续大角度·较快 repeatedWideFast | -0.18 | 0.72 | 602 | 0.55 | 否 | 0.40 | 196 | 44 | 152 | 15.2% |
| 连续大角度·重击 repeatedWideHard | 0.15 | -0.72 | 562 | 0.80 | 否 | -0.40 | 0 | 0 | 0 | 0.0% |
| 中路短球 shortCentral | 0 | 0.10 | 575 | 0.50 | 是 | 0.20 | 1000 | 24 | 976 | 97.6% |
| 大角度短球 shortWide | -0.10 | 0.62 | 560 | 0.80 | 是 | 0.40 | 505 | 132 | 373 | 37.3% |

解读：普通中路慢球与正常球几乎不被突破（99.3%、98.2%），从中央横向覆盖到 0.70 m 的中等球仍有 87.5%；同一大角度在满力时降到 32.5%。从一侧大角度后回位、下一拍再被调向另一侧（`startX = ∓0.18`，`interceptX = ±0.72`，横向距离约 0.90 m）时，较慢球 85.7%，中等力度已降到 31.9%，较快 15.2%，重击 0%。短球在中路仍有 97.6%，但短球叠加角度与力度（shortWide）降到 37.3%。这些数字用于验收“中路易接、连续大角度和重击能突破”，不是唯一难度曲线。

### 3.2 可达边界抽样

对 `{startX: 0, power: 0.25, short: false, availableMs: 650}`、`seed = 0…999` 改变 `interceptX`：

| 距离 | 物理含义 | 接回/1000 |
|---:|---|---:|
| 0.7496 m | 小于所有可能反应下的最大移动距离（保守可达） | 926（92.6%） |
| 0.9850 m | 恰好等于名义反应 157.5 ms 下的移动距离，落在 ±24 ms 反应抖动带内 | 408（40.8%） |
| 1.0530 m | 超出最快反应（133.5 ms）下的最大移动距离 0.02 m | 0（0.0%） |

边界由反应随机抖动产生可复现的渐降，而不是一刀切；任何 `|dx| > maxTravel` 的输入在所有种子下都必须返回 `canReturn = false`。

### 3.3 回球落点分布

典型输入（`centralSoft` 示例，`playerReach = +0.45`，`seed = 0…999`）：

| 指标 | 数值 |
|---|---:|
| 正向落点 / 负向落点 / 零 | 360 / 640 / 0 |
| 近中路 `0 < |target| ≤ 0.20` | 217（21.7%） |
| 中幅 `0.20 < |target| ≤ 0.60` | 243（24.3%） |
| 大角 `|target| > 0.60` | 540（54.0%） |
| 平均 `|target|` | 0.519 |
| 实测最大 `|target|` | 0.7991 |

`playerReach = −0.45` 时同一种子集的计数精确镜像为 640 正向 / 360 负向。由于方向模式会参考玩家站位：玩家在右侧时更多打左侧空档（负向 64%），同时保留同侧和近中路球（正向 36%），不会只打单边。

模拟的连续 200 拍序列（`playerReach` 取上一拍 `target`，`startX = interceptX = 0`，`availableMs = 620`，`power = 0.45`，`round = 1`，`shot = 1…200`，`seed = imul(shot + 1, 0x9e3779b1) >>> 0`）：正向 96 拍、负向 104 拍；199 次相邻转换中有 130 次换边（65.3%），最长连续同侧 7 拍；该序列接回 199/200 拍。既不是固定左右轮流，也没有长时间单边。

## 4. 限制与待确认事项

- 参数是基于合成情景的首版手感值，没有真机或真人实验统计作为依据；`tests/ai.test.ts` 锁定的是当前固定种子下的确定性结果，不是对所有玩家/设备的普适保证。
- 模型是逐拍无记忆的：没有显式连续多拍疲劳、意图预测、对手习惯建模或多难度。连续大角度/重击的压力通过 `startX`（回位后的起点）、`interceptX`、`availableMs`、`power`、`short` 及种子体现；如果实时系统不更新这些输入，模型无法凭空恢复历史。
- 移动只建模横向一维：反应后恒速，不含加速/减速、二次启动、纵向步法或球拍高度；只处理触球点 `interceptX`，不检查过网、弹起合法性或球是否已出界；默认 Codex 传入的 `availableMs` 已包含弹起阶段且单位正确。
- 失误随机数由每拍种子给出，同一输入的失误可复现；换 `round`/`shot` 会改变种子混合结果。压力只是概率模型，可能出现连续失误或长时间不失误的种子段，属于随机统计的正常尾部。
- 落点模式概率不随压力、力度或回合数变化；`target` 在 `signBase = 0`（所有横向线索为零）时为 0，这是镜像对称的必然结果。第一拍发球目标通常非零，实际回合中会持续产生非零站位。
- 极端/非有限输入会被钳制到有限范围（`power`、`playerReach`、`availableMs`、位置都有安全界）；这是防崩溃策略，不代表真实物理。`availableMs < 140 ms` 一律判漏，可能需要在真机确认 140 ms 这个门槛是否合适。
- `availableMs` 是外部输入，不由本模块从球路重新计算；短球的过网保护、实际 `startX` 由飞行/回位决定，真机集成后的接球率可能与本表略有偏差，需用实际输入回放确认。

## 5. 真机测试与后续调参建议

1. **固定基线：** 每次改参数前保存当前 `AI_PARAMS`。运行 `npm.cmd test -- tests/ai.test.ts` 确认 11 项性质/统计测试；运行 `npm.cmd run typecheck` 和 `npm.cmd test`。测试中的固定种子计数表和本文档表必须一起更新，避免代码与文档漂移。
2. **调参顺序：** 先调 `moveSpeedMps`、`reactionBaseMs`、`reactionPowerMs`、`reactionJitterMs` 这些决定“能不能到”的参数；再调压力权重与 `errorBase`/`errorPressureScale`/`errorPressureExponent` 决定“可达但失误”；最后调 `target*` 决定落点和回合观赏性。
3. **手感目标：** 想提高对拉长度，优先小幅提高 `moveSpeedMps`（例如 0.05–0.1 m/s）或降低 `errorPressureScale`，不要直接大幅提高 `errorMax`；想更容易突破 AI，降低移动速度或提高 `pressurePowerWeight`/`pressureEffortWeight`；如果只是连续大角度太强，先调 `reactionPowerMs` 和 `reactionJitterMs`，保留普通中路软球的高接球率。
4. **落点：** 觉得总是左右交替，增大 `targetBodyChance` 或加入更多近中路比例（同步减小 `targetOpenChance`）；觉得总打单边，检查玩家站位与 `signBase`，或增大 `targetCenterMax`；避免把 `targetOpenChance + targetBodyChance` 调到接近/超过 1，也不要让幅度超过 `targetLimit`。修改抽签概率会改变固定种子的落点表与测试期望。
5. **真机验证清单：** 让玩家只打中路轻球，确认长时间对拉（预期几乎不失误）；交替打两侧大角度，观察接球率随力度升高而下降；测试浅球与深球、左右手/屏幕方向；检查漏接时球拍明显朝球移动但留有空隙、不会越过球或把台外触球裁到台内。记录每次 planner 输入（`startX/interceptX/availableMs/power/short/playerReach/seed`）与 `canReturn`、目标位置，用固定种子回放复现异常拍。
6. **待确认：** 140 ms 的最短可用时间、2.0 m/s 的横向速度、误差压力权重和空档/追身/近中路 50/28/22 的比例是否符合目标人群手感；若 Codex 后续支持多难度，建议保留 `planOpponent` 接口，仅换参数配置，不在本函数中加分支或状态。
