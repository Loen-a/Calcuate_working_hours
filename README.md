# 工时统计 · Workhours

一个仅供本机单用户使用的工时统计应用。React 前端由 FastAPI 提供，工时记录、主题和节假日缓存统一保存在 SQLite 数据库 `backend/data/workhours.db`。使用时启动本地服务并访问 `http://127.0.0.1:8000`，不要双击构建产物。

## 当前状态

应用通过 FastAPI 保存打卡、主题和节假日缓存，支持 version 1 和 version 2 备份恢复。已有数据库在启动时自动升级，支持上下班分开保存。2026/2027 年节假日使用内置官方安排，其他年份由后端直接下载。

## 技术栈

- **React 19** + **Vite** + **TypeScript**
- **Tailwind CSS v4**（`@tailwindcss/vite` 插件）
- **Recharts**（走势图）
- **vite-plugin-singlefile**（单文件产物）
- **FastAPI** + Python 内置 **sqlite3**（本地 API 与持久化）
- **Poetry**（项目内 Python 虚拟环境）
- **holiday-cn**（2026/2027 使用后端内置官方安排；其他年份从 jsDelivr / GitHub Raw 获取并缓存，含调休）

## 功能

- **月历视图**（`Calendar`）：周一起头的月历网格，点日期打卡 / 编辑；周末/法定假日标"休"，调休上班日标"班"。
- **顶部推荐卡**（`Dashboard`）：今天是工作日且尚未完成打卡时，按已保存的上班时间推荐下班。没有上班时间则用 **08:00**。
- **4 张统计卡**（`Dashboard`）：当月目标、已完成工时、盈余/缺口、工作日（已录入 / 本月工作日）。
- **走势图**（`TrendChart`）：当月累计盈余/缺口走势。
- **时间录入弹框**（`EntryModal` + `TimePicker`）：上班和下班可以分开保存，随时重开同一天补填。周末和法定假日的完整记录由「计入工时」开关决定是否作为补时长，默认关闭。
- **补时长 30 分钟向下取整**（`floorTo30Min`）。
- **请假（全天）**（`EntryModal` + 计算链路）：工作日弹框勾选后不录打卡，该天彻底踢出盈余/走势图/推荐下班/漏打卡提醒，avoid 9h 缺口。
- **漏打卡提醒**（`App`）：提示当月已经过去、未完成打卡且未请假的工作日。
- **时长统一格式** `X小时Y分钟`（分钟为 0 省略，hours 0 时只留"X分钟"）。
- **状态色**：盈余 navy / 缺口 plum / 加班 ochre / 周末 plum / 调休 navy / 无效 muted。
- **主题切换**（`Header` 右上「冷色 / 青绿」）：主题由后端 API 持久化到 SQLite；前端仍通过 `data-theme` 与 CSS 变量切换，业务组件不需要感知配色实现。
- **完整备份导出 / 导入**（`Header` 右上）：导出 version 2 JSON，包含 entries、主题与节假日缓存；导入同时兼容只迁移 entries 的旧版 version 1 JSON。

## 业务算法

### 工时 `calcNet(in, out)`
毛时长 − 与午休 `[12:00, 13:30]` 的重叠 − 与晚饭 `[19:30, 20:00]` 的重叠。

单边打卡在月历提示待补，补齐后才按计入规则计算工时和盈余。

### 9 小时标准
`DAILY_TARGET = 9`。当月目标 = `9 × 当月工作日数`。

### 工作日
- 周一至周五 且 不在节假日列表中 → workday
- 节假日列表中 `isOffDay: true` → 假日（rest）
- 节假日列表中 `isOffDay: false` → 调休上班（workday，即使在周末）

2026、2027 年使用后端内置的国务院办公厅官方安排（`backend/backend/services/builtin_holidays.py`）；其他年份由后端从 `holiday-cn` 获取。

### 周末补时长（计入工时开关）
`counts === true` → 计入；`false` → 不计入；缺省时 workday 默认 `true`、rest day 默认 `false`。

