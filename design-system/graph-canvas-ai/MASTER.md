# Design System Master File

> **LOGIC:** When building a specific page, first check `design-system/pages/[page-name].md`.
> If that file exists, its rules **override** this Master file.
> If not, strictly follow the rules below.

---

**Project:** 出图 AI（graph-canvas-ai）
**Category:** 桌面端 AI 创作工作台（多图层图像生成与精修）
**Last verified against code:** 2026-12-04

> ⚠️ **Token 的唯一真源是代码，不是这份文档。**
> 颜色看 `frontend/src/index.css` 的 `@theme`，antd 组件 token 看
> `frontend/src/lib/antdTheme.ts`。两者对不上时以代码为准，并回来修这份文档。
> 这份文件的作用是说明**为什么**这么定、以及哪些做法不要用。

---

## 定位与气质

给电商/内容创作者用的生产力工具，不是展示型网站。

- **关键词**：克制、专业、工具感、信息密度优先
- **明暗分工**：工作台与落地页是**浅色**；只有画布编辑区（`--color-stage`）
  与登录页品牌栏（`--color-dark`）是深色 —— 深色是为了让图像本身更突出，
  不是整体主题。
- **主色是蓝色**（`#2563eb`），粉色 `#ec4899` 只作为点缀/强调（`accentTheme`），
  不做主 CTA。

---

## Color Tokens

定义在 `frontend/src/index.css` 的 `@theme` 里，Tailwind 类名直接可用
（`text-ink` / `bg-canvas` / `border-line` …）。

| 语义 | Hex | Tailwind | 用途 |
|------|-----|----------|------|
| ink | `#0f1419` | `text-ink` | 主文本 |
| muted | `#536471` | `text-muted` | 次要文本（对 `#f8fafc` 5.85:1，AA 通过） |
| faint | `#8b98a5` | `text-faint` | 仅限非必要信息（对白底 2.9:1，**不要用于正文/标签**） |
| line | `#e2e8f0` | `border-line` | 常规描边 |
| line-strong | `#cbd5e1` | `border-line-strong` | 滚动条、滑块轨道等需要「被看见」的线 |
| paper | `#ffffff` | `bg-paper` | 卡片/面板底 |
| canvas | `#f8fafc` | `bg-canvas` | 页面底 |
| soft | `#f1f5f9` | `bg-soft` | 次级区块底 |
| dark | `#0f172a` | `bg-dark` | 登录页品牌栏 |
| stage | `#131417` | `bg-stage` | 画布编辑区底 |
| stage-card | `#1c1d22` | `bg-stage-card` | 画布区内的卡片 |
| stage-border | `#282a30` | `border-stage-border` | 画布区内的描边 |
| brand | `#2563eb` | `text-brand` / `bg-brand` | 主色（对白底 5.17:1，AA 通过） |
| brand-strong | `#1d4ed8` | `hover:bg-brand-strong` | 主色悬停/按下 |
| brand-soft | `#eff6ff` | `bg-brand-soft` | 选中态底色 |
| accent | `#ec4899` | `text-accent` | 点缀色，**不做主 CTA** |
| danger | `#ef4444` | `text-danger` | 失败/删除 |
| success | `#10b981` | `text-success` | 成功 |

antd 组件通过 `antdTheme.ts` 映射到同一组值：`colorPrimary #2563eb`、
`colorTextBase #0f1419`、`colorBgLayout #f8fafc`、`colorBgContainer #ffffff`、
`colorBorder #cbd5e1`、`colorBorderSecondary #e2e8f0`、
`colorSuccess #10b981`、`colorError #ef4444`、`colorWarning #f59e0b`。

### 颜色硬规则

- **不要在组件里写 slate-* / zinc-* 原始色阶**去表达语义。用上面的 token
  （现存代码里还有大量 `text-slate-400` 等，属待收敛项，新代码不要加）。
- `text-faint` 对白底只有 2.9:1 —— 只用于装饰性、重复出现且不影响理解的信息
  （比如进度百分比）。标签、说明、错误提示一律用 `text-muted` 或更深。
- 正文最小字号 12px。不要出现 10px/11px 的说明性文字。

---

## 圆角与阴影

| Token | 值 | 用途 |
|-------|-----|------|
| `--radius-card` | `8px` | 卡片 |
| `--radius-control` | `6px` | 输入框、按钮（antd `borderRadius: 6`） |
| `--radius-panel` | `10px` | 面板 |

| Token | 值 |
|-------|-----|
| `--shadow-card` | `0 1px 3px 0 rgb(0 0 0 / 0.06), 0 1px 2px -1px rgb(0 0 0 / 0.04)` |
| `--shadow-control` | `0 1px 2px 0 rgb(0 0 0 / 0.05)` |
| `--shadow-lift` | `0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)` |
| `--shadow-stage` | `0 20px 40px -10px rgba(0, 0, 0, 0.45)` |

阴影只用来表达层级（悬浮 > 卡片 > 页面），不要为了「有质感」到处加。

