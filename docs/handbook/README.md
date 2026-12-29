# BizSnap 设计手册

> 适用对象：BizSnap Shell 开发者、Mini App 开发者、设计师。
> 实现：设计令牌、主题同步与组件在 [`@bizsnap/ui`](../../packages/ui)（令牌数值以 `packages/ui/css/theme.css` 为准，本手册的表格与之同步）；Mini App 模板在 [`templates/`](../../templates)；Shell 提供给 App 的方法在 [`@bizsnap/sdk`](../../packages/sdk)。
> 标注约定：**〔待定〕** = 尚待产品确认的取值（如品牌色）。
> 规范用语：**必须** / **不得** 为强制要求（发布检查会校验）；**应** / **不应** 为强烈建议；**可** 为可选。

---

## 目录

1. 引言
2. 快速开始
3. 基础（Foundations）—— 令牌全表
4. 主题与同步
5. 布局
6. 组件（v0.1 概要）
7. 模式（v0.1 概要）
8. 内容与文案（v0.1 概要）
9. 可访问性
10. Mini App 集成规范
11. 移动端
12. 附录：实现位置、发布检查清单、待决项、变更日志

---

## 1. 引言

### 1.1 设计原则

| 原则 | 含义 | 在设计中的体现 |
|---|---|---|
| **简洁克制** | 界面服务于业务数据，不服务于装饰 | 中性色为主、主色只用于主操作与选中态；阴影轻、圆角 8px；不使用渐变、玻璃拟态 |
| **信息密度优先** | ERP 用户长时间处理大量记录 | 正文 14px、表格 13px；提供紧凑密度；列表优先表格而非卡片（桌面） |
| **一致胜于新颖** | 所有 Mini App 看起来像同一个产品 | 统一令牌、统一组件（`@bizsnap/ui`）、统一页面骨架（PageHeader + 内容） |
| **可预期** | 相同操作在每个 App 中位置相同 | 主操作在页头右侧；危险操作二次确认；全局反馈（Toast）位置固定 |
| **可访问** | 满足 WCAG 2.2 AA | 对比度、键盘可达、焦点可见、减少动态 |
| **为任意屏幕** | 从 360px 手机到 2560px 显示器 | 断点规则、表格降级、移动端底部导航 |

### 1.2 适用范围与职责

| | Host（Shell） | Mini App |
|---|---|---|
| 顶栏、侧边栏、底部导航、全局搜索、通知中心、用户菜单 | ✅ 绘制 | ❌ 不得绘制 |
| 浏览器标题、移动端顶栏标题 | ✅（镜像 App 的 `document.title`） | 设置 `document.title` |
| 内容区（页头、页面主体、App 内二级导航） | — | ✅ 绘制 |
| Toast、全局确认、授权弹窗、命令面板 | ✅ 绘制 | 调用 Host 方法 |
| App 内对话框、抽屉、下拉、气泡 | — | ✅ 绘制（只覆盖内容区） |
| 仪表盘小部件外框（标题、菜单、拖拽柄） | ✅ 绘制 | 只绘制卡片主体 |
| 主题模式与可覆盖令牌 | ✅ 决定并下发 | 接收并应用 |

### 1.3 版本与兼容

- 手册版本与令牌版本绑定：本手册对应 **Design Tokens v1**（CSS 变量 `--bs-tokens-version: 1`）。
- 令牌**只增不改**：v1 内不会删除或改变已有令牌的语义；视觉微调（数值变化）在次版本发布并在变更日志中注明。
- BizSnap App 包在 `bizsnap.json` 中声明 `"requires": { "designTokens": "^1" }`，Host 安装时校验。

---

## 2. 快速开始

1. 用模板（[`templates/`](../../templates)）创建 App：`npx bizsnap new app-routed my-orders --id acme.orders`。它复制模板并替换示例 id（包 id、App id、Shell 路径、包名、显示名）；`npx bizsnap new` 列出全部模板：
   - 有路由：`app-routed`（React Router 8 data mode，由 `bizsnap.json` 的 `routes` 绑定到 Host 路径）
   - 无路由 / 小部件：`app-single`
   - 有后端：`backend`（只有 Rootstock 后端）、`fullstack`（页面加后端）
2. 模板已包含：`@bizsnap/ui`（令牌、主题同步、`<BizSnapProvider>`、业务组件）、shadcn 配置（BizSnap registry）、`graft.dev.ts`（用 `@bizsnap/dev` 模拟 Shell 的 `bizsnap.*` 方法，左下角工具条切换亮暗主题与密度）。
3. `npm run dev` → 打开 `/__graft/dev`，App 在 Graft 的模拟 Host 中运行（独立 origin、真实 CSP）。
4. 新增组件：`npx shadcn add @bizsnap/data-table`（优先使用 BizSnap registry 版本，其次 shadcn 原版）。
5. `npm run build` 生成 `apps/<app id>.graft`；`npx bizsnap pack` 校验 `bizsnap.json` 并写出 `<包 id>-<版本>.bizsnap`，交给管理员安装。`npx bizsnap check` 只做校验。§12.3 清单中的其余可自动项会逐步加入 `bizsnap check`。

---

## 3. 基础（Foundations）

令牌以 CSS 变量提供，打包在 `@bizsnap/ui/theme.css` 中，随每个 Mini App 发布。命名沿用 shadcn（生成的组件可直接使用），BizSnap 扩展令牌以 `--bs-` 为前缀。Tailwind v4 通过 `@theme inline` 映射为工具类（如 `bg-background`、`text-muted-foreground`、`bg-bs-success-subtle`）。

### 3.1 颜色

颜色使用 OKLCH。中性色带轻微冷调（hue 265）。**品牌主色为〔待定〕企业蓝 hue 262**；替换主色只需改 `--primary` / `--primary-foreground` / `--ring` / `--accent` 四个值，并重新跑对比度校验。

#### 3.1.1 表面与文字

| 令牌 | Tailwind | 亮色 | 暗色 | 用途 |
|---|---|---|---|---|
| `--background` | `bg-background` | `oklch(1 0 0)` | `oklch(0.16 0.01 265)` | 内容区页面背景 |
| `--foreground` | `text-foreground` | `oklch(0.21 0.02 265)` | `oklch(0.96 0.005 265)` | 正文、标题 |
| `--card` | `bg-card` | `oklch(1 0 0)` | `oklch(0.20 0.012 265)` | 卡片、面板 |
| `--card-foreground` | `text-card-foreground` | `oklch(0.21 0.02 265)` | `oklch(0.96 0.005 265)` | |
| `--popover` | `bg-popover` | `oklch(1 0 0)` | `oklch(0.22 0.012 265)` | 下拉、气泡、对话框 |
| `--popover-foreground` | `text-popover-foreground` | `oklch(0.21 0.02 265)` | `oklch(0.96 0.005 265)` | |
| `--muted` | `bg-muted` | `oklch(0.97 0.005 265)` | `oklch(0.25 0.012 265)` | 表头、次级区域、禁用背景 |
| `--muted-foreground` | `text-muted-foreground` | `oklch(0.52 0.02 265)` | `oklch(0.72 0.015 265)` | 说明文字、占位符、表头文字 |
| `--bs-surface-sunken` | `bg-bs-surface-sunken` | `oklch(0.985 0.003 265)` | `oklch(0.13 0.01 265)` | 凹陷区域：代码块、只读字段组、看板列背景 |
| `--bs-foreground-subtle` | `text-bs-foreground-subtle` | `oklch(0.40 0.02 265)` | `oklch(0.82 0.01 265)` | 次要正文（介于正文与说明之间） |

#### 3.1.2 交互色