计入的 rest day：净工时 `floorTo30Min`（半小时向下），**直接加入** `done`，**不**经 9h 扣减（所以"盈亏"对补时长是 +net，不是 net − 9）。

### 请假（全天）
`leave === true` → 全天请假，不录打卡时间。该天**不贡献** `done`、`entered`、`workdayEntered`，走势图持平，推荐下班跳过，漏打卡提醒不包含——即完全从当月盈余计算中排除，避免请假日产生 9h 缺口。

### 盈余 / 缺口
```
balance = done − 9 × (计入的 workday 天数)
```
`done` = workday 精确 net 之和 + rest day 取整后 net 之和。

### 推荐下班时间
- 今天是工作日且打卡未完成时，目标日为今天。补齐、请假或休息日时，目标日为下一个工作日。
- 目标日为今天时，优先使用当天已保存的上班时间。其余情况以 `08:00` 为起点。
- 剩余工作日 = 目标日（含）到月末的 workday 数
- 今天只保存上班时间时，直接用当月盈余或缺口调整 9 小时目标。其余推荐按剩余工作日分摊余额。目标净工时限制在 6 到 12 小时。
- 下班时间由起点加 90 分钟午休和目标净工时得出，精确到分钟。结果跨过午夜时显示 `--:--`。

## 项目结构

```
frontend/
├── src/
│   ├── App.tsx              # 顶层 + state + 渲染 Dashboard / TrendChart / Calendar / Modal
│   ├── main.tsx             # 入口：createRoot + 挂载
│   ├── index.css            # Tailwind v4 + 设计 token（冷调调色板 + 字体）
│   ├── vite-env.d.ts        # 给 CSS import 补类型声明
│   ├── lib/
│   │   ├── types.ts         # WorkEntry / HolidayMap / DayInfo
│   │   ├── workHours.ts     # calcNet / fmtDuration / floorTo30Min / isEntryCounted
│   │   ├── holidays.ts      # dayInfo / workingDaysInMonth
│   │   ├── api.ts           # FastAPI 请求与备份上传/下载
│   │   ├── useCountUp.ts    # 数字补间 hook
│   │   ├── useMonthStats.ts # 当月统计共享 hook（Dashboard / 推荐卡复用）
│   │   └── useTheme.ts      # 将后端主题应用到 data-theme
│   └── components/
│       ├── Header.tsx       # 顶部 wordmark + 月份导航
│       ├── Dashboard.tsx    # 推荐卡 + 4 张统计卡
│       ├── TrendChart.tsx   # 累计盈余走势
│       ├── Calendar.tsx     # 月历
│       ├── EntryModal.tsx   # 录入弹框（含「计入工时」开关 + Net 预览）
│       └── TimePicker.tsx   # 自定义时间选择器（冷调 2 列滚轮）
├── index.html
└── package.json
backend/
├── backend/                 # FastAPI、API、services、repositories、SQLite 初始化
├── tests/                   # pytest 测试
├── data/                    # workhours.db 与手动下载的 JSON 备份
├── pyproject.toml
└── poetry.lock
docs/
├── agents/                  # Agent 协作规则、任务分诊和领域文档指引
├── frontend/                # 前端业务规则、项目日志和踩坑记录
└── backend/                 # 后端存储规则、设计规格、实施计划、项目日志和踩坑记录
```

## Windows 一键启动

在资源管理器中双击仓库根目录的 `start-workhours.cmd`：

1. 首次运行会把 Python 依赖安装到 `backend/.venv`，并安装 `frontend/node_modules`；不会修改全局 Python 环境。
2. 每次运行都会重新构建前端并启动本机 FastAPI 服务。
3. 服务健康后会打开一个普通的独立 Edge/Chrome 窗口。这个临时窗口不加载扩展或同步用户资料，因此不会反复出现扩展安装页或同步提醒；你平时使用的浏览器配置不会被修改。
4. 关闭这个专用普通窗口后，本次启动的 Uvicorn 服务会自动停止。

