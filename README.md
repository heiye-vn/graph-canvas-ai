<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="GraphCanvasAgent（出图 AI）— 用自然语言改图的多图层 AI 编辑器，先拆成可确认的 LangGraph 执行计划，再落入结构化 Konva 画布与快照撤销栈">
</p>

<p align="center">
  <a href="#界面一览">界面一览</a> &nbsp;·&nbsp;
  <a href="#工作流与状态机">工作流与状态机</a> &nbsp;·&nbsp;
  <a href="#工程设计">工程设计</a> &nbsp;·&nbsp;
  <a href="#能力矩阵">能力矩阵</a> &nbsp;·&nbsp;
  <a href="#快速开始">快速开始</a> &nbsp;·&nbsp;
  <a href="#开发进度">开发进度</a>
</p>

**GraphCanvasAgent（出图 AI）** 是基于 **React 19 + FastAPI + LangChain/LangGraph + Konva + ARQ** 构建的多图层 AI 图像编辑工作台。

不同于“一句话抽盲盒”的单步生图工具，它把复合改图指令拆成**可确认的 LangGraph 执行计划**：模型先规划步骤并流式展示思考过程，点击「开始执行」才真正修改文档；所有图层改动写入 `LayerDocument` 结构化文档与整文档快照撤销栈，随时可撤回、对比与多尺寸交付。

---

## 界面一览

### 三栏沉浸式多图层工作台

左侧为自然语言对话与计划区（可拖拽调宽），中央为深色 `#131417` Konva 画布舞台与版本流水条，右侧为图层栈、变换滑杆、属性与编辑记录；顶栏覆盖裁剪、翻转、去背景、换背景、扩图、超分、调色、拆层、文字、点选与笔刷。

<p align="center">
  <img src="./assets/readme/screenshots/editor-workbench.png" width="100%" alt="三栏沉浸式多图层编辑器：左侧自然语言快捷指令，中间深色画布展示无线降噪耳机与版本流水条，右侧 4 层候选图层与变换滑杆">
</p>

### 核心交互场景

| 自然语言多步执行计划与文字图层 | 11 参数非破坏性实时调色与快照历史 |
| :---: | :---: |
| <img src="./assets/readme/screenshots/editor-agent-plan.png" width="100%" alt="AI 对话多步计划：输入换背景与添加文案指令，左侧展示已完成步骤卡片，中间画布渲染机械腕表，右侧展示文字图层与编辑记录"> | <img src="./assets/readme/screenshots/editor-color-grading.png" width="100%" alt="11 参数非破坏性调色：右侧展开明度、对比度、高光、阴影、色温、色调、饱和度、自然饱和度、锐化、清晰度、晕影滑杆与编辑记录"> |
| 复合指令自动拆解为有序工具步骤并保留每轮执行回执、审计与失败重试入口；支持文字图层画布直控与拍平导出。 | 拖动滑杆在离屏 Canvas 实时预览调色效果（保留透明通道不发黑），点击「应用」才写入文档并落入撤销栈。 |

| 流式素材库（含透明通道抠图） | 全链路用量与可观测数据看板 |
| :---: | :---: |
| <img src="./assets/readme/screenshots/workbench-assets.png" width="100%" alt="素材库 6 列流式网格：展示机械腕表、香薰蜡烛、黑白降噪耳机及带棋盘格透明背景的抠图成品"> | <img src="./assets/readme/screenshots/workbench-metrics.png" width="100%" alt="使用概览数据看板：统计任务成功率、平均耗时、每日任务柱状图、能力分布环形图、真实 Token 消耗折线图与失败记录"> |
| 按作品、投放尺寸、选区遮罩分类筛选，支持透明 PNG 抠图预览，并一键加载进多图层编辑器二次精修。 | 按用户视角统计任务成功率、平均耗时、出图数与服务商真实返回的 Token 消耗，缺数据时明确标注不估算。 |

<details>
<summary>展开查看：创作起点页（文生图 + 灵感预设 + 上传改图一屏）</summary>
<br>
<p align="center">
  <img src="./assets/readme/screenshots/workbench-create.png" width="100%" alt="创作页：自然语言提示词框、5 组电商与内容灵感预设、多比例与张数切换、本地拖拽上传及最近生成记录">
</p>
</details>

---

## 工作流与状态机

<p align="center">
  <img src="./assets/readme/workflow-agent.svg" width="100%" alt="LangGraph 人机协同状态机流程图：plan 流式规划校验、confirm_gate 人机确认中断、execute 同步工具与 ARQ 异步排队、observe 观察与最多两次 reflect 反思重规划，以及 SSE 思维链与 JSONB 快照事务">