| 令牌 | Tailwind | 亮色 | 暗色 | 用途 |
|---|---|---|---|---|
| `--primary` 〔待定〕 | `bg-primary` `text-primary` | `oklch(0.53 0.19 262)` | `oklch(0.68 0.16 262)` | 主按钮、链接、选中、进度 |
| `--primary-foreground` | `text-primary-foreground` | `oklch(0.99 0 0)` | `oklch(0.16 0.01 265)` | 主色上的文字 |
| `--secondary` | `bg-secondary` | `oklch(0.96 0.006 265)` | `oklch(0.27 0.012 265)` | 次按钮 |
| `--secondary-foreground` | `text-secondary-foreground` | `oklch(0.25 0.02 265)` | `oklch(0.96 0.005 265)` | |
| `--accent` | `bg-accent` | `oklch(0.96 0.02 262)` | `oklch(0.28 0.04 262)` | hover、键盘高亮项、选中行 |
| `--accent-foreground` | `text-accent-foreground` | `oklch(0.30 0.08 262)` | `oklch(0.92 0.03 262)` | |
| `--ring` | `ring-ring` | `oklch(0.53 0.19 262)` | `oklch(0.68 0.16 262)` | 焦点环（2px；与背景、卡片、侧边栏对比度 ≥ 3:1，因此不透明） |
| `--border` | `border-border` | `oklch(0.92 0.006 265)` | `oklch(1 0 0 / 10%)` | 分隔线、卡片边框 |
| `--input` | `border-input` | `oklch(0.89 0.008 265)` | `oklch(1 0 0 / 15%)` | 输入框边框 |
| `--bs-border-strong` | `border-bs-border-strong` | `oklch(0.82 0.01 265)` | `oklch(1 0 0 / 22%)` | 输入框 hover、强调分隔 |
| `--bs-overlay` | `bg-bs-overlay` | `oklch(0.21 0.02 265 / 40%)` | `oklch(0 0 0 / 60%)` | 对话框遮罩 |

#### 3.1.3 语义色（状态）

每种语义色有三档：`基础`（图标、强调文字、实心 Badge 背景）、`-foreground`（实心背景上的文字）、`-subtle`（浅色背景：Alert、浅色 Badge、行高亮）。`-subtle` 用 `color-mix(in oklch, var(--bs-x) 12%, var(--background))`（暗色 20%）生成，无需单独维护。

| 令牌 | 亮色 | 暗色 | 语义 | 典型状态 |
|---|---|---|---|---|
| `--destructive` | `oklch(0.55 0.22 27.3)` | `oklch(0.70 0.19 22.2)` | 错误、危险、驳回 | 已驳回、失败、逾期 |
| `--bs-destructive-foreground` | `oklch(0.99 0 0)` | `oklch(0.16 0.01 265)` | | |
| `--bs-success` | `oklch(0.52 0.13 150)` | `oklch(0.72 0.15 150)` | 成功、通过 | 已完成、已审批、已付款 |
| `--bs-success-foreground` | `oklch(0.99 0 0)` | `oklch(0.16 0.01 265)` | | |
| `--bs-warning` | `oklch(0.75 0.16 75)` | `oklch(0.80 0.15 75)` | 警告、待处理 | 待审批、库存不足、即将到期 |
| `--bs-warning-foreground` | `oklch(0.25 0.05 75)` | `oklch(0.20 0.04 75)` | 注意：黄底用深色字 | |
| `--bs-info` | `oklch(0.53 0.12 230)` | `oklch(0.72 0.12 230)` | 信息、进行中 | 处理中、已提交 |
| `--bs-info-foreground` | `oklch(0.99 0 0)` | `oklch(0.16 0.01 265)` | | |
| `--bs-neutral` | `oklch(0.52 0.02 265)` | `oklch(0.72 0.015 265)` | 中性 | 草稿、已关闭、已归档 |
| `--bs-neutral-foreground` | `oklch(0.99 0 0)` | `oklch(0.16 0.01 265)` | | |

规则：

- 颜色**不得**作为唯一的信息载体：状态 Badge 必须同时有文字；图表系列必须可通过图例/悬浮文本区分。
- 语义色的基础色**不用作正文文字色**（黄色在白底上对比度不足）：`StatusBadge` 使用 `-subtle` 背景 + 前景色文字 + 基础色圆点；需要彩色文字时只用于 ≥ 14px 加粗的短文本（如趋势数值），且 `--bs-warning` 不得用于文字。
- 业务状态到语义色的映射在 App 内**应**集中定义（`statusTone(status)`），同一状态在全平台使用同一语义色。

#### 3.1.4 图表色

| 令牌 | 亮色 | 暗色 | 色相 |
|---|---|---|---|
| `--chart-1` | `oklch(0.60 0.17 262)` | `oklch(0.68 0.16 262)` | 蓝（品牌） |
| `--chart-2` | `oklch(0.68 0.12 195)` | `oklch(0.74 0.11 195)` | 青 |
| `--chart-3` | `oklch(0.66 0.15 150)` | `oklch(0.72 0.14 150)` | 绿 |
| `--chart-4` | `oklch(0.78 0.15 85)` | `oklch(0.82 0.14 85)` | 黄 |
| `--chart-5` | `oklch(0.70 0.17 50)` | `oklch(0.75 0.16 50)` | 橙 |
| `--chart-6` | `oklch(0.62 0.20 25)` | `oklch(0.70 0.18 25)` | 红 |
| `--chart-7` | `oklch(0.58 0.18 300)` | `oklch(0.68 0.16 300)` | 紫 |
| `--chart-8` | `oklch(0.60 0.02 265)` | `oklch(0.66 0.02 265)` | 灰（“其他”） |

按 1→8 顺序分配系列（顺序已考虑相邻色区分度）；超过 8 个系列应合并为“其他”。单系列图表用 `--chart-1`；“目标/基线”用虚线 + `--muted-foreground`。

#### 3.1.5 侧边栏（Host 使用；Mini App 的二级导航可复用）

| 令牌 | 亮色 | 暗色 |
|---|---|---|
| `--sidebar` | `oklch(0.985 0.003 265)` | `oklch(0.18 0.011 265)` |
| `--sidebar-foreground` | `oklch(0.30 0.02 265)` | `oklch(0.90 0.008 265)` |
| `--sidebar-primary` | = `--primary` | = `--primary` |
| `--sidebar-primary-foreground` | = `--primary-foreground` | = `--primary-foreground` |
| `--sidebar-accent` | `oklch(0.95 0.01 265)` | `oklch(0.25 0.014 265)` |
| `--sidebar-accent-foreground` | `oklch(0.21 0.02 265)` | `oklch(0.96 0.005 265)` |
| `--sidebar-border` | `oklch(0.92 0.006 265)` | `oklch(1 0 0 / 8%)` |
| `--sidebar-ring` | = `--ring` | = `--ring` |

#### 3.1.6 对比度要求

| 组合 | 最低对比度 |
|---|---|
| 正文、说明文字（`--foreground`、`--muted-foreground` 对 `--background` / `--card` / `--muted`） | 4.5:1 |
| 大号文字（≥ 18px 或 ≥ 14px 加粗）、图标、输入框边框、焦点环 | 3:1 |
| 语义色 `-foreground` 对其基础色 | 4.5:1 |
| 禁用态 | 不要求，但必须同时有非颜色提示（光标、`aria-disabled`） |

`@bizsnap/ui` 的测试把 `theme.css` 中的 OKLCH 换算为 sRGB，按 WCAG 计算上表各组合在亮、暗两种模式下的对比度并在 CI 中断言；修改令牌的 PR 必须通过该测试。租户品牌色同样经过此校验（§4.4）。

---

### 3.2 排版

#### 3.2.1 字体

| 令牌 | 值 |
|---|---|
| `--font-sans` | `"Geist Variable", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif` |
| `--font-mono` | `"Geist Mono Variable", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace` |
| `--font-heading` | `var(--font-sans)` |

- 拉丁字体 Geist 由 `@fontsource-variable/geist` **本地打包**（Graft CSP 为 `font-src 'self' data:`，外链字体会被拒绝）。
- 中文**不打包**字体，使用系统字体（包体积 + 系统字体渲染质量更好）。
- 不得引入 Google Fonts 或任何外链字体/样式表。