---

## Typography

- **字体栈**（`index.css` 的 `body` 与 `antdTheme.ts` 的 `fontFamily`
  **必须逐字一致**，顺序不同 = antd 组件与普通文本落到不同中文字体）：

  ```css
  'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto,
  'PingFang SC', 'HarmonyOS Sans SC', 'Hiragino Sans GB', 'Microsoft YaHei UI',
  'Microsoft YaHei', sans-serif;
  ```

- 中文界面：标题 `font-bold tracking-tight`，正文 14px / 行高 1.5 左右，
  辅助说明 12px。
- 数字（尺寸、百分比、坐标）用 `font-mono tabular-nums`，避免宽度跳动。
- 不要给中文文本加 `font-mono`。

---

## 组件约定

- **组件库**：antd 6。`message` / `modal` / `notification` 一律通过
  `App.useApp()` 取实例（`main.tsx` 已包 `<AntdApp>`），不要用静态 API ——
  静态 API 拿不到主题与 locale，且 antd 6 会告警。
- **图标**：`@ant-design/icons`。纯装饰图标加 `aria-hidden`，
  只有图标的按钮必须给 `aria-label`。
- **链接**：可点击的导航用 `<Link>` 自己带样式，不要 `<Link><Button/></Link>` ——
  那会让一个控件占两个 Tab 停靠点。
- **高度链**：全屏页面靠 `h-full` 逐层传递。中间插入的包装层
  （如 antd 的 `.ant-app`）必须在 `index.css` 里补 `height: 100%`，
  否则高度链断掉、页面塌成内容高度。

---

## 布局与多分辨率

桌面端创作者工作台，**必须同时兼容三档分辨率**（与仓库根目录 `AGENTS.md` 一致）：

| 分辨率 | 定位 | 重点 |
|--------|------|------|
| `1512 × 982` | 紧凑视口底线 | 三栏不挤压画布、顶栏不换行、底部按钮不被裁切、弹窗不溢出 |
| `1920 × 1080` | 主力工作台基准 | 首屏信息完整、画布与侧栏比例协调 |
| `2560 × 1440` | 大屏扩展基准 | 额外宽度优先给画布；内容/表单页设 `max-width` 居中 |

- 全屏容器用 `h-dvh` / `h-full` + `min-h-0` + 内部独立滚动区，
  **不要写死只适配 1080px 以上高度的像素值**。
- 页面级横向滚动一律禁止；局部横向滚动只允许出现在显式滚动容器内。
- 三栏编辑器：侧栏宽度要有上限（当前 `usePanelWidth` 264–440，默认 304），
  窄于 1152px 有兜底提示。
- 网格用 `grid` + `minmax()` / 响应式列数，从 1512 → 1920 → 2560 平滑扩展。

---

## Anti-Patterns (Do NOT Use)

- ❌ **霓虹/赛博朋克/故障动效** —— 这是生产力工具，不是游戏或加密产品
- ❌ **把粉色 `#ec4899` 用作主 CTA** —— 主色是蓝色
- ❌ **整页深色主题** —— 深色只属于画布区与登录品牌栏
- ❌ **Emojis as icons** —— 用 `@ant-design/icons`
- ❌ **hover-only 的操作** —— 键盘和触屏也必须能到达（配 `focus-visible` 变体）
- ❌ **Layout-shifting hovers** —— 不要用会推动布局的 scale
- ❌ **低对比文本** —— 正文 ≥ 4.5:1，大字（≥24px 或 ≥18.66px bold）≥ 3:1
- ❌ **Instant state changes** —— 过渡 150–300ms；尊重 `prefers-reduced-motion`
- ❌ **Invisible focus states** —— `:focus-visible` 全局已配 2px brand 描边，不要覆盖掉
- ❌ **原生 `required` 表单校验** —— 交给 antd Form，原生气泡不受主题控制

---

## Pre-Delivery Checklist

- [ ] 颜色全部用语义 token，没有新增 `slate-*` / `zinc-*` / 裸 hex
- [ ] 正文 ≥ 12px 且对比度 ≥ 4.5:1；`text-faint` 没被用在标签/说明/错误上
- [ ] 图标来自 `@ant-design/icons`；纯图标按钮有 `aria-label`；装饰图标 `aria-hidden`
- [ ] 可点击元素有 `cursor-pointer` 和可见的 `:focus-visible` 状态
- [ ] 过渡 150–300ms，且尊重 `prefers-reduced-motion`
- [ ] 没有整页横向滚动；全屏容器高度自适应（没有写死的视口高度像素值）
- [ ] 实际渲染核验过 `1512×982`、`1920×1080`、`2560×1440`（截图或 DevTools 响应式视图）
- [ ] 弹窗/抽屉在 982px 高度下标题栏与底部按钮都可见
- [ ] `message` / `modal` / `notification` 走 `App.useApp()`
- [ ] `npx tsc -b` 与 `npx vitest run` 通过
