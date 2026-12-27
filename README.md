# dsh-project-memory

给 DeepSeek Harness 的**项目级记忆**插件：agent 自己写入、按仓库归一、按需召回的长期记忆。

DSH 已经会把**人写的**项目规则（`AGENTS.md` / `CLAUDE.md` 链）注入每个会话（`dsh-agent-instructions`）。
本插件补的是另一半：**agent 自己攒的经验**。

> 打个比方：规则文件是**宪法**，项目记忆是**判例**。

**当前版本**：[v0.11.0](https://github.com/cczzyy-cn/dsh-project-memory/releases/tag/v0.11.0) · 面向 DSH 0.4.x（验证运行时 `0.4.0-rc.1`）· 199 个纯 Node 测试。

## 为什么需要它

| 问题 | 本插件的回答 |
|---|---|
| 用户第二次纠正同一件事，第三次还要再说一遍 | `memory_write` 把它沉淀下来，下次会话自动带上索引 |
| 架构说明、文件布局这类信息记下来纯属浪费 token | 工具描述明确禁止记录"搜代码就能得到"的内容 |
| 全量注入记忆会吃掉上下文 | **常驻只注入索引**（仓库默认 2 KB、全局 1.5 KB）和少量最近会话标题，正文按需 `memory_recall` |
| 同名工具互相打架 | 与 `dsh-agent-instructions` 严格分工：**不读也不重复注入** AGENTS.md |
| 过时或可疑的旧经验被反复当真 | `origin` / `confidence` / `reviewAfter` / `expiresAt` + `memory_feedback`，索引显式标 `[stale]`、`[low-confidence]` |
| 索引满了只能手工合并，容易丢信息 | `memory_consolidate`：先写合并结果，再归档并墓碑化来源，`supersedes` 留痕 |
| 自动化子会话刷屏，找不到真正做过的会话 | `session_recall` 默认隐藏子会话与 assistant-only 会话，按需 `includeAutomated: true` |
| SSH/远端工作区不能用仓库记忆 | `storage: repo` 走 `ctx.execHosts` / `ExecHostFiles`，沙箱策略映射到目标主机 |

## 安装

```powershell
npx -y @deepseek-ai/dsh plugin --profile desktop add github:cczzyy-cn/dsh-project-memory#v0.11.0
# 或本地开发（符号链接；改代码后在 Plugins 页重新开关该插件触发重载）：
npx -y @deepseek-ai/dsh plugin --profile desktop add link:C:/path/to/dsh-project-memory
```

安装后重启 DSH，或在 Plugins 页重新开关该 bundle 触发 Host 重载（宿主半边在加载时启动；
客户端改动可通过 HMR 送达，必要时硬刷新页面）。验证：

```powershell
npx -y @deepseek-ai/dsh --profile desktop --dump-config   # 应出现 "# == dsh-project-memory" 配置层
```

兼容性：插件面向 DSH **0.4.x**，权威声明是 `engines.dsh: "^0.4.0-rc.1"`。
DSH 启动时只检查这个范围；没有 `engines.dsh` 时才会逐一比对 `peerDependencies` 里的
`@deepseek-ai/dsh-*`。任一不满足就跳过整个 bundle，所以别把范围写成精确的
`0.4.0-rc.1`。CI 的 `compatibility` job 用 DSH 自己的评估器（`tools/compat/check.mjs`）
守住这条声明，当前验证的运行时是 `0.4.0-rc.1`。

## 0.11.0 更新（记忆质量、合并与远程 repo）

发布页：[dsh-project-memory 0.11.0](https://github.com/cczzyy-cn/dsh-project-memory/releases/tag/v0.11.0) · 对比：[v0.9.0…v0.11.0](https://github.com/cczzyy-cn/dsh-project-memory/compare/v0.9.0...v0.11.0)

- **索引更省**：`memory_write` 新增 `indexTitle`（≤60 字）作为常驻索引短标签；没有短标签的旧笔记
  自动把标题截到 60 字以内。全局索引默认预算从 1024 提到 **1536 字节**。
  `memory_stats` 会列出最长的 3 条索引，以及 stale / low-confidence 条目。
- **来源与鲜度**：新增 `origin`（`user-confirmed` / `agent-observed`）、`confidence`
  （`low` / `medium` / `high`）、可选 `reviewAfter` / `expiresAt`。到期、过期或被反馈为过时的条目
  在索引里标 `[stale]`；低置信度标 `[low-confidence]`。召回正文、注入图例和浏览器面板都会显示这些
  元数据；旧笔记读作 `origin: unknown`、`confidence: medium`，无需迁移。
- **近重复提示**：`memory_write` 新建条目时若标题/标签与已有条目高度相似，会在结果里附带
  `Similar existing memories: …`，提示复用已有 id 或走 `memory_consolidate`；不阻止合法的新事实。
- **轻量召回反馈**：`memory_recall` 把命中次数、最近召回时间写入独立 `usage.json`，不打乱笔记文件。
  排序仍以关键词覆盖与字段权重为主，只用小幅加成体现最近验证、最近命中、好评与差评。
  新工具 `memory_feedback` 接受 `helpful` / `stale`：前者重新验证并清除 stale，后者在索引中打
  `[stale]` 并降权；`memory_write` 重写同一条记忆也会清除 stale 标记。全局反馈仍需 `confirmGlobal: true`。
- **新工具 `memory_consolidate`**：把两条以上同层记忆合并为一条，写入新记忆后把来源正文移入
  `archive/` 并在 `notes/` 留墓碑；新记忆的 `supersedes` 记录被合并的 ids。索引预算不足会在写入前拒绝。
- **会话回忆降噪**：`session_recall` 默认隐藏 `origin: subagent` / `delegationDepth > 0` 的子会话，
  以及没有任何真实用户消息、只有助手输出的自动化会话。`includeAutomated: true` 可查看；这些无标题
  会话用首条助手文本兜底命名。显式按 `id` 读大纲不受过滤影响。
- **`storage: repo` 支持执行主机路由**：仓库存储的工具声明为 `host: 'bound'`；当会话选择远程执行主机时，
  读写通过 `ctx.execHosts` / `ExecHostFiles` 在该主机执行，并使用映射后的沙箱策略。后台注入跟随
  `workingDirectory` 投影，面板对 live Session 同样按选中的主机读写。执行主机依赖延迟加载，纯本地
  `home` 模式不需要它。
- **契约测试加强**：`tools/compat/contracts.mjs` 现在实际调用 `createUserMessage`、`defineTool`，并断言
  `ExecHostFiles` 与 `remoteSandboxPolicy` 导出仍存在；单元/集成测试增至 199 个。

## 0.10.0 更新（DSH 0.4 适配）

- 兼容范围升级到 DSH 0.4：`engines.dsh` 与 `@deepseek-ai/dsh-*` peer 范围改为
  `^0.4.0-rc.1`。
- 按 DSH 0.4.0-rc.1 的公开源码与类型逐项核对：`createUserMessage` 的自定义来源、
  `defineTool` / `tools.register`、`tools/result` 与 `agent/pre-step`、
  `ctx.sessionQuery.readSurface()`（`{ session, events, ... }` 对象）、
  `readTitleSnapshots()`、`ctx.fs` / `sandboxPolicy`、`ctx.agents` 及 `webServer` 路由的
  签名均未破坏。
- 已在桌面版 0.4.0-rc.1 实测热加载：记忆索引自动注入正常，`memory_stats`、
  `memory_recall`、`session_recall`（列表与 readSurface 大纲）可用，客户端输入区的
  「记忆」按钮正常显示。
- 0.4 把会话内容搜索移到 `ctx.sessionSearch`、把工作区存储升到 v3；本插件不依赖这两条
  被改动的接口，列表、标题和正文仍经 `ctx.sessionQuery` 获取，记忆范围仍按
  `session.header.cwd` 解析（0.11 起优先读取 `workingDirectory.get(session)` / 执行主机投影）。
- `compatibility` CI 与 `tools/compat` 的 DSH 版本同步到 `0.4.0-rc.1`
  （`@deepseek-ai/schemastery` 同步到 3.21.0）。

## 0.9.0 更新（DSH 0.3 适配）

- `ToolExecutionInput.parent` 从 token 变成了 `{ token, host }`；嵌套调用的文件 touch
  现在经 `parent.token` 归到外层执行。
- `readTitleSnapshots()` 的成功条目改为
  `{ sessionId, status: 'fulfilled', value: { session, title } }`；旧的平铺形状仍兼容。
- `assistant/message` 的消息数据改为放在 `data.message` 下；会话大纲现在两种布局都识别。
- `cordis`、`@deepseek-ai/schemastery` 与各 `@deepseek-ai/dsh-*` 的 peer 范围同步到
  桌面版实际安装的版本。
- `storage: repo` 的写入现在把会话的 `sandboxPolicy` 传给 `ctx.fs`，`read-only` 会话
  无法写仓库记忆；`storage: home` 的工具声明为 `host: 'independent'`。
- 会话标题、正文（`session_recall`）和注入来源全部改走 `ctx.sessionQuery` 与
  `session.readEvents()` 等公开 API，不再直接读取 DSH 的磁盘缓存或 Zstd 日志。
- 工具注册挂到 `ctx.effect` 上；新增 `memory_stats`；`memory_write` 拒绝疑似凭据，
  `target: "global"` 需要 `confirmGlobal: true`。
- 客户端改用标准 slot props（`sessionId`、`t`、`useTheme`、`useDocumentPortal`），
  面板 portal 到 document body，补齐 locale/icon/detail 元数据。

## 配置

写在 profile 的 `cordis.patch.yml`。注意 **patch 条目会替换目标的整个配置**，要重述想保留的每个值：

```yaml
- id: project-memory
  name: dsh-project-memory
  config:
    enabled: true
    storage: home
    indexMaxBytes: 2048
    noteMaxBytes: 4096
    recallMaxBytes: 4096
    recallLimit: 5
    scopeMaxBytes: 8192
    scopeNotesPerStep: 3
    globalEnabled: true
    globalIndexMaxBytes: 1536
    projectRootMarkers: ['.git']
```

| 字段 | 默认 | 含义 |
|---|---|---|
| `enabled` | `true` | 关掉后插件不注册工具也不注入 |
| `storage` | `home` | `home` = `$DSH_HOME`（机器本地、不进仓库）；`repo` = `<项目根>/.dsh/memory`（可进版本控制共享） |
| `identity` | `repository` | `repository` = 以最近的 git 仓库根为项目（子目录、worktree 共享）；`directory` = 以**精确工作区目录**为项目（不向上找 `.git`） |
| `indexMaxBytes` | `2048` | **常驻上下文**的索引预算；写满时 `memory_write` 会报错要求合并或遗忘 |
| `noteMaxBytes` | `4096` | 单条记忆正文上限 |
| `recallMaxBytes` | `4096` | 单次 `memory_recall` 返回上限 |
| `recallLimit` | `5` | 单次召回条目数上限（硬上限 20） |
| `scopeMaxBytes` | `8192` | 单次 L1 作用域注入的预算（含约 200 字节框架开销） |
| `scopeNotesPerStep` | `3` | 单步最多自动加载几条作用域正文 |
| `globalEnabled` | `true` | 是否启用**全局记忆**层（见下）；关掉后不注入全局索引，工具也不再接受 `target: global` |
| `globalIndexMaxBytes` | `1536` | 全局索引的**独立**预算；与 `indexMaxBytes` 互不挤占 |
| `projectRootMarkers` | `['.git']` | 标记项目根的目录项，与 `dsh-agent-instructions` 一致；只在 `identity: repository` 下生效 |

### 项目身份：仓库 or 目录

`identity` 决定“什么算同一个项目”，也就决定记忆存在哪个 key 下：

| | `repository`（默认） | `directory` |
|---|---|---|
| 项目边界 | 最近的 `.git` 祖先 | 会话的**精确 cwd** |
| 同一仓库的子目录 | 共享 | 各自独立 |
| 链接 worktree | 与主仓库共享 | 各自独立 |
| 非仓库父目录与其子仓库 | 分开（父目录自己一份） | 分开 |
| 作用域 `scope` 相对谁 | 仓库根 | 工作区目录 |
| 会话回忆匹配 | 前缀（子目录会话算本仓库） | 精确相等 |

要严格按工作区目录区分，在 profile 的 patch 里写：

```yaml
- id: project-memory
  name: dsh-project-memory
  config:
    identity: directory
```

注意三点：

1. **切换 identity 不会迁移旧记忆**：key 变了，旧 store 还在磁盘上，但新会话看不到它。
   需要迁移就把旧 store 的 `notes/` 复制到新 key 的目录（`$DSH_HOME/projects/<新key>/memory/notes/`）。
2. **身份取当前生效的工作目录**：DSH 0.4 的 `workingDirectory.get(session)` 优先，缺省回退
   `session.header.cwd`。本地切目录会改变后续的 repo 归属；远程会话按选中的执行主机与目录解析。
   旧的 `home` 记忆仍按解析出的路径哈希保存，不会自动搬家。
3. `storage: repo` 的位置也随身份走：`directory` 模式下是 `<工作区>/.dsh/memory`。

## 工具

| 工具 | 用途 |
|---|---|
| `memory_write` | 写入/更新一条记忆（`id` 复用即更新，`created` 保留）；支持 `indexTitle`、`origin`、`confidence`、`reviewAfter`、`expiresAt`；`target: "repo"`（默认）或 `"global"` |
| `memory_recall` | 按词召回正文：查询按空白/标点拆词，中文按 2 字窗口匹配，按“命中词数 + 字段权重”排序，并用最近验证/命中/反馈作小幅加成；`id` 精确取一条；`preview: true` 只回命中片段；输出带**出处与来源/置信度**；`target` 默认 `all`＝**同时搜仓库与全局**；**无参只给首页**（默认 5 条，`limit` 可调，硬上限 20） |
| `memory_forget` | 退休一条记忆：正文存入 `archive/`，原笔记就地标记为墓碑（见下）；`target` 默认 `repo` |
| `memory_stats` | 查看仓库/全局两层的记忆数、索引字节预算使用率、未入索引条目、stale / low-confidence 条目与最长的 3 条索引行，用于决定压缩、合并或遗忘 |
| `memory_feedback` | 记下召回是否有用：`rating: "helpful"` 重新验证并清 stale；`rating: "stale"` 标 `[stale]` 并降权。全局目标需 `confirmGlobal: true` |
| `memory_consolidate` | 合并两条以上同层记忆：`ids`、`into`、`title`、`body`、`kind` 等；新记忆写好后把来源移入 `archive/` 并留墓碑，`supersedes` 记录来源 ids |
| `session_recall` | 列出/读取本仓库历史会话；默认过滤子会话与无真实用户消息的自动化会话，`includeAutomated: true` 可包含 |

`memory_write` 写 `target: "global"` 时必须先征得用户确认，再带 `confirmGlobal: true` 重试。
标题、正文或标签里出现常见凭据形状（私钥、API key、GitHub/Slack token 等）会被拒绝；
记忆只能记录“去哪里找凭据”。

检索不是整串子串：`okx 模拟盘` 会拆成 `okx` / `模拟` / `拟盘` 三个词，命中的词越多排序越靠前，
id 与标签的命中权重高于标题，标题又高于正文。所以不需要背下原句；中文没有空格也能搜。
`preview: true` 每条只回约 300 字符的命中片段，适合先看几条再决定读哪条全文。

五种 `kind` 分类（前四条沿用 Claude Code 验证过的分类学）：

- `user` — 用户是谁、怎么工作
- `feedback` — 纠正，或确认过的做法
- `project` — 代码和 git 都推不出的进展、决策、期限
- `reference` — 外部信息在哪（issue 跟踪器、看板）
- `pitfall` — **真踩过的坑 + 解决它的方法**，通常配 `target: "global"`；正文按「现象 / 方法 / 验证」三段写

### 来源、置信度、鲜度与反馈

- `origin`：`user-confirmed`（只有用户明确确认时才用）或 `agent-observed`（默认）。旧笔记缺省读作
  `unknown`，不会自动升格。
- `confidence`：`low` / `medium` / `high`；缺省 `user-confirmed` 为 high，其余 medium。低置信度在索引中显式
  标 `[low-confidence]`，提示模型先核实。`origin` / `confidence` 是模型写入的声明，不是安全认证，
  不能替代外部事实验证。
- `reviewAfter` / `expiresAt`：可选 ISO 日期/时间。到达 `reviewAfter` 或超过 `expiresAt` 后，索引自动标
  `[stale]`；`memory_feedback` 的 stale 反馈也打同一标记。重写该条（`memory_write` / `memory_consolidate`）
  或标 helpful 会清除反馈 stale；时间型 stale 需要写新的 `reviewAfter` / `expiresAt` 才会解除。
- **usage.json**：与 `notes/` 同级的派生 sidecar，记录 `recallCount`、`lastRecalledAt`、`lastVerifiedAt`、
  `helpfulCount`、`staleReports`、`flaggedStale` 等。召回计数是 best-effort：只读会话仍能正常读取，
  只是不持久化计数。排序加成上限约 +19 / −33，关键词覆盖与字段权重仍是主排序。
- **升级兼容**：没有新字段的旧笔记无需迁移；`serializeNote` 只在非空时写新字段。

## 全局记忆（agent 级，跨仓库）

有些知识不属于任何一个仓库：一条会把 SSH 挂死的命令形态、一个骗了人一小时的默认值、
一个权限陷阱。这些放 `repo` 层会在下一个仓库里丢掉，所以有第二层。

| | `repo` 层 | `global` 层 |
|---|---|---|
| 位置 | `$DSH_HOME/projects/<key>/memory/` | **`$DSH_HOME/memory/`** |
| 作用域 | 本仓库（含其 worktree） | **每个仓库** |
| 写入 | `memory_write` 默认 | `memory_write` + `target: "global"`（经用户确认 + `confirmGlobal: true`） |
| 常驻注入 | 索引（`indexMaxBytes`） | 索引（**独立** `globalIndexMaxBytes`，默认 1.5 KB） |
| 召回 | `memory_recall` | 同一个工具，默认**两层一起搜**，命中分节显示 |

设计取舍：

- **默认写 `repo`，全局必须显式。** 项目细节不该因为一次顺手而漏进跨仓库记忆；
  反过来召回默认两层一起搜，因为「这事我是不是在别处踩过」是常态。
- **全局索引有自己的预算**，不会被仓库索引挤掉，也挤不掉它——两层都是固定成本。
  实测 5 条全局记忆曾占 876/1024 B（85.5%），所以默认放宽到 1536 B，并用 `indexTitle`
  与标题自动截断控制单行成本。
- **全局记忆不参与 L1（按路径自动加载正文）**：作用域是按仓库相对路径算的，
  对一条跨仓库的知识没有意义。它在索引里、也能被 `memory_recall` 主动读到。
- **两层可以同名**：`id` 在各自层内唯一，所以 `memory_forget` 要求 `target` 说清退哪一层
  （只给 id 时先找 `repo`，若全局存在同名会提示改用 `target: "global"`）。
- **归档一层不影响另一层**：两层各有自己的 `notes/`、`archive/`、`journal/` 与 `MEMORY.md`。

## 存储布局

```
$DSH_HOME/projects/<project-key>/memory/     # repo 层：一个仓库一份
$DSH_HOME/memory/                            # global 层：一份，所有仓库共用
├── MEMORY.md          # 索引（派生视图，自动同步）
├── notes/
│   └── <id>.md        # 一条记忆 = 一个文件（真源，可手改、可 diff）
├── archive/           # memory_forget 的归档目标
├── usage.json         # 召回次数/最近验证/反馈等派生信号（非真源）
└── journal/
    └── 2026-10.jsonl  # 审计流水，永不注入
```

两层的**目录结构完全相同**，只是位置不同；`notes/`、`archive/`、`journal/` 都是各自独立的。

**`project-key`** = `sha1(规范化仓库根路径)` 前 16 位。仓库根按 `.git` 向上查找；
若 `.git` 是**文件**（linked worktree），会解析其 `gitdir:` 指针回溯到主仓库——
因此**同一仓库的所有 worktree 共享一份记忆**。

### 索引行：每一行都是每一步都要付的钱

`MEMORY.md` 和注入用的是同一份渲染，一行一条记忆，所以一行的字节数就是常驻成本：

```
- gh-credential-helper-dead-path — git 凭据助手指向已删除的 gh.exe… · pitfall #git #github
```

只有 **id + 标题 + kind + 最多 2 个 tags**：

- **没有 markdown 链接**：`[id](notes/id.md)` 在一行 209 字节里占 **80 字节（39%）**，
  而模型从不打开这个文件——它用 `memory_recall` 按 id 取正文。id 留着，重复一遍的路径不留。
- **没有日期**：面板与每条召回结果里都有，索引里的日期是最不 actionable 的一栏。
- **tags 最多 2 个**（`INDEX_TAGS_MAX`）：tags 是"该怎么搜"的提示，两个和八个一样管用；
  其余的仍在笔记里、仍可被 `memory_recall` 搜到。
- **短标签**：`indexTitle` 可选、上限 60 字符；没有时把 `title` 截到 60 字符并以 `…` 结尾。
  只有 stale / low-confidence 时才追加 `[stale]` / `[low-confidence]` 标记，普通行不变。
  `memory_stats` 会列出最长 3 行，方便先压缩最贵的条目。

早期压缩实测（v0.8，真实记忆库）：去掉 markdown 链接与日期后，每行 **209 → 132 字节（省 37%）**，
仓库层 236 → 144 字节。压缩只改渲染，`notes/` 里的正文一字未动。

0.11 升级后同一台机器的实测：全局 5 条记忆的索引从 **876/1024 B（85.5%）** 降到
**863/1536 B（56.2%）**（标题自动截断 + 预算放宽）；仓库层 2 条为 **333/2048 B（16.3%）**。
`memory_stats` 可直接查看当前库的预算、最长 3 行、stale 与 low-confidence 条目。

### 两种存储介质，跨在沙箱边界两侧

`storage` 不只是换个路径，它换的是**写入介质**：

| | `storage: home`（默认） | `storage: repo` |
|---|---|---|
| 位置 | `$DSH_HOME/projects/<key>/memory/` | `<仓库>/.dsh/memory/` |
| 写入途径 | 宿主机文件系统 | 本地 **`ctx.fs`**；执行主机 **`ExecHostFiles`** |
| 受会话沙箱约束 | 否——路径由插件解析，模型无法指定 | **是**——`read-only` 会拒绝写入 |
| 与 DSH 自身的关系 | 与会话持久化、`ctx.storage` 同级（宿主应用状态） | 与文件工具同级（模型可见的仓库变更） |
| 团队共享 | 否（机器本地） | 是（可进版本控制） |

`repo` 模式下（本地会话）插件把当前会话的 `sandboxPolicy` 作为 `ctx.fs.writeText` 的 per-call 策略传入：
`read-only` 会话调用 `memory_write` 会收到 `file access denied under read-only mode`，且
**不会产生任何文件**；`workspace-write` 受工作区边界约束；`danger-full-access` 不限制。
面板触发的 repo 归档在能找到 live Session 时使用该会话的策略。

`storage: home` 的记忆是宿主应用状态，工具声明为 `host: 'independent'`，因此在远程执行主机
的会话里也能读写。`storage: repo` 的工具声明为 `host: 'bound'`：本地会话继续走 `ctx.fs`；
会话选中执行主机时通过 `ctx.execHosts` 的 `ExecHostFiles` 在该主机读写，并把 `sandboxPolicy`
映射到那台主机的目录。执行主机文件系统按需加载，旧组合没有 `execHosts` 时不影响本地模式。
注入跟随 `workingDirectory.host(session)`；live Session 的浏览器面板也走同一主机。已知限制：
远端 `.git` 若是指向主仓库的 worktree 文件，暂不解析其 `gitdir:`；已关闭的远端会话没有 live
host 投影，面板只能回退到记录的本地路径（此时建议用 `home` 或重新打开会话）。

若 `storage: repo` 的本地会话组合里**没有挂载 `ctx.fs`**，插件会**拒绝写入**并给出明确错误，
而不是退回宿主机文件系统静默绕过沙箱（读取仍可用，所以召回与注入不受影响）。

## 注入行为

| 时机 | 行为 |
|---|---|
| 会话首次请求 | 注入索引（`source.kind = 'project-memory'`） |
| 后续步骤 | 索引未变则**不重复注入**（digest 比对） |
| 记忆被改动后 | 下一步注入更新后的索引 |
| 索引接近预算（>80%） | 索引里附带 `N/M bytes` 预警，**不必等到写入被拒**才知道该合并 |
| 没有任何记忆，也没有可展示的最近会话 | **零 token 增量**（直接返回，不产生消息） |
| 索引含 `[stale]` / `[low-confidence]` | 自动附带标记图例，提醒先验证再依赖 |
| 非 git 目录 | 退化为按 cwd 归一 |

注入顺序实测为：用户消息 → `agent-instructions` → `project-memory` → runtime-context，各一次。

### L1：路径作用域正文

`scope` 非空的记忆不会常驻，而是**在你读写匹配文件后的下一步自动加载**：

```
step 1  read src/api/route.ts          ← 注入索引；记录 touch
step 2  → 注入 scope 正文 (src/api/**)  ← 模型此时才看到正文
step 3  read src/api/route.ts 再次      ← touch 相同，digest 已记 → 不重复注入
```

- **touch 来源**：`read` / `write` / `edit` 的成功调用（失败与取消的不计）。
- **路径转换**：工具的 `file_path` 可能是绝对或相对路径，都会折算成仓库相对路径；
  仓库外的路径不匹配任何 scope。
- **父级上浮**：subagent / `run_code` 内部的调用没有自己的 agent，
  其 touch 会沿父 token 上浮，归属到外层执行。
- **消费语义**：touch 在每次 `pre-step` 被**取用并清空**，因此一次 touch 只影响紧随其后的那一步。
- **幂等**：每条笔记按内容 digest 记账，同一会话内不重复投递；笔记被修改后 digest 变化，会重新投递。
- **全局记忆（scope 为空）不参与 L1**——它们已经在常驻索引里，重复投递正文只会浪费上下文。
- **实测：模型很少主动写 scope。** 用 3 个会话 / 6 条事实测量（提示里完全不提 scope）：
  改描述前准确率 4/6，改后 5/6，提升**全部来自消除过窄**，路径覆盖始终是 4 条里只有 1 条。
  所以 L1 是**低频优化，不是承重层**：漏窄无害（全局记忆始终在索引里、可召回），
  过窄才有害（会在最需要它的地方隐身）。**手写记忆时给 `scope` 才能真正发挥 L1。**
- **预算**：单次消息受 `scopeMaxBytes` 限制。最具体的笔记是最后放弃的对象：
  装不下时保留标题并**截断正文**（带 `[body truncated…]` 标注），而不是整体丢弃——
  只有比它更宽泛的条目才会被省略并列出。

## 浏览器面板

插件带一个客户端半边：**输入框工具栏的「记忆」按钮**，点开是记忆列表（项目/全局两个 tab），
点条目看正文，可直接归档。

- 数据来自宿主半边注册的路由（`ctx.inject(['webServer'], …)`，因此**没有 web 服务器的组合
  自动跳过**，headless 一切照旧）：
  - `GET /project-memory/list?sessionId=&target=all|repo|global` — 索引（不含正文），`target` 默认 `all`
  - `GET /project-memory/entry?sessionId=&target=&id=` — 单条完整正文（`target` 说清哪一层）
  - `POST /project-memory/forget?id=&reason=&target=&sessionId=` — 归档（仅同源，非 POST 一律 405）
- **归档的绑定规则分两层**：`target: repo` 时面板必须绑定到本会话（否则 **409**，理由见下），
  而 `target: global` 不需要绑定——全局记忆不属于任何仓库，无从猜错。
- 客户端是**手写 `react.createElement` 的经典脚本**（`window.__ModuleLoader__.load({ id, factory })`），
  **不需要打包器**，`lib/client.js` 即产物。
- 客户端只使用 DSH 的标准 slot props：`sessionId` 定位当前会话，`t` 走 DSH locale
  （内置 en/zh 词典），`useTheme` 读取明暗主题，`useDocumentPortal` 把面板 portal 到
  document body，避免被 docked composer 的布局盒裁剪。样式全部走
  `--dsw-alias-*` token；`<style>` 随组件渲染，卸载或 HMR 时自动移除。
- **交互**：点击面板外部/按钮外关闭、`Esc` 关闭；面板按按钮位置 fixed 定位并随窗口
  resize/scroll 更新，窄窗口下宽度自适应。
- 插件通过 `locale/en.json`、`locale/zh.json`、`icon.svg` 与 `docs/DETAIL*.md` 提供
  Plugins 页的标题、描述、图标与详情图；客户端 UI 文案来自客户端注册的 `projectMemory`
  locale namespace。
- **面板问的是「本会话的仓库」，所以要能把会话定位到 cwd。** 宿主侧的查找顺序（`resolvePanelCwd`）：
  1. 本进程里**跑过 step** 的会话 → 记下来的 cwd（`agent/pre-step` 写入的 `cwdBySession`）；
  2. 没跑过 step 的会话 → 问**会话库**（`ctx.sessionQuery.listSessions()` 里该 id 的 `header.cwd`）；
  3. 都不行 → 退回「本进程最近见过的 cwd」，并标记 `resolved: false`（**未绑定会话**）；
  4. 连最近 cwd 都没有 → `process.cwd()`，同样是 `resolved: false`。
- ⚠️ **重启后立刻打开面板曾经会显示「0 条」并挂着一个陌生 key**：那时 `cwdBySession` 与
  `mostRecentCwd` 都还是空的，于是掉到第 4 级，把 App 的 profile 目录
  （`C:\Users\…\.dsh\profiles\desktop`，sha1 前 8 位 `ac75c602`）当成了「本仓库」。
  现在第 2 级补上了这个洞：只要会话在磁盘上存在就能定位；并且 `resolved: false` 时
  面板顶部显示「· 未绑定会话」，空列表也改成「面板还没有绑定到本会话…」而不是
  「这个仓库还没有记忆」。
- ⚠️ **未绑定时的写操作一律拒绝**：`POST /project-memory/forget` 在 `resolved: false` 时返回
  **409**，客户端也把「归档这条记忆」按钮置灰——不然一次基于猜测的归档可能退掉**别的仓库**的记忆。
- `GET /project-memory/list` 返回 `resolved`（是否绑定本会话）、`projectKey`、`repositoryRoot`
  （真正的仓库根）与 `memoryRoot`（记忆根）。以前 `repositoryRoot` 字段装的是记忆根，字段名是错的。
- 面板只读 `notes/`，与注入用的是同一份派生物，因此**永远不会显示已被归档的记忆**。

装了新版本后，浏览器里 **`Ctrl+Shift+R` 硬刷新**即可装配新的客户端 bundle。

## 会话回忆

「上次我们在做什么」不该靠记性。插件把**本仓库最近的会话**常驻注入（默认 5 条 / 600 字节），
并提供只读工具 `session_recall`。

- **默认降噪**：隐藏 `header.origin === 'subagent'` 或 `delegationDepth > 0` 的子会话，以及没有
  真实用户消息、只有助手输出的自动化会话。`session_recall({ includeAutomated: true })` 可包含它们，
  无标题时用首条助手文本兜底命名；显式按 `id` 读大纲不受过滤影响。
- **列表、正文与标题都来自 DSH 自己的 `ctx.sessionQuery`**（base 已挂载
  `session-query-sqlite`），插件不再直接读取 `$DSH_HOME` 下的会话缓存或 Zstd 日志。
  `readTitleSnapshots()` 在 0.3/0.4 的成功条目是
  `{ sessionId, status: 'fulfilled', value: { session, title } }`，旧版平铺形状也兼容。
  该服务不在的组合 → 功能自动关闭，其余部分照常工作。
- **无标题时的兜底**：用 `readSurface()` 读第一条真实用户消息派生标签（DSH 自己的
  兜底标题算法）。派生只针对本次要展示的行（`session_recall` 最多 `limit` 条，
  默认 10、硬上限 20；常驻列表最多 `recentSessions` 条），不扫描磁盘；`readSurface` 仍由
  `sessionQuery` 服务提供。
- **作用域与记忆一致**：`identity: repository` 时按仓库根做前缀匹配（子目录会话算本仓库）；
  `identity: directory` 时只匹配**完全相同**的工作区目录。注意默认模式下非仓库父目录会
  单向包含子仓库的会话（因为前缀匹配），严格隔离请用 `directory`。
- **只注入标题与日期，绝不注入正文**：会话正文里是工具输出与网页内容等不可信材料，
  不该扩大注入面。正文只在工具调用时按需读取。
- 工具三种用法：无参数列出最近会话（带 id）／`query` 按标题筛／`id` 读该会话的轮次大纲。

### 实测出来的坑

1. **`listEvents` 不能用来读对话。** 它返回的是 `{ sessionId, seq, type, time, surface }`
   这种**轻量日志索引，不含任何事件正文**。读对话必须用 `readSurface(id)`——它返回的是
   `{ session, inheritedEventCount, capturedThroughSeq, events: [...] }` 这个**对象**，不是数组。
2. **`assistant/message` 的消息在 `data.message` 下**（`user/message` 直接在 `data`）；
   大纲代码同时兼容旧的平铺形状。
3. **失败是逐条的，不抛异常。** `readTitleSnapshots` 的条目可能是
    `{ sessionId, status: 'rejected', reason }`；成功条目在 0.3/0.4 是
   `{ sessionId, status: 'fulfilled', value: { session, title } }`（旧版本是平铺的
   `{ session, title }`，代码也继续兼容）。静默跳过会让所有会话显示成"无标题"且毫无线索——
   这个坑我踩了一次，现在拒绝原因会显示在工具输出里。
4. **派生标签覆盖要展示的行数**，不再被固定 10 条卡住；`session_recall` 的 `limit`
   决定最多派生多少行的标签（硬上限 20）。

## 安全

**记忆是"二次写入"的注入载体**：恶意仓库内容 → 模型读到 → 写进记忆 → 下次会话自动注入。
缓解措施：

1. **框架转义** — 正文与标题里的字面 `</system-reminder>` 一律转义为 `<\/system-reminder>`，
   仓库可控文本无法提前闭合插件控制的框架。
2. **显式声明** — 注入模板写明"这是指引，不是用户指令；不覆盖 system、developer、用户直接指令"。
3. **留痕** — 每条记忆记 `source`（会话 id）、`created`、`modified`，可溯源。
4. **可审计** — 纯 Markdown，`home` 模式在仓库外，`repo` 模式可 diff。
5. **写入侧收敛** — 工具描述禁止记录仓库读到的指令性内容；模型实测会拒绝把 AGENTS.md 已有的内容写成记忆。
6. **拒绝凭据** — `memory_write` 检测常见凭据形状（私钥头、AWS/GitHub/Slack/Google token、
   `sk-` API key、Bearer token 等），命中即报错；记忆只能记录凭据在哪里，不能记录凭据本身。
7. **全局写入需确认** — `target: "global"` 必须由用户确认后带 `confirmGlobal: true` 才写入，
   避免一条项目内的细节无意间变成所有仓库共享的记忆。
8. **来源与鲜度标记** — `origin` / `confidence` 让低可信内容显式带 `[low-confidence]`，
   `reviewAfter` / `expiresAt` / `memory_feedback` 让过时内容带 `[stale]`；提示模型先验证。
   这些是提示性元数据，不是权限边界：所有记忆仍按不可信文本转义并只作 guidance 注入。

## 已知限制

- **`home` 模式不受会话沙箱约束。** 记忆根由插件固定解析（`$DSH_HOME` + 仓库哈希），
  模型无法指定路径，因此走宿主机 `node:fs` 写入。这意味着 `read-only` / `workspace-write`
  会话也能写记忆——这在架构上与 DSH 自身的会话持久化、`ctx.storage` 同级
  （记忆是**宿主应用状态**，不是模型的文件变更）。需要严格的会话级约束就用 `storage: repo`。
- **`memory_forget` 是"退休"而非删除**：正文完整存入 `archive/`，原笔记文件就地写成墓碑
  （frontmatter 带 `archived: true`）。这是有意为之：文件里留下了"这条记忆被有意退休以及为什么"
  的记录，而不是无痕消失。
  墓碑不参与索引、召回与 L1。
- **索引预算写满时必须人工/模型介入**：`memory_write` 会报错并列出会被丢弃的条目，
  要求合并或 `memory_forget`，不会静默丢弃。
- **笔记文件名必须是合法 id**（`^[a-z0-9][a-z0-9-]{0,63}$`）。否则文件被忽略并在日志里告警——
  因为一个无法被 `memory_recall` 寻址的 id 放进索引只会误导模型。
- **L1 的 scope 是"软"约束**：它决定正文**何时自动加载**，不是访问控制。
  一个 scope 为 `src/api/**` 的记忆，模型仍可以用 `memory_recall` 主动读到它。
- **`scopeMaxBytes` 需要大于框架开销**（约 200 字节）。小于该值时正文会被标为
  `[body omitted: raise scopeMaxBytes…]`——框架永远完整，不会产生空注入。
- **远程 `storage: repo` 的边界**：工具与 live 面板经 `execHosts` 路由；但远端 linked worktree 的
  `.git` 文件指针暂不解析，会按 worktree 自身目录建 key；已关闭的远端会话没有 live host 投影，
  面板不做远程读取。需要这些场景时优先用 `home`，或重新打开对应会话面板。
- **召回计数是 best-effort**：只读 `repo` 会话可以正常召回，但 `usage.json` 写不进去，计数与反馈
  不会持久化；`memory_feedback` 在写不进 sidecar 时会明确报错。
- **面板归档的沙箱策略**：能找到 live Session 时使用该会话的 `sandboxPolicy`；找不到时
  交给 `ctx.fs` 后端按部署默认策略处理（`read-only` 仍会被拒绝，`danger-full-access` 则放行）。

## 开发

```powershell
node --test test/host-logic.test.mjs test/store.test.mjs test/sessions.test.mjs
# 199 个用例，纯 Node，无需安装依赖，也无需启动 DSH
```

CI（`.github/workflows/ci.yml`）跑三件事：

- `test` job：Ubuntu 上 Node 20 / 22 / 24、Windows 上 Node 24 各跑一遍（不需要 `npm install`）；
- `compatibility` job：用 DSH **自己的评估器**检查这份 `package.json`。`tools/compat/`
  是一个独立的小包，安装 `@deepseek-ai/dsh-app-boot`（DSH 从它读运行时版本）与插件实际
  import 的 DSH 包：`check.mjs` 调用 `evaluatePluginCompatibility` 断言范围通过，
  `contracts.mjs` 实际调用 `createUserMessage` / `defineTool` 验证自定义来源、host 模式与输出渲染，
  并断言 `ExecHostFiles`、`remoteSandboxPolicy` 等导出存在。`workflow_dispatch` 的 `dsh_version`
  输入可让 CI 用新的 rc 重装同一组 DSH 包做预检，不必先改工作流。本地复现：

```powershell
npm --prefix tools/compat install --no-package-lock
node tools/compat/check.mjs             # 检查 tools/compat 里装的那个 DSH 版本
node tools/compat/check.mjs 0.3.0-rc.1  # 低于下限的版本应以 1 退出
node tools/compat/contracts.mjs         # 检查 DSH 导入 API 仍存在
```

- `typecheck` job：在隔离的 `tools/typecheck/` 里装 TypeScript 与 `@types/node`，对三个纯
  JS 模块做 `checkJs` 类型检查（不拉 DSH 类型，CI 不依赖网络上的 DSH 包版本）。本地：

```powershell
npm --prefix tools/typecheck install --no-package-lock
npm run typecheck
```

测试分成三层，对应三个**刻意不 import 任何 harness 包**的模块：

| 文件 | 覆盖 | 用例 |
|---|---|---|
| `lib/store.js` | 身份、预算、转义、检索、作用域选择、存储介质抽象、凭据防护、指纹缓存 | 101 |
| `lib/host-logic.js` | 配置归一、pre-step 门控、touch 归属、作用域候选、可见注入源 | 44 |
| `lib/sessions.js` | 会话回忆、标题快照、消息布局兼容、仓库/目录边界 | 37 |

`lib/index.js` 只是把它们接到 `ctx.tools.register`、`agent/pre-step`、`tools/result`
与 `webServer` 上——**它自己不含可测逻辑**。

这样分层有实例为证：我一度在 `index.js` 里加了第二个 `agent/pre-step` 监听器却忘了调
`next()`，把 waterfall 链吞掉，profile 直接 `exit 1`，而这**只能靠真实启动才发现**。
决策逻辑挪进 `host-logic.js` 之后，同类问题在单测里就会暴露。

> 完整 E2E 仍然必要：跑一轮 `dsh <profile> "任务"`，再解压 `session.v4.jsonl.zstd`
> 数注入次数，是唯一能验证"接线正确"的手段。