#### 3.2.2 字号阶梯

沿用 Tailwind 的默认字号（shadcn/ui 组件按它设计），**正文使用 `text-sm`（14px）**，另加表格用的 `text-dense`（13px）。`--bs-font-scale`（默认 `1`，Host 可下发 `0.85`–`1.25`）缩放根字号，所有 rem 值随之缩放；根字号为浏览器设置的 100%，尊重用户的系统字号。

| 名称 | Tailwind | 字号 / 行高 | 字重 | 用途 |
|---|---|---|---|---|
| caption | `text-xs` | 12 / 16 | 400 | 辅助说明、表单提示、时间戳、Badge |
| dense | `text-dense` | 13 / 20 | 400 | 表格单元格 |
| **body** | `text-sm` | **14 / 20** | 400 | **默认正文**、按钮、菜单、桌面端表单控件 |
| body-lg | `text-base` | 16 / 24 | 400 | 移动端输入框（防止 iOS 聚焦缩放）、阅读型内容 |
| title-sm | `text-lg` | 18 / 28 | 600 | 卡片标题、对话框标题、空状态标题 |
| title | `text-xl` | 20 / 28 | 600 | **页面标题（PageHeader）** |
| title-lg | `text-2xl` | 24 / 32 | 600 | 仪表盘区块标题 |
| display | `text-3xl` | 30 / 36 | 600 | 统计卡大数字 |

规则：

- 字重只用 400 / 500 / 600。500 用于按钮、标签、表头、导航项；600 用于标题。不使用 700+。
- 数字列、金额、数量、日期**必须**使用等宽数字（工具类 `tabular`）且右对齐（日期可左对齐）；`DataTable` 的 `numeric` 列已处理。
- 一个页面最多 3 级标题层次（页面标题 → 区块标题 → 卡片标题）。
- 行长：阅读型文本最大 72ch；表单说明最大 60ch。

### 3.3 间距与网格

| 令牌 | 值 | 用途 |
|---|---|---|
| `--spacing` | `0.25rem`（4px） | Tailwind 间距基准（`p-1` = 4px） |
| 推荐阶梯 | 4 / 8 / 12 / 16 / 20 / 24 / 32 / 48 / 64 | 只用这些值 |
| `--bs-page-padding` | 24px（≥ 1024）/ 20px（768–1023）/ 16px（< 768） | 内容区四周内边距 |
| `--bs-page-max-width` | 1440px | 内容区最大宽度（超宽屏居中）；表格类页面可设 `none` |
| `--bs-form-max-width` | 720px | 表单最大宽度 |
| `--bs-section-gap` | 24px（< 768 为 16px） | 页面区块之间 |
| `--bs-card-padding` | 20px（紧凑 16px；< 768 为 16px） | 卡片内边距 |
| `--bs-field-gap` | 16px（紧凑 12px） | 表单字段垂直间距 |

- 布局网格：内容区 12 列，列间距 24px（< 768 为 16px）。
- 相关元素间距小、不相关元素间距大（4–8 组内、16–24 组间、32+ 区块间）。

### 3.4 圆角

| 令牌 | 值 | 用途 |
|---|---|---|
| `--radius` | `0.5rem`（8px） | 基准（Host 可下发 `0.25rem`–`0.75rem`） |
| `--radius-sm` | `calc(var(--radius) * 0.6)` ≈ 5px | Badge、Checkbox、Tag、Kbd |
| `--radius-md` | `calc(var(--radius) * 0.8)` ≈ 6px | 按钮、输入框、下拉项 |
| `--radius-lg` | `var(--radius)` = 8px | 卡片、Popover、表格容器 |
| `--radius-xl` | `calc(var(--radius) * 1.4)` ≈ 11px | 对话框、Sheet、小部件外框 |
| `rounded-full` | 9999px | 头像、圆点、开关 |

### 3.5 阴影与层次

| 令牌 | 亮色 | 暗色 | 用途 |
|---|---|---|---|
| `--bs-shadow-xs` | `0 1px 2px oklch(0 0 0 / 5%)` | `none` | 按钮、输入框 |
| `--bs-shadow-sm` | `0 1px 3px oklch(0 0 0 / 8%), 0 1px 2px oklch(0 0 0 / 4%)` | `0 0 0 1px oklch(1 0 0 / 6%)` | 卡片（可选，默认卡片只用边框） |
| `--bs-shadow-md` | `0 4px 12px oklch(0 0 0 / 10%)` | `0 4px 12px oklch(0 0 0 / 40%)` | 下拉、Popover、悬浮卡 |
| `--bs-shadow-lg` | `0 12px 32px oklch(0 0 0 / 14%)` | `0 12px 32px oklch(0 0 0 / 50%)` | 对话框、Sheet |

- 暗色模式下阴影几乎不可见：层次靠**表面色递进**（background 0.16 → card 0.20 → popover 0.22）加边框体现。
- 卡片默认：`border` + 无阴影；可拖拽/悬浮的卡片在拖动时用 `--bs-shadow-md`。

层级（z-index，仅限 Mini App 内部）：

| 层 | 值 |
|---|---|
| 吸顶表头、吸底操作栏 | 10 |
| App 内二级侧栏（移动端浮层） | 30 |
| 下拉、Popover、Tooltip | 50 |
| 对话框、Sheet 及遮罩 | 100 |
| Toast | —（不在 App 内，走 Host） |

### 3.6 图标

- 图标库：`lucide-react`（与 shadcn 一致）。业务图标缺失时按 lucide 规格（24 网格、2px 描边、圆角端点）补充到 `@bizsnap/ui/icons`。
- 尺寸：16px（行内、按钮、表格）、20px（导航、页头操作）、24px（空状态以外的大图标）；空状态插画 48–64px。
- 颜色继承文字色（`currentColor`）；状态图标使用语义色。
- 仅有图标的按钮**必须**有 `aria-label` 和 Tooltip。

### 3.7 动效

| 令牌 | 值 | 用途 |
|---|---|---|
| `--bs-duration-fast` | 120ms | hover、颜色变化、按下 |
| `--bs-duration` | 200ms | 下拉、Popover、折叠展开 |
| `--bs-duration-slow` | 300ms | 对话框、Sheet、页面级过渡 |
| `--bs-ease` | `cubic-bezier(.2, .8, .2, 1)` | 进入 |
| `--bs-ease-in` | `cubic-bezier(.4, 0, 1, 1)` | 退出 |

- 动效只用于传达状态变化（出现/消失、展开/收起、位置变化），不用于装饰。
- **必须**尊重 `prefers-reduced-motion: reduce`：时长降为 0 或仅保留透明度变化（`tw-animate-css` 与 `@bizsnap/ui` 已处理）。
- 骨架屏使用缓慢脉冲（1.5s），不使用闪光扫过。

### 3.8 密度

| `--bs-density` | 控件高 `--bs-control-height` | 表格行高 `--bs-row-height` | 卡片内边距 `--bs-card-padding` | 字段间距 `--bs-field-gap` |
|---|---|---|---|---|
| `comfortable`（默认） | 36px（< 768 为 40px） | 44px | 20px（< 768 为 16px） | 16px |
| `compact` | 32px | 36px | 16px | 12px |

密度由 `applyTheme` 写到 `<html data-density>`，`theme.css` 据此切换上述变量；按钮、输入框、选择框的默认高度与 `DataTable` 行高都读这些变量。

- 密度由用户偏好决定，经 Host 下发（§4）。Mini App **不得**自行提供与平台不同的密度切换。
- 窄视口（< 768）始终使用 `comfortable`（`theme.css` 只在 ≥ 768 时应用 `compact`），触控目标至少 44×44px（§11）。

### 3.9 断点

| 名称 | 最小宽度 | Tailwind | 说明 |
|---|---|---|---|
| — | 0 | （默认） | 手机竖屏 |
| sm | 640px | `sm:` | 手机横屏、小平板 |
| md | 768px | `md:` | 平板 |
| lg | 1024px | `lg:` | 小桌面 |
| xl | 1280px | `xl:` | 桌面 |
| 2xl | 1536px | `2xl:` | 大桌面 |