</p>

- **人机确认即图中断**：`confirm_gate` 调用 LangGraph `interrupt()` 将完整状态经 Postgres Checkpointer 落库，进程重启不丢上下文；用户点击「开始执行」才通过 `Command(resume)` 断点续跑。
- **同步轻量 + 异步不阻塞**：图层变换、文字、调色等轻量工具直接同事务落库；抠图、换背景、扩图、超分、局部重绘与拆层进入 **ARQ** 队列异步执行，状态机挂起在 `wait_run`，SSE 实时推送四类思维链增量（思考 / 决定调用 / 观察 / 反思）与阶段进度。
- **有界反思，拒绝死循环**：`observe` 捕获工具失败时，将错误回灌 `reflect` 仅重规划剩余目标，上限 `MAX_REPLANS = 2`，超限后优雅降级并保留可重试入口。

---

## 工程设计

<p align="center">
  <img src="./assets/readme/architecture-contract.svg" width="100%" alt="核心工程契约图：左侧展示 LayerDocument JSONB 驱动 Konva 实时合成与 before/after 快照撤销；右侧展示 Pydantic Params Model 一处定义三处消费（服务端校验、LLM Schema、前端动态表单）">
</p>

- **存结构不存像素**：`LayerDocument`（PostgreSQL JSONB）是唯一真相源，前端 Konva 负责图层合成；离屏调色（`domain/pixels.ts`）仅改写 RGB 通道，确保透明抠图调色不发黑。
- **快照式撤销**：每步操作与 `before / after` 整份文档快照在同一个数据库事务中写入（上限 50 步且不重排 `seq`），无需为 27 个工具手写易漂移的反向推导。
- **契约先行，一处定义三处消费**：工具入参只写一份 Pydantic Model，同时派生服务端校验、LLM Function Schema（用 `agent_hidden` 隔离内部 UUID）与 `/api/tools` 动态表单元数据。
- **诚实 UI 与离线零依赖观测**：后端未实现的能力不渲染假按钮，图片异常显式占位；自建 `agent_traces` 五类 span 是真相源，仅在配置 `LANGFUSE_*` 后旁路导出，不配则完全不联网。

---

## 能力矩阵

后端统一注册 **27 个原子工具**，UI 交互与自然语言 Agent 共享同一套执行与撤销入口：

| 分组 | 核心能力 | 典型落地形态 |
| --- | --- | --- |
| **图层与文字** | 显隐、重命名、层级调整、删除、切换候选图、加素材、新增/编辑文字层 | 右侧检查器 + 底部版本流水条 + 画布直控文字 |
| **画布与变换** | 移动、缩放、绕中心旋转（手柄随缩放补偿）、画布/图层八锚点裁剪、水平/垂直翻转、背景色 | Konva 实时手势 + 变换滑杆精确输入 |
| **非破坏性调色** | 明度、对比度、高光、阴影、色温、色调、饱和度、自然饱和度、锐化、清晰度、晕影 | 11 参数离屏实时预览，确认应用才入撤销栈 |
| **AI 增强与局部编辑** | 文生图、去背景、换背景、智能扩图、超分、点选/笔刷选区消除与局部替换、背景/主体/文字拆层 | ARQ 异步排队 + 右下角可收起进度浮窗 |
| **物料化交付** | 单图 1:1 画布直出 PNG；一键补边生成 `1:1` / `4:5` / `9:16` 投放尺寸并打包 ZIP | 不裁切主体，ZIP 内置 `manifest.json` 清单 |

---

## 快速开始

### 1. 准备环境变量

```bash
cp .env.example .env
```

默认 `IMAGE_PROVIDER=mock`，使用本地 Pillow 生成带标记的确定性占位图，**无需任何 API Key** 即可跑通登录、建会话、多步规划、调色、撤销与导出全链路。接入真实模型时，按 `.env.example` 注释切换 `dashscope` / `openai` 并填入对应 Key。

### 2. 启动中间件、后端、Worker 与前端

```bash
# 1) 启动中间件：PostgreSQL 17 / Redis 7 / S3 对象存储
docker compose up -d

# 2) 启动后端 API（依赖可选；CV 体积较大，仅抠图/超分需要）
cd backend
uv sync --all-extras                      # 安装全套扩展（Agent、CV、Dev）
uv run uvicorn app.main:app --port 7402 --reload

# 3) 启动异步任务 Worker（新开终端，必须与 API 同时运行）
cd backend
uv run arq app.worker.WorkerSettings

# 4) 启动前端工作台（新开终端）
cd frontend
npm install --ignore-scripts              # 本机需带该参数，详见 frontend/README.md
npm run dev                               # 访问 http://127.0.0.1:7401
```

