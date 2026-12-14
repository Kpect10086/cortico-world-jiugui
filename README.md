# 酒鬼女神的酒诡

Cortico World API 6。牌桌使用游戏内桥接，局外使用本地识字和游戏窗口导航。

[npm 安装包](https://www.npmjs.com/package/cortico-world-jiugui) · [GitHub 版本与校验文件](https://github.com/Kpect10086/cortico-world-jiugui/releases) · [桥接来源与许可](vendor/dgr/NOTICE.md)

让 Cortico 角色在《酒鬼女神的酒诡》中自主选酒、查验、出牌、喝酒和续局。牌桌用短文本报告局面。房间寻路等场景可按需发送游戏窗口小图，也可关闭图片。

## 安装前

- 需要 Windows x64、简体中文 OCR、.NET 8 x64 运行时、Node.js 22.15 或更高版本，以及支持 World API 6 的 Cortico。请自行安装 [Steam 游戏](https://store.steampowered.com/app/4150720/)。本版实测游戏版本为 1.0.1.3088。
- 安装 npm 包不会自动改动游戏。执行桥接安装命令会向游戏目录写入原生组件，包括 `version.dll`。桥接安装后，普通启动游戏也会加载它。请先备份存档，确认愿意加载该组件。自动游玩会正常推进存档，可能消耗游戏内资源。
- **自动模式需要 Persona 支持单步认知请求。** 本包附带 [接入示例](setup/game-decision.ts)，不附带完整 Persona、直播间扩展、OBS 配置或任何账号。没有该接口时可使用手动工具模式。示例中的角色名可自行调整。
- 原创部分沿用包清单的 `UNLICENSED` 标记。第三方组件按随附的各自许可证分发。

## 安装和使用

1. 在 Cortico 的扩展页输入 `cortico-world-jiugui@0.2.8`，安装后按宿主提示重启加载。也可从 GitHub 下载源码，安装依赖后用扩展页选择本地目录。请只选择一种安装方式。
2. 关闭游戏，进入已安装的包目录。首次使用时检查状态并安装桥接。以下命令通过 npm 临时提供 TypeScript 加载器，源码开发环境也可以用 `node --import tsx setup/bridge-manager.ts status` 等价执行。

```powershell
npm exec --yes --package=tsx@4.23.15 -- tsx setup/bridge-manager.ts status
npm exec --yes --package=tsx@4.23.15 -- tsx setup/bridge-manager.ts install
npm exec --yes --package=tsx@4.23.15 -- tsx setup/bridge-manager.ts status
```

3. 在 Cortico 启用「酒鬼女神的酒诡」，开启「允许操作游戏」。确认 Persona 接入后，打开[本地默认接手面板](http://127.0.0.1:7788/#/provider/world%3Ajiugui/play)，选择单局、两局或持续游玩。初次建议用 1792 × 1008 窗口。仅授权不会开局。

### 连续游玩与停止

同一场次复用游戏进程和连接，保留已用回合令牌，每局重新计算步数。确认等级后检查牌桌控件和角色交互状态，靠近吧台时复核交谈提示。持续模式最长 75 分钟，每局最多 480 步，实际受配置限制。可按 F8 或在面板中停止。手动交还保留游戏窗口，正常完成指定局数并稳定到达结算页后默认关闭游戏。

面板接手和点名开播的新游戏权限独立，默认都关闭。无续玩存档时，只有经过授权才会尝试新游戏。过场助手仅处理已知首场跳过提示，遇到无法识别的弹窗或覆盖、删除提示会停止。游戏更新后请先检查兼容性，已有其他桥接组件时不要强行覆盖。

游戏启动可能短暂显示窗口。运行中可切换前后台，接手期间会拦截该游戏进程发出的系统光标定位请求。最小化时仍可处理有效的原生请求，依赖画面的操作会等到窗口恢复。启用图片时，场景图会进入本地事件日志，并可能随当前请求发送到所配置的模型服务。

### 可选的直播联动

对接支持 jiugui 会话的 livecontrol 与 Persona 后，可使用由配套扩展实现的点名开播指令。直播预备、实际输出确认和接手须绑定同一场次。游戏包本身不会启动 OBS 或推流。

### 本地控制台

在包目录执行 `node setup/console.mjs status` 查看简报。将 `status` 换成 `play`、`playTwo` 或 `continuous` 会启动对应接手，`stop` 交还控制。默认连接本机 7788 端口。

### 房间导航

由接手面板或点名开播启动时，插件用 UINavigation 的 SavedEnhancedInputMappings 给探索场景临时增加 I J K L 镜头键。只在游戏未运行、没有自定义映射且对应键未占用时设置，保留原来的 WASD、鼠标和手柄。预先打开的游戏可能缺少这些键位。接手前备份 UINavigation.ini，进程退出并完成写回后核对内容再恢复。Cortico 意外停止时，下次加载会继续核对。如果检测到其他编辑，会保留备份和新设置。判断移动使用游戏画面位移。只有出现“返回吧台”才按 E。

选酒、手牌和选杯出现时，旧房间信息不能触发移动。酒池预览不完整时可读游戏窗口上的三瓶度数、双方醉酒度及余额。读不清的数字显示为问号。若当前选酒面板没有原生动作，只在三处文字同时存在、右侧“就是它了”确实高亮时允许确认香草选中的保留动作。无可靠报价不能付费。

## 信息与决策

- 玩家席只在获得接手权后启用 pet_play。单场直播在收到同一场输出核实回执后才授权。1 倍速度，不开透视雷达，不扮演梵，不修改醉酒度、游戏币、存档或规则。原生桥接在游戏内读取状态，局面传输使用有随机口令的本机回环。上游会处理游戏内部数据，传给香草的杯位信息经过玩家视角筛选。未查杯只报概率、期望或注明推算。酒名须该杯已揭示，洗牌后旧状态不能沿用。
- 牌桌以短文本传给单步认知，最多 1250 字符，输出上限由配套 Persona 设为 48 token。每步长度按实际内容变化。显示规则、费用、醉酒度与上限、已知酒名、酒与牌关联、手牌等级与使用门槛、爆杯风险和候选估算。估胜用于参考，未经实战校准。控醉目标在不会被秒杀时约 20 至 30，双饮考虑拿特效或留高杯。硬币按玩家指定的正反效果在游戏内逐帧择时，效果仍需结合结算核对。
- 场景识别仅取游戏窗口。按需附小图，受「按需看场景」及模型支持限制。移动和交互限本游戏窗口。厕所回吧台使用已注册的门，关闭探索雷达。探索不允许购买或发起对决。自由转镜和全面搜物尚未覆盖。启动提示、无分支对白、已选牌的选杯操作与收尾可由本地执行器推进。
- 不接受删除、覆盖存档或设置确认。动作受回合、杯序和连接状态约束，结算用窗口再次核实。若游戏停在等级页或断线，查看最近状态后决定是否另行授权。

## 组件和卸载

游戏端组件会随该游戏普通启动一起加载。整场结束关闭回环服务。停用或删除 Cortico 扩展前，关闭游戏，在本包目录运行 `npm exec --yes --package=tsx@4.23.15 -- tsx setup/bridge-manager.ts remove`。该命令只处理校验匹配的受管组件。确认 status 显示未安装后可卸载 World。

部分代码和游戏桥接来自 [Unnori/cortico-world-dgr](https://github.com/Unnori/cortico-world-dgr)，保留 [MIT 许可](vendor/dgr/LICENSE) 与 [MinHook 许可](vendor/dgr/LICENSE-MINHOOK.txt)。详见 [来源和改动](vendor/dgr/NOTICE.md)。本包不含上游委托美术、游戏素材、游戏本体或存档。

## 宿主与开发

默认导出 WorldDefinition，World id 为 jiugui。使用接口见 [World 规范](https://github.com/Pal-AI-Lab/Cortico/blob/main/docs/worlds.md) 和 [扩展规范](https://github.com/Pal-AI-Lab/Cortico/blob/main/docs/extensions.md)。

配套示例见 `setup/game-decision.ts`。在 Persona 注册会话 GAME_DECISION，并用 gameDecision 包装已有 cognition，其他 World 走原来的入口。自动模式需要 Persona 接受 WorldHost.cognition.request 的无工具单步请求。任务按固定规则、分隔行 --- 和一帧文字传入。可选 @frame 行给出当前游戏图的 log 句柄。宿主决定是否附图及模型预算。独立 World 包不会替换其他机器的 Persona。普通宿主可选「手动工具模式」，按 jiugui_state 回执的 turn 与可用码调用 jiugui_act，每次只执行一步。jiugui_stop 交还控制权。手动模式的聊天历史及上下文预算取决于宿主。

Node 22.15+，在包目录运行 pnpm install、pnpm typecheck、pnpm test 和 pnpm build:web。回到框架目录执行 pnpm describe:extension 和 pnpm check:extension，参数为包目录。测试不启动游戏和 Bot。

停止接手并停用 World 后可从 WebUI 卸载。移除配套的短会话时，在本机 Bot 的 index.ts 中撤销 game-decision.ts 的导入、GAME_DECISION 会话登记和 gameDecision 包装，再移除独立文件。保留其他修改。