**重要**：Mini App 运行在 iframe 中，`md:`、`lg:` 等媒体查询基于 **iframe 视口（内容区）宽度**，不是浏览器窗口宽度。例如窗口 1280px、侧边栏 256px 时，内容区约 1024px（命中 `lg`，不命中 `xl`）。因此 Mini App 只需按“自己拿到的宽度”设计，不需要关心 Host 侧边栏是否展开。小部件使用容器查询（`@container`、`@sm:`、`@md:`）。

---

## 4. 主题与同步

### 4.1 模式

- 用户偏好：`light` / `dark` / `system`（默认 `system`），在“设置 / 个人”中切换，存于 `bizsnap.platform` 的 prefs。
- Graft 协议只有 `light` / `dark` 两值：Host 负责把 `system` 解析为具体模式（监听 `matchMedia("(prefers-color-scheme: dark)")`）后再下发。Mini App 永远只看到 `light` 或 `dark`。
- 管理员可为租户设置默认模式〔待定：是否允许强制模式〕。

### 4.2 同步机制

```text
用户偏好 / 系统模式 / 租户品牌
        │
        ▼
Host：createHost({ theme: { mode, tokens } })   初始
      host.setContext({ theme: { mode, tokens } })   变化时 → 每个 ready 实例收到 graft.context 事件
        │
        ▼  （Graft 协议：app.context.theme = { mode: "light"|"dark", tokens?: Record<string,string> }）
Mini App：@bizsnap/ui/react  <BizSnapProvider>（或 syncTheme(app)）→ applyTheme
        ├─ <html class="dark">（或移除）
        ├─ <html style="color-scheme: dark">
        ├─ <html data-density="compact">
        └─ 白名单令牌写入 <html style="--primary: …">
```