打开 <http://127.0.0.1:7401> 即可进入落地页与工作台。

> [!IMPORTANT]
> **Worker 进程必须常驻**：`docker compose` 只托管 Postgres / Redis / 对象存储，生图与 AI 增强任务实际在 `arq` Worker 进程中消费。未启动 Worker 时，任务会一直停留在「排队中」。

> [!WARNING]
> **环境变量一律使用 `127.0.0.1`**：macOS 下 `localhost` 可能优先解析到 IPv6 `::1`，而 compose 端口仅绑定 `127.0.0.1`，混用会导致 Redis 连接超时。

> [!TIP]
> **统一端口段 `74xx`**：前端 `7401` / API `7402` / PostgreSQL `7411` / Redis `7412` / S3 `7413–7414`。若本机冲突，同步调整 `.env`、`docker-compose.yml` 与 `frontend/vite.config.ts` 即可整体平移。

---

## 页面流与工程结构

```text
/ 公开落地页 → /login（支持携带 prompt 接力）→ /create 创作（生成 + 上传 + 历史一屏）
→ /candidates/{runId} 候选图（URL 持久化，可刷新可分享）→ /editor/{sessionId} 三栏工作台
→ /editor/{sessionId}/export 多尺寸物料导出；侧栏随时进入 /assets 素材库与 /metrics 数据看板
```

> 编辑器会话与运行 ID 全部进入 URL；缩放比例、当前选中框与对话展开态等视图状态刻意不写入文档，避免污染撤销栈。

```text
graph-canvas-ai/
├── backend/         FastAPI：config（缺必填 fail-fast）/ db / routers / services / tools / agent / providers / tasks / eval
├── frontend/        React 19 + Ant Design 6 + Konva：api / domain（画布领域层）/ layouts / hooks / components / pages
├── design-system/   设计系统真源说明与多分辨率约束（1512×982 / 1920×1080 / 2560×1440）
├── assets/readme/   README 视觉系统（纯 SVG 架构与主视觉 + 最新实机截图）
└── docs/            开发施工图与阶段验收文档
```

---

## 开发进度

详细施工图、验收标准与踩坑清单见 [`docs/开发计划.md`](docs/开发计划.md)。

| 里程碑 | 内容 | 状态 |
| --- | --- | :---: |
| M0 | 基建：Docker Compose / PostgreSQL 17 / Redis 7 / S3 对象存储 | ✅ |
| M1 | 应用骨架 + 鉴权（bcrypt + JWT）+ 素材上传（支持直传模式） | ✅ |
| M2 | Provider 抽象 + ARQ 异步任务队列 + SSE 实时事件流 | ✅ |
| M3 | 编辑会话 + `LayerDocument` + Konva 画布（存结构不存像素） | ✅ |
| M4 | 工具注册表 + `/api/tools` + Agent 单步（一处定义三处消费） | ✅ |
| M5 | 快照式撤销栈 + 裁剪/翻转 + 11 参数离屏调色（Alpha 通道保留） | ✅ |
| M6–M8 | 选区局部编辑（消除/替换）、拆层、多步计划（规划 / 确认 / 重试） | ✅ |
| M9 | LangGraph 真实状态机：CoT 流式 / `interrupt()` 确认 / 反思 / trace 可观测 | ✅ |
| M10 | 本地评测门禁：计划校验拒绝率与计划质量指标 | ✅ |
| M11 | 编辑器交互完善、文字图层直控与拍平、物料多尺寸导出、数据看板与分页素材库 | ✅ |
| 验证 | 真机 E2E：真实生图 Key 走查全链路（生图 / 拆层 / 局部编辑 / 多步计划 / 导出） | ✅ |
| 尾巴 | 选区 Promote 拆独立物体 | ⬜ |

---

## 延伸文档

- [`docs/开发计划.md`](docs/开发计划.md) — M0–M11 完整施工图、DoD 验收标准与排坑记录
- [`backend/README.md`](backend/README.md) — 后端分层、27 工具契约、Provider 协议与观测架构
- [`frontend/README.md`](frontend/README.md) — 前端领域层、Konva 调色原理、路由设计与本地命令
- [`design-system/graph-canvas-ai/MASTER.md`](design-system/graph-canvas-ai/MASTER.md) — 语义 Color Token 与三档桌面分辨率规范

---

<p align="center">
  <a href="https://github.com/oil-oil/beautify-github-readme"><img src="./assets/readme/made-with-beautify.svg" width="300" alt="README made with beautify-github-readme"></a>
</p>