如果 8000 端口已被占用、缺少 Poetry/npm/Edge/Chrome，或依赖安装与构建失败，启动窗口会保留错误信息。脚本不会关闭已有浏览器，也不会终止未知的 8000 端口进程。

下面的手动命令仍适用于开发和排错。

## 安装、构建与运行

首次使用，在仓库根目录安装前后端依赖：

```bash
poetry -C backend install
npm --prefix frontend install
```

构建并启动：

```bash
npm --prefix frontend run build
poetry -C backend run uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

然后打开 `http://127.0.0.1:8000`。`build` 脚本会先执行 `tsc --noEmit`，再由 Vite 生成 `frontend/dist/index.html`；FastAPI 从固定的仓库路径提供该文件。如果页面返回 `503`，先重新执行构建命令。

开发前端时可另开终端执行 `npm --prefix frontend run dev`，Vite 地址为 `http://localhost:5173`。后端安装、启动和测试一律通过 Poetry；本项目**禁止使用全局 `pip install`**。

## 关键 prop / state 命名对照

| 概念 | `frontend/src/App.tsx` state | 传给子组件的 prop |
|---|---|---|
| 查看的年 | `viewY` | `y` |
| 查看的月 | `viewM` | `m` |
| 节假日映射 | `hMap` | `hMap` |
| 所有打卡 | `entries` | `entries` |

⚠️ 子组件里**永远**用 prop 名（`y` / `m`），**不要**用父组件 state 名（`viewY` / `viewM`）。本项目踩过这个坑两次，详见 `CLAUDE.md`。

## 设计 token

变量定义在 `frontend/src/index.css` 的 `@theme`，**所有业务组件通过工具类（`bg-paper` / `text-ink` / `border-rule` / `text-navy` 等）引用 `var(--color-*)`**——所以主题切换只需覆盖 CSS 变量，组件零改动。

### 冷色（默认）
- 背景 `paper` `#E4E6EA` · `surface` `#EEF0F3`
- 文字 `ink` `#15181C` · `ink-soft` `#5E646C`
- 边线 `rule` `#C5CACE`
- 盈余 `navy` `#2A4A6B` · 缺口 `plum` `#7A3A4E` · 加班 `ochre` `#8A6E1E`
- 字体：Display `Fraunces`（变体衬线，opsz+wght）· Body `Inter` · 数字 `JetBrains Mono` · 中文 `Noto Serif SC` / `Noto Sans SC`

### 淡雅青绿（`data-theme='teal'`）
- 背景 `paper` `#ECF2EF` · `surface` `#F4F8F6`
- 文字 `ink` `#1F2D2A` · `ink-soft` `#5A6B65`
- 边线 `rule` `#C8D4D0`
- 正 / 计入（替换 navy）`#2D6B5F` · 负 / rest（替换 plum）`#B36B5E` · 加班 ochre `#B0893D`
- 字体 sans：`"SF Pro Display", "PingFang SC", system-ui, -apple-system, sans-serif`

## 数据

- SQLite 文件：`backend/data/workhours.db`。`work_entries` 表包含 `leave` 列（请假标记，可空，0/1）。
- 2026、2027 年节假日数据已内置在后端；其他年份首次查看时从 `holiday-cn` 获取并写入 `holiday_cache`。
- 打卡、主题和节假日缓存都通过 `/api/*` 读写；浏览器 `localStorage` 不是正式数据源，后端不可用时也不会回退到浏览器存储。
- 顶栏 `导出` 下载 version 2 文件 `workhours-YYYY-MM-DD-HH-mm-ss.json`，可完整恢复 entries、主题和节假日缓存。
- 顶栏 `导入` 支持 version 2 完整恢复；旧版 version 1 仅替换 entries，不修改当前主题和节假日缓存。
- 网页不能静默指定下载目录；若希望手动备份默认落到 `backend/data/`，需在浏览器设置中修改下载位置。

详细的 API、事务和备份规则见 `docs/backend/业务规则/数据存储与备份.md`。