- **全量令牌不经运行时传输**：亮/暗两套完整令牌在 `theme.css` 中随 App 打包，运行时只传 `mode` 和少量可覆盖令牌。这样旧版本 App 不会被新令牌破坏，context 体积也很小。
- **可覆盖令牌白名单（v1）**：`--primary`、`--primary-foreground`、`--ring`、`--accent`、`--accent-foreground`、`--radius`、`--bs-density`、`--bs-font-scale`（`OVERRIDABLE_TOKENS`）。白名单外的键被忽略；值必须通过校验：颜色函数或十六进制色、`rem`/`px` 长度、`comfortable`/`compact`、0.85–1.25 的数字；长度 ≤ 64，不含 `; { } < > \`、注释与 `url(`（`sanitizeTokens`）。
- `tokens` 可分别为亮/暗提供值：Host 下发前按当前模式选好（键不带模式后缀）。
- **Standalone 回退**：App 在 Host 外运行（`fallback: "standalone"`）时没有 `context.theme`，按 `prefers-color-scheme` 决定模式，使用默认令牌。

### 4.3 防止闪烁

加载顺序：iframe 创建 → 运行时 loader 页 → App 文档 → `connect()` 完成 → 首次渲染。Graft 0.5 起，模式和语言在 App 连接之前就已到达文档：运行域的 `/__graft/context.js` 在首次绘制前给 `<html>` 设置 `data-graft-theme`（`light`/`dark`）、`data-graft-locale` 与 `color-scheme`，之后随 Host 切换保持同步。因此：

1. `@bizsnap/ui/theme.css` 的暗色令牌同时作用于 `.dark` 与 `:root[data-graft-theme="dark"]`（Tailwind 的 `dark:` 变体也一样），App 的 CSS 一加载就是正确的模式，无需等 connect。
2. App 的 `html, body` 背景**必须**使用 `var(--background)`（不得硬编码白色）。
3. Host 在 `<GraftApp fallback>` 中显示与主题一致的骨架屏。
4. 租户令牌（主色、密度、字体缩放）只随 `context.theme` 在 connect 后到达，由 `BizSnapProvider` 在 `useLayoutEffect` 中应用；`GraftProvider` 在 connect 前只渲染 fallback，首帧内容即为最终主题。
5. CSP 只允许带 nonce 的脚本的 App 拿不到提前的主题，退回到 connect 后应用。

### 4.4 租户品牌定制

- 管理员可在“系统设置”中设置：品牌主色（一个色相与彩度，系统派生亮/暗两套交互色）、Logo（亮/暗各一）、默认圆角〔待定：是否开放〕。
- 主色派生（`brandTokens({ chroma, hue }, mode)`）：保持色相，彩度上限 0.2，亮色 L 固定 0.5、暗色 L 固定 0.68（暗色彩度 ×0.85），同时派生 `--ring`、`--accent`、`--accent-foreground`。测试覆盖全部色相：主色上的文字、主色作为链接色、accent 组合均 ≥ 4.5:1。
- 语义色（成功/警告/危险/信息）**不可**由租户修改。

### 4.5 Mini App 开发者须知

- **必须**只通过令牌（Tailwind 语义类：`bg-background`、`text-muted-foreground`、`border-border`…）使用颜色；**不得**使用 Tailwind 原色类（`bg-white`、`text-gray-500`、`bg-blue-600`）或硬编码色值。发布检查会扫描。
- **不得**使用 `next-themes` 等自行管理主题的库（shadcn 的 `sonner.tsx` 依赖它；BizSnap 不提供 App 内 Toast，见 §10.3）。
- 图片、插画如有亮/暗版本，使用 `dark:` 变体或 `<picture>` + `prefers-color-scheme` 以外的方式（iframe 内 `prefers-color-scheme` 不一定反映 Host 模式），推荐 `dark:hidden` / `hidden dark:block`。
- 图表库（如 Recharts / ECharts）必须从 CSS 变量读取颜色，并在主题变化时重绘（`useThemeMode()` 返回当前模式，可作为重绘依赖）。

---

## 5. 布局

### 5.1 Host Shell 结构

```text
┌──────────────────────────── 顶栏 56px ─────────────────────────────┐
│ Logo/租户 │        全局搜索 ⌘K        │ 通知 │ 帮助 │ 用户菜单      │
├──────────┬──────────────────────────────────────────────────────────┤
│ 侧边栏   │  内容区（主体）                                            │
│ 256px    │  = Mini App iframe（路径绑定），或 Host 自有页面            │
│ /64px    │    （仪表盘、Apps、设置、管理）                              │
│          │  高度：calc(100dvh - 56px)，滚动发生在 iframe 内            │
│ 固定项   │                                                          │
│ 收藏     │                                       ┌─ 侧面板（可选）──┐ │
│ 管理     │                                       │ bind param=panel │ │
└──────────┴───────────────────────────────────────┴──────────────────┘
```

| 窗口宽度 | 顶栏 | 侧边栏 | 底部导航 | 侧面板 |
|---|---|---|---|---|
| ≥ 1280 | 56px，完整搜索框 | 256px 展开，可折叠为 64px 图标栏（记住偏好） | 无 | 400px 右侧并排或覆盖 |
| 768–1279 | 56px，搜索收为图标 | 默认 64px 图标栏；展开时浮在内容上（遮罩） | 无 | 覆盖内容，宽 min(400px, 90vw) |
| < 768 | 52px：菜单按钮、当前标题、通知 | 抽屉（左侧 Sheet，宽 min(320px, 85vw)） | 56px + `env(safe-area-inset-bottom)` | 全屏 Sheet |

侧边栏分组（自上而下）：固定项（仪表盘、Apps）→ 用户收藏的快捷方式（可拖拽排序）→ 管理（按权限显示）。每项：20px 图标 + 14px 文字（正文字号；选中项 500，其余 400），选中态 `--sidebar-accent` 背景 + `--sidebar-primary` 左侧 2px 指示条〔可选〕。

Host 页面**不滚动**；内容区 iframe 铺满剩余空间（`height: 100%`）。高度单位使用 `dvh`。

![Shell 桌面端（亮色）：顶栏、侧边栏与仪表盘](images/shell-dashboard-light.png)

![Shell 桌面端（暗色）](images/shell-dashboard-dark.png)

![Apps 屏：按包分组的页面与快捷方式，可固定到侧边栏](images/shell-apps.png)

### 5.2 内容区规范（Mini App）

#### 5.2.1 页面骨架

```text
┌ 内容区（padding: --bs-page-padding，最大宽 --bs-page-max-width 居中）──────┐
│ PageHeader                                                                │
│  ├ 面包屑（可选，App 内层级 ≥ 3 时）                                       │
│  ├ 标题 20/600 + 状态 Badge（详情页）          [次操作 ⋯] [次按钮] [主按钮] │
│  └ 描述 14 muted（可选，一行）                                             │
│ App 内二级导航（Tabs，可选）                                               │
│ ─────────────────────────────────────────────────────────────────────── │
│ 页面主体：列表 / 详情 / 表单 / 设置 / 仪表盘                                 │
└───────────────────────────────────────────────────────────────────────────┘
```

- 每个页面**必须**以 `<Page>` + `<PageHeader>` 开头（`@bizsnap/ui/components`）。`PageHeader` 默认把标题写入 `document.title`（可用 `documentTitle` 指定，如 `SO-1004 · 订单`），Shell 镜像到浏览器标题与移动端顶栏。
- 页头主操作最多 1 个 primary 按钮；次操作最多 2 个可见按钮，其余放入“更多”菜单。
- 面包屑只表示 **App 内**层级；不包含 Host 层级（“首页 / Apps”由 Host 负责）。

#### 5.2.2 App 内导航

| 场景 | 组件 | 规则 |
|---|---|---|
| ≤ 5 个同级视图 | Tabs（页头下方） | 每个 Tab 对应一个路由（可深链）；移动端横向滚动 |
| > 5 个模块 | 内容区左侧二级侧栏（宽 220px） | ≥ 1024 常驻；< 1024 收为页头左侧的下拉选择 |
| 详情页内分节 | 锚点目录（右侧）或 Tabs | 长表单/长详情使用 |

App 内导航**不得**模仿 Host 侧边栏的位置和样式（避免出现“两个侧边栏”的错觉）：二级侧栏使用 `--background` 背景、无图标或小图标、紧贴内容。

#### 5.2.3 页面模板

| 模板 | 桌面（≥ 1024） | 平板（768–1023） | 手机（< 768） |
|---|---|---|---|
| **列表** | PageHeader → FilterBar（搜索 + 常用筛选 + “更多筛选”）→ DataTable（分页或虚拟滚动）→ 批量操作栏（选中时吸底） | 同左，筛选收进“筛选”按钮 | 搜索 + 筛选按钮（Sheet）；表格降级为卡片列表；主操作变为右下 FAB |
| **详情** | 两栏：主栏（概要卡、明细表、子表）+ 右栏 320px（属性、关联、活动流） | 单栏，右栏内容移到 Tabs | 单栏，属性折叠；页头操作收进“更多” |
| **表单** | 单列，最大宽 720px；分节（FormSection：标题 + 说明 + 字段）；底部操作栏吸底（取消 / 保存） | 同左 | 同左，字段全宽；操作栏吸底（留出 16px 底距） |
| **设置** | 左侧分类（二级侧栏）+ 右侧表单 | 分类变为下拉 | 分类列表 → 进入子页面 |
| **空白/空状态** | 居中：插画 48–64px + 标题 + 说明 + 主操作 | 同左 | 同左 |
| **错误** | 同空状态布局：错误码、说明、重试 / 返回 | 同左 | 同左 |

![列表模板：App 内 Tabs、PageHeader（标题 + 描述 + 主按钮）、FilterBar、DataTable（示例 `examples/crm`）](images/app-list.png)

![统计页：StatCard 与卡片中的表格（示例 `examples/sales-report`）](images/app-report.png)

#### 5.2.4 浮层（在 iframe 内）

- Dialog、Sheet、Dropdown、Popover、Tooltip 由 App 在 iframe 内渲染，**只覆盖内容区**，顶栏与侧边栏不被遮罩。这是有意的设计：用户始终可以通过全局导航离开。
- Dialog 宽度：sm 400 / md 560 / lg 720 / xl 960；在内容区宽度 < 640 时变为自下而上的 Sheet（顶部拖拽指示条，最大高度 90%，`@bizsnap/ui` 的 `DialogContent` 已处理）。
- Sheet 从内容区右侧滑出，宽 min(480px, 100%)。
- 需要遮罩整个窗口的场景（不可逆的全局确认、授权）**必须**改用 Host 方法（§10.3）。

### 5.3 仪表盘布局

- 12 列网格、行高 80px、间距 16px；< 768 为单列（宽度 = 12，高度保持声明值）。
- 小部件尺寸以 [列, 行] 声明（§10.5）。
- 小部件外框由 Host 绘制：标题（14/600）、可选 Badge、右上角菜单（刷新、配置、移除）、编辑模式下的拖拽柄与缩放柄；圆角 `--radius-xl`，`--card` 背景 + 边框。
- 编辑模式：网格背景显示虚线格；拖动中的小部件 `--bs-shadow-md`。

![仪表盘编辑模式：拖拽柄、移除、右下角缩放柄与空闲网格](images/dashboard-edit.png)

---

## 6. 组件（v0.1 概要）

v0.1 只列清单与关键规则，详细规格（变体、状态、尺寸、可访问性、Do/Don't、截图）在 v0.2 补全。来源列：**S** = shadcn 原版（`radix-nova`），**B** = `@bizsnap/ui` / BizSnap registry 版本。

| 组件 | 来源 | 关键规则 |
|---|---|---|
| Button | S | 变体：default(primary) / secondary / outline / ghost / destructive / link；尺寸 sm 32 / default 36 / lg 40；图标按钮正方形；加载中显示 spinner 且禁用 |
| Input / Textarea / Select / Combobox | S | 高度随密度；标签在上方；必填用 `*` + `aria-required`；错误信息在下方 12px destructive |
| Checkbox / Radio / Switch | S | Switch 只用于立即生效的设置；表单内用 Checkbox |
| DatePicker / DateRangePicker | B | 按 `context.locale` 与用户时区显示；快捷范围（今天、本周、本月、本季度） |
| NumberInput / MoneyInput | B | 千分位、货币符号随 locale；右对齐；tabular-nums |
| **DataTable** | B | 基于 TanStack Table：排序、筛选、列显示/隐藏/固定、列宽拖拽、行选择 + 批量操作、分页或虚拟滚动、空/加载/错误态、列配置持久化（prefs）、移动端卡片降级（`mobileCard`） |
| FilterBar | B | 搜索 + ≤ 3 个常用筛选 + “更多筛选”（Sheet）+ 已选条件 Chips + 清空 |
| PageHeader | B | §5.2.1 |
| FormSection | B | 左标题说明 / 右字段（≥ 1024），或上下排列 |
| DetailLayout | B | §5.2.3 详情模板 |
| StatCard | B | 标签 13 muted / 数值 30/600 tabular / 环比（语义色 + 箭头 + 文字） |
| StatusBadge | B | 语义色 subtle 背景 + 基础色文字 + 可选圆点；文字必填 |
| EmptyState | B | §5.2.3 |
| Card | S | 默认边框无阴影 |
| Tabs | S | 下划线样式（页面级）/ 分段样式（区块内切换） |
| Dialog / AlertDialog / Sheet | S | §5.2.4；AlertDialog 用于 App 内的危险确认 |
| DropdownMenu / ContextMenu | S | 危险项放最后并分隔，destructive 文字 |
| Tooltip | S | 只放补充信息，不放必要信息；延迟 300ms |
| Skeleton | S | 形状贴近真实内容 |
| Toast | — | **不使用 App 内 Toast**，调用 `bizsnap.ui.toast`（§10.3） |
| Chart | B | 封装图表库并接入 `--chart-*` 与主题重绘 |
| FileUpload | B | 拖拽 + 选择；进度；大小/类型校验提示 |
| Avatar / UserPicker | B | 用户数据来自 `bizsnap.user` / 用户目录 |

---

## 7. 模式（v0.1 概要）

| 模式 | 要点 |
|---|---|
| 搜索与筛选 | 搜索防抖 300ms；筛选条件写入 URL 查询参数（路由绑定后可深链、可分享） |
| CRUD | 新建/编辑优先独立路由页（可深链）；简单对象（≤ 5 字段）可用 Dialog；保存后 Toast + 跳转详情 |
| 危险操作 | 删除/作废需 AlertDialog，写明对象名与后果；批量危险操作要求输入数量或名称确认；能撤销的操作优先“撤销”而非确认 |
| 审批流 | 详情页右栏显示审批进度（Stepper/时间线）；待我审批的操作固定在页头主操作位 |
| 批量操作 | 选中后吸底操作栏显示“已选 N 项”+ 操作；跨页全选需明确提示 |
| 导入导出 | 导入：上传 → 字段映射 → 预览校验 → 确认；导出：异步任务 + 完成通知（`bizsnap.notify`） |
| 权限不足 | 无权限的入口**隐藏**；可见但无权的操作**禁用 + Tooltip 说明**；需要用户委托权限时调用 `bizsnap.perm.request`（Host 弹窗） |
| 加载与错误 | 首次加载用骨架屏；局部刷新用行内 spinner；错误用 Alert + 重试；网络错误不清空已有数据 |
| 未保存修改 | 离开前提示（RR `useBlocker`）；路由绑定下 Host 后退同样会触发 |

---

## 8. 内容与文案（v0.1 概要）

- 语气：简洁、直接、专业；用“你”（不用“您”）〔待定〕；不使用感叹号与网络用语。
- 按钮文案用动词：“保存”“提交审批”“导出”；不用“确定/OK”作为危险确认按钮文案，改用具体动作（“删除订单”）。
- 错误提示：说明发生了什么 + 怎么解决；不暴露技术细节（错误码可放在“详情”中）。
- 格式随 `context.locale` 与用户时区：日期 `2026-12-29`（zh-CN 列表）/ `2026年12月29日`（正文）；金额 `¥1,234.50`；数量千分位；相对时间（“3 分钟前”）仅用于 7 天内。
- 中英混排：中英文之间加空格（由文案保证，不依赖 CSS）。
- 所有用户可见文本**必须**可国际化（`i18n` key），默认提供 zh-CN 与 en。

---

## 9. 可访问性

- 目标：WCAG 2.2 AA。
- 对比度见 §3.1.6；焦点环 2px `--ring`，**不得**移除 `:focus-visible` 样式。组件自带 `ring-2 ring-ring`；链接、普通按钮等没有自己焦点样式的元素由 `theme.css` 画 2px 轮廓（外偏移 2px）。
- 组件自带的文字（“筛选”“暂无数据”“上一页”、对话框的“关闭”等）随 `app.context.locale` 显示中文或英文，`BizSnapProvider` 同时把 locale 写到 `<html lang>`；App 可用各组件的 `labels` 覆盖。
- 键盘：所有功能可用键盘完成；Tab 顺序与视觉顺序一致；对话框打开时焦点进入、关闭时回到触发元素（Radix 已处理）。
- **跨 iframe 焦点**：键盘焦点在 Mini App 内时，Host 收不到键盘事件。`@bizsnap/ui` 捕获全局快捷键（⌘K / Ctrl+K 搜索、`?` 快捷键帮助、Esc 关闭 Host 面板）并调用 `bizsnap.ui.shortcut(key)` 转给 Host；App **不得**占用这些按键。
- 语义：使用正确的 landmark（App 内容根为 `<main>`，Host 已提供 `<nav>`/`<header>`）；表格用 `<table>` 语义；图标按钮有 `aria-label`。
- 动态内容：状态变化（保存成功、加载完成）通过 Host Toast（Host 负责 `aria-live`）或 App 内 `aria-live="polite"` 区域告知。
- 减少动态：§3.7。
- 触控目标：≥ 44×44px（移动端），≥ 32×32px（桌面）。

![焦点环：Shell 与 App 内的控件、链接都用 2px `--ring`](images/focus-ring.png)

---

## 10. Mini App 集成规范

### 10.1 必须 / 不得

| | 规则 | 原因 |
|---|---|---|
| ✅ 必须 | 依赖 `@bizsnap/ui` 并在根部使用 `<BizSnapProvider>` | 主题、locale、全局快捷键、Host 方法封装 |
| ✅ 必须 | 只用令牌颜色（§4.5） | 亮暗主题与品牌定制 |
| ✅ 必须 | 每个页面以 PageHeader 开头并设置 `document.title` | 一致性、Host 标题镜像 |
| ✅ 必须 | `graft.json` 写 `"routing": { "bindable": true }`（有路由模板和小部件都需要） | 路径绑定与 isolated 挂载 |
| ✅ 必须 | Vite `base: "/"`，路由不设 `basename` | App 在独立 origin 的根路径运行 |
| ✅ 必须 | 字体、图片、脚本全部打包在 App 内 | Graft CSP 只允许 `'self'` |
| ✅ 必须 | 跨 App 跳转用 `bizsnap.nav.open`；App 内跳转用 RR `<Link>` / `navigate` | iframe 无 top navigation 权限 |
| ✅ 必须 | 在 `app.onSuspend` 中保存未提交的输入（草稿），`onResume` 恢复 | keepAlive 实例会被休眠（LRU，桌面最多 8 个、小屏 3 个存活实例） |
| ✅ 必须 | 数据访问经 Rootstock 后端（`rootstock.fetch`）；不得在前端直连第三方 API | 权限、审计、CSP |
| ❌ 不得 | 绘制顶栏、全局侧边栏、底部导航、Logo、用户菜单、通知铃铛 | Host 负责 |
| ❌ 不得 | 使用 App 内 Toast、自制全局遮罩 | 走 Host 方法 |
| ❌ 不得 | 外链字体/CDN 资源；`bg-white`/`text-gray-*` 等原色类；硬编码色值 | 主题、CSP |
| ❌ 不得 | 自行管理主题（`next-themes`、读 `prefers-color-scheme` 作为主判断） | 以 Host 为准 |
| ❌ 不得 | 占用全局快捷键（⌘K、`?`、Esc 的全局语义） | Host 保留 |
| ❌ 不得 | 依赖 `env(safe-area-inset-*)` 或在 iframe 内贴底绘制固定导航 | 安全区由 Host 处理 |
| ❌ 不得 | 绘制伪造的授权/登录弹窗 | 安全：授权只由 Host 绘制 |
| ❌ 不得 | 高频轮询（< 30s）；需要实时性时订阅 Host 事件 | 资源 |

### 10.2 路由与绑定

- BizSnap 清单 `routes[]` 声明 `{ path: "/crm", app: "acme.crm.web" }`，Host 以 `bind: { path: "/crm", title: true }` 挂载：App 路由 `/deals/42` ↔ Host URL `/crm/deals/42`。App 无需任何适配代码。
- 筛选、分页、Tab 等可分享状态**应**写入 URL（路径或查询参数）；Host 保留的查询参数（如 `lang`）不会传给 App（`hostParams`），同名 App 参数会被加 `app.` 前缀——App 不应使用 `lang` 等通用名作为参数名。
- 详情、快速创建等不离开当前页面的内容：`nav.open({ app, route }, { panel: true })` 在 Shell 的右侧面板中打开（面板中的 App 实例与主体区相互独立）；保存后调用 `nav.closePanel()` 关闭。
- 生成指向 Host 其他位置的链接：`await nav.hrefFor({ app, route })` 得到 `href`，用于 `<a>`（支持右键“新标签打开”与复制链接）；点击时仍调用 `nav.open`。
- Host 保留路径：`/`、`/apps`、`/settings`、`/admin`、`/api`、`/_`。

### 10.3 Host 方法清单（`@bizsnap/sdk`）

每个命名空间是一个 Graft 契约，App 用 `app.remote("host", Nav)`，在 React 中用 `useRemote("host", Nav)` 调用；参数由 Host 校验，调用方身份由 Graft 路由写入。完整类型见 [`packages/sdk/src/contracts.ts`](../../packages/sdk/src/contracts.ts)。

| 契约 | 方法 / 事件 | 用途 | UI 规范 |
|---|---|---|---|
| `User`（`bizsnap.user`） | `me()` → `{ id, name, email?, avatarUrl?, locale, timeZone, roles, tenant }` | 当前用户的显示信息；不含凭据 | — |
| `Nav`（`bizsnap.nav`） | `open(target, { replace?, newTab?, panel? })`、`hrefFor(target)`、`closePanel()`；`target` 为 `{ path }` 或 `{ app, route? }` | 跨 App / 到 Host 页面跳转；生成链接；`panel: true` 在右侧面板中打开（详情、快速创建），手机上全屏 | 标题由 Host 镜像 App 的 `document.title`，没有单独的设置方法 |
| `Ui`（`bizsnap.ui`） | `toast({ title, description?, level?: "info"\|"success"\|"warning"\|"error", action?: { label }, durationMs? })` → 是否点了 action | 全局反馈 | 桌面右上、移动端顶部；默认 5s 消失，错误应设 `durationMs: 0` 由用户关闭；同一 App 限频 |
| | `confirm({ title, description?, confirmLabel?, cancelLabel?, destructive? })` → `boolean` | 遮罩整个窗口的确认 | 仅用于不可逆且影响范围超出当前页面的操作；普通删除用 App 内 AlertDialog |
| | `shortcut(key)` → 是否已处理 | 转发全局快捷键（⌘K、Esc …） | `<BizSnapProvider>` 已自动转发（`isShellShortcut`），App 无需调用 |
| `Perm`（`bizsnap.perm`） | `check(perms)` → `Record<perm, boolean>`、`request(perms, { reason? })` → `{ granted, denied }`；事件 `changed` `{ granted, revoked }` | 用户委托权限 | 弹窗只由 Host 绘制；`reason` 一句话、说明用途；`request` 等待用户回答，不会超时 |
| `Notify`（`bizsnap.notify`） | 事件 `received` `{ id, title, body?, path?, appId, createdAt }` | 通知到达时刷新相关数据（展示由 Host 负责） | 发送通知由后端完成（§10.4） |
| `Audit`（`bizsnap.audit`） | `log({ action: "<对象>.<动作>", target?, data? })` | 前端业务审计 | 应优先在后端记录；`data` ≤ 8 KiB |
| `Widget`（`bizsnap.widget`） | `setTitle(t \| null)`、`setBadge(b \| null)`、`openSettings()` | 仅小部件实例 | §10.5 |
| Graft context | `theme`、`locale`、`timeZone`、`user`、`params` | 主题、语言、用户的时区（IANA 名）、当前用户（`{ id, displayName, avatar? }`，只用于显示）、挂载参数（小部件为 `{ widget, placement, config, size }`） | §4；日期时间按 `timeZone` 格式化 |

`perm.request` 的弹窗由 Host 绘制（桌面为对话框，手机为底部 Sheet），列出 App 的理由与权限全名：

<img src="images/permission-dialog.png" width="640" alt="Host 的授权弹窗（桌面）"> <img src="images/permission-sheet-mobile.png" width="195" alt="Host 的授权弹窗（手机，底部 Sheet）">

### 10.4 后端集成（摘要）

详见《[集成指南](../guide)》：`ctx.principal` 与 claims；用 `@bizsnap/server-sdk` 发通知、写审计、查用户目录；后端发现缺少用户委托权限时返回 `403 BIZSNAP_PERMISSION_REQUIRED`，前端 SDK 据此发起 `perm.request` 并重试一次。

数据访问（集成指南 §7.1）：每次 SQL 调用是一次到数据库的往返，一个请求的读取放进一个 `batch()`，不逐行查询；并发下必须成立的规则用 `batch(…, { expect })`；由用户输入拼成的列表、搜索查询用 `withBudget({ rowsRead })`。

### 10.5 小部件

#### 10.5.1 尺寸

在 `bizsnap.json` 的 `widgets[].size` 中以 [列, 行] 声明（12 列网格、行高 80px、间距 16px）：

| 规格 | [列, 行] | 约像素（1280 窗口） | 适用 |
|---|---|---|---|
| S | [3, 2] | ≈ 240 × 176 | 单个指标（StatCard） |
| M | [4, 3] | ≈ 330 × 272 | 小图表、短列表（5 行） |
| L | [6, 4] | ≈ 500 × 368 | 图表 + 图例、列表（8 行） |
| XL | [12, 4] | 全宽 × 368 | 宽表格、时间线 |
| 自定义 | min [2, 2]，max [12, 8] | | |

- **必须**声明 `default`，**应**声明 `min` / `max`；小部件内容必须在 `min` 到 `max` 的任何尺寸下可用（用 `@container` 适配：窄时隐藏次要信息、图表变迷你图）。
- 高度由网格决定，小部件不得依赖内容撑高；内容超出时内部滚动（只允许纵向）。用户可在 `min` 到 `max` 之间调整尺寸，新尺寸经 `params.size` 到达。按内容自适应高度暂不支持（Graft 0.5 已提供 `autoHeight`，网格布局是否采用〔待定〕）。
- 移动端单列，高度保持声明的行数。

#### 10.5.2 外观与行为

- 卡片外框、标题、菜单由 Host 绘制；小部件**不得**再画外边框与标题（标题可用 `Widget.setTitle` 动态修改，计数可用 `setBadge`，配置入口用 `openSettings`）。
- 内容内边距 16px（Host 外框不提供内边距）；背景透明（继承 `--card`）。
- 状态：加载用骨架屏；空数据用迷你空状态（图标 24px + 一行文字 + 可选链接）；错误显示一行错误 + 重试。
- 点击小部件内的主体内容**应**跳转到对应 App 页面（`Nav.open`）。
- 挂载方式：`history: "isolated"`，配置经 `params` 下发（变化即时到达 `app.context.params`）。
- 刷新：最短间隔 60s；离开视口会被休眠，恢复时刷新。

### 10.6 性能预算

基线：实测模板（RR 8 + radix + @graftweb/react + Tailwind 4）首包 JS 约 122 KB gzip、CSS 约 12 KB gzip。

| 指标 | 有路由 App | 小部件 / 无路由 App | 检查方式 |
|---|---|---|---|
| 首屏 JS（gzip） | ≤ 180 KB | ≤ 120 KB | `bizsnap check`（构建产物分析） |
| 单个路由懒加载块（gzip） | ≤ 60 KB | — | 同上 |
| CSS（gzip） | ≤ 25 KB | ≤ 20 KB | 同上 |
| `.graft` 包体积（不含 source） | ≤ 3 MB | ≤ 1 MB | 同上 |
| 单张图片 | ≤ 200 KB，优先 SVG / WebP | 同左 | 同上 |
| 已安装后热启动到可交互（Host 内，桌面中端机） | ≤ 1.0 s | ≤ 0.6 s | E2E 基准〔待建立〕 |
| 冷启动（首次安装后首次打开） | ≤ 2.5 s | ≤ 1.5 s | 同上 |
| 长任务 | 无 > 200 ms 的主线程任务 | 同左 | Graft watchdog 诊断 |
| 内存（稳定状态） | ≤ 150 MB | ≤ 60 MB | Chrome 任务管理器〔人工〕 |
| 轮询 | 间隔 ≥ 30 s（小部件 ≥ 60 s） | 同左 | 代码审查 |
| 后端 SQL 往返（每个请求） | 固定次数，不随数据行数增长 | 同左 | 应答的 `Server-Timing` `rs-sql` 的次数；管理后台「应用诊断」 |

超出预算需在 PR 中说明理由；DataTable 超过 500 行必须虚拟滚动或分页。

---

## 11. 移动端

### 11.1 Shell（< 768）

- 顶栏 52px：左侧菜单按钮（打开侧边栏抽屉）、中间当前标题（App 的 `document.title` 经 `bind.title` 镜像，过长省略）、右侧通知。
- 底部导航 56px + 安全区：仪表盘 / Apps / 收藏 1 / 收藏 2〔可配置〕/ 我的；图标 24px + 文字 11px；当前项 `--primary`。
- 侧面板、设置等使用全屏 Sheet（自下而上或自右向左）。
- Host 负责全部安全区（刘海、Home 指示条）；内容区 iframe 高度 = `100dvh - 52 - 56 - safe-area-bottom`。

<img src="images/mobile-dashboard.png" width="260" alt="手机：仪表盘单列、底部导航"> <img src="images/mobile-list.png" width="260" alt="手机：列表降级为卡片，筛选收进 Sheet，顶栏显示 App 标题">

### 11.2 Mini App（内容区宽度 < 768）

| 项 | 规则 |
|---|---|
| 间距 | `--bs-page-padding` 16px；区块间距 16px |
| 字号 | 正文可升到 16px（`text-md`），输入框字号 **必须 ≥ 16px**（防止 iOS 聚焦缩放） |
| 触控 | 目标 ≥ 44×44px；相邻目标间距 ≥ 8px；控件高 ≥ 40px |
| 页头 | 标题单行省略；次操作全部收进“更多”；主操作可变为右下 FAB（距边 16px，避开 Host 底部导航——FAB 在 iframe 内，Host 已扣除底部导航高度） |
| 表格 | 降级为卡片列表：主字段为标题、2–4 个关键字段为副行、状态 Badge 在右上；横向滚动表格仅用于“对比型”数据且需固定首列 |
| 筛选 | 搜索框常驻；其余筛选进入 Sheet；已选条件以 Chips 显示 |
| 表单 | 单列全宽；吸底操作栏（主按钮全宽或右对齐）；日期、选择器使用原生或 Sheet 式选择器 |
| 详情 | 单栏；属性分组可折叠；长子表改为“查看全部”进入子页面 |
| 对话框 | 变为自下而上的 Sheet，顶部有拖拽指示条，最大高度 90% |
| 手势 | 不依赖手势作为唯一操作方式（左滑删除必须有等价按钮）；不拦截横向滑动（可能与浏览器返回冲突） |
| 横屏 | 支持，不锁定方向 |
| 键盘 | 软键盘弹出时吸底操作栏应随之上移（`visualViewport` 处理由 `@bizsnap/ui` 提供） |

### 11.3 测试矩阵

最小测试宽度 360px；必测：iPhone（Safari）390×844、Android（Chrome）412×915、iPad 820×1180 竖/横、桌面 1280×800 与 1920×1080；亮/暗各一遍。

---

## 12. 附录

### 12.1 令牌与主题的实现

- 令牌：[`packages/ui/css/theme.css`](../../packages/ui/css/theme.css)（`:root` / `.dark` 两套取值、`@theme inline` 的 Tailwind 映射、密度与基础样式）；等宽字体在 `@bizsnap/ui/mono.css`。App 的 CSS 入口只需 `@import "@bizsnap/ui/theme.css";`。
- 主题函数（`@bizsnap/ui`）：`applyTheme(theme)`、`syncTheme(app)`（应用 `app.context.theme` 并订阅变化）、`sanitizeTokens(tokens)`（只保留 `OVERRIDABLE_TOKENS` 白名单中的令牌，并拒绝含 `;`、`{`、`}` 或过长的值）、`resolveMode(preference, systemDark)`、`systemPrefersDark()`、`brandTokens(color)`（由一个品牌色生成 `--primary` 等亮/暗两套值）、`TOKENS_VERSION`。
- React（`@bizsnap/ui/react`）：`<BizSnapProvider>`（主题同步、全局快捷键转发）、`useThemeMode()`、`isShellShortcut(event)`。
- Host 侧：用同一套函数计算 `theme`，经 `createHost({ theme })` 首次下发，偏好、系统配色或租户品牌变化时 `host.setContext({ theme })`。

### 12.3 发布检查清单

可自动（`bizsnap check`；目前已校验 `bizsnap.json` 与包内引用，其余各项逐步加入）：

- [ ] `graft check` / `rootstock check` 通过；`bizsnap.json` 通过 Schema 校验
- [ ] `graft.json` 含 `routing.bindable: true`；`routes.exclude` 含 `/assets/**`
- [ ] 依赖 `@bizsnap/ui`，`requires.designTokens` 与其版本兼容
- [ ] 无外链资源（扫描 HTML/CSS 中的 `http(s)://` 字体、样式、脚本）
- [ ] 无 Tailwind 原色类（`(bg|text|border|ring|fill|stroke)-(white|black|slate|gray|zinc|neutral|stone|red|…)-`）与硬编码颜色（`#hex`、`rgb(`、`oklch(` 出现在 App 源码中）
- [ ] 无 `next-themes` 依赖
- [ ] 性能预算（§10.6 前四项）
- [ ] 小部件声明 `size.default`，且 App 存在对应路由

人工：

- [ ] 亮/暗两种模式下逐页检查；品牌色替换后检查
- [ ] 360px、768px、1280px 三个宽度逐页检查；表格移动端降级
- [ ] 键盘走查主流程；焦点可见
- [ ] 每页有 PageHeader 与 `document.title`
- [ ] 无 App 内 Toast；跨 App 跳转使用 `bizsnap.nav.open`
- [ ] 休眠/恢复后未提交输入不丢失
- [ ] 文案通过 i18n，无硬编码用户可见文本

### 12.4 待决项汇总

| 项 | 内容 | 关联 |
|---|---|---|
| 品牌主色、Logo | 当前 hue 262 企业蓝为〔待定〕默认值 | §3.1.2、§4.4 |
| 租户可定制范围 | 是否开放圆角、字体缩放给租户（当前仅用户偏好） | §4.4 |
| 强制主题 | 是否允许租户强制亮/暗 | §4.1 |
| 文案称谓 | “你”/“您” | §8 |
| 底部导航收藏项 | 固定 2 个还是可配置 | §11.1 |
| 性能基准 | 热/冷启动目标需 E2E 基准验证 | §10.6 |
| 对比度 | 令牌数值需 CI 校验后定稿 | §3.1.6 |
| 小部件自适应高度 | 是否在网格中采用 Graft 的 `autoHeight` | §10.5 |

### 12.5 变更日志

- v0.1.4：Rootstock 0.5：后端数据访问（§10.4：批量读、批量期望、查询预算）；性能预算增加每个请求的 SQL 往返次数（§10.6，看 `Server-Timing`）。
- v0.1.3：Graft 0.5：首帧主题（§4.3，`data-graft-theme`）、`context.user` 与 `context.timeZone`（§10.3）、`Perm.request` 与 `Ui.confirm` 不会超时。
- v0.1.2：补充界面截图（`images/`：`npm run dev:full` 中安装 `examples/crm` 与 `examples/sales-report` 后截取，1280×800 与 390×844）。
- v0.1.1：焦点环不透明（≥ 3:1）并用 2px；语义色 subtle 背景改在 oklab 中混合（oklch 会让绿色在白底上偏红）；窄视口控件高 40px、卡片内边距 16px；对话框标题与卡片标题 18/600；Button sm 32 / lg 40；窄视口对话框为底部 Sheet；组件自带文字随 locale。
- v0.1：初稿。第 3、4、5、10、11 章完整，第 6–8 章为概要；令牌数值与 `packages/ui/css/theme.css` 同步，待对比度校验。Host 方法清单与 `@bizsnap/sdk` 契约同步。
