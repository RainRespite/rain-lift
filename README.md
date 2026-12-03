# Rain Lift 网页版

添加到 iPhone 主屏幕的离线训练记录工具：纯静态 HTML/CSS/ES modules，无构建步骤、无外部运行依赖。当前版本 **v2.4.0**（以 `package.json` 为准）。

正式入口：[https://rainrespite.github.io/rain-lift/](https://rainrespite.github.io/rain-lift/)（GitHub Pages，`main` 分支 `docs/` 目录）。Sites 是另一独立入口，数据与正式入口不互通，不作为手机入口。

## 快速开始

1. Safari 打开正式入口 → 分享 → 添加到主屏幕。
2. 首次打开保持联网；进入「设置」，确认「离线使用：已就绪」。
3. 可选：飞行模式复测；在设置中按需导出备份。
4. 更新：联网打开或返回应用时自动检查；新版就绪后按提示刷新，进行中的训练和编辑弹窗不会被自动打断。

## 交接状态（给下一个智能体）

- 基线：v2.4.0 发布提交 `938e504`、标签 `v2.4.0`；其后可能只有文档提交。工作区应保持干净。
- 测试：`npm test` 426 项通过、0 失败；最近一次浏览器 QA 见 [qa/v2.4.0/browser.txt](qa/v2.4.0/browser.txt)。
- 推送阻塞：命令行 `gh` token 对 `RainRespite/rain-lift` 返回 **403**；提交与标签都在本地。GitHub Desktop 已安装并打开过仓库，可用它推送；或先 `gh auth refresh -h github.com -s repo`。
- 线上 GitHub Pages 仍为 **v2.2.4**，落后本地 2.4.0；推送后需核对线上 `APP_VERSION`、SW 缓存与设置页版本。
- 样本数据：用户常用 `/Users/rain/Downloads/RainLift-2026-12-01.json`（32 次训练，含个人备注）。**不要提交到公开仓库**；换机器时该文件可能不存在。
- 接手前先读 [AGENTS.md](AGENTS.md)、[CHANGELOG.md](CHANGELOG.md) 顶部与 [版本工作记录索引](docs/version-work-records.md)。

## 功能

- **训练**：固定计划 + 当日选动作；「今日训练」按固定在前、勾选在后建立训练；记组支持次数快捷键、重量加减、补录、修改与撤销。
- **组型与努力程度**：普通、热身、递减、力竭；可在休息面板补记 RPE / RIR，历史中补注、改分或清空。
- **休息计时**：绝对截止时间倒计时，可加减 15 秒或提前结束；iPhone 可把剩余秒数交给系统时钟，在灵动岛/锁屏查看。
- **历史**：按训练查看、整次删除与「最近删除」恢复；动作逐组历史、PR 与进步曲线（30 / 90 天 / 全部）。
- **动作库**：按背、肩、胸、腿、核心、手臂及自定义主类分组；支持多选添加、改名与改分类，历史保留当时快照。
- **AI 今日推荐**：动作由你选定（计划固定 + 当日勾选），AI 对每个动作给出**逐组**建议：组型、重量、次数、组间休息、趋势、带依据标签的理由和下次进阶条件。采用后组数/重量/次数/休息写入当天覆盖，并在当日计划逐组显示、可逐组编辑。「按动作库」仍可让 AI 从主类候选里挑动作。
- **健康**：导入快捷指令导出的 Apple Health JSON，预览确认后保存；按来源查看 7 天趋势、导出与删除；可选从自建 Cloudflare Worker 自动同步。
- **AI 助手**：用自己的阿里云百炼 Key 解读训练简报、回答追问；AI 只读，不能修改训练、健康或计划。
- **身体档案**：身高、性别选填；体重一次设置持续沿用，自重组保存当次参考体重快照与额外负重。
- **备份**：训练、健康、动作类型分别导出；另有包含全部本机分区的完整备份与恢复预览。
- **离线与更新**：Service Worker 预缓存全部静态资源；联网时检查更新，保留本地记录和正在编辑的草稿。

## 项目结构

纯静态站点，无打包器。`docs/` 是发布源目录（GitHub Pages 直接提供服务，其中的交付/审计文档也会公开访问），`dist/` 是 `npm run sync` 后的副本。

| 文件 | 职责 |
| --- | --- |
| `docs/index.html` | 页面骨架与资源版本查询串 |
| `docs/app.js` | 应用入口、路由、训练/历史/当日页 UI |
| `docs/data.js` | 训练数据校验、计划/当日选择、`todayExercises`、`applyDayPlan`、`skipFixed`、逐组覆盖 |
| `docs/ai-context.js` | 系统提示词、AI 对话/今日推荐的消息构造、文献白名单 |
| `docs/ai-plan.js` | 每动作最近 5 次逐组证据、建议、`buildDayDetail` |
| `docs/ai-day.js` | 今日推荐草稿解析、reconcile、逐组校验、采用 payload |
| `docs/ai-ui.js` | AI 面板、今日推荐卡片、生成/补发/采用流程、`<data>` 构造 |
| `docs/ai-client.js` | 百炼 Key/设置/对话/流式请求 |
| `docs/ai-brief.js` | AI 对话用的训练简报（与今日推荐的 `<data>` 不同） |
| `docs/training-science.js` | 周容量、恢复信号与本地训练科学规则 |
| `docs/health*.js` | 健康数据导入、趋势、可选 Worker 同步 |
| `docs/body-profile.js` / `body-ui.js` | 身体档案与体重快照 |
| `docs/load.js` / `exercise-meta.js` | 负重模式与动作类型 |
| `docs/sw.js` | Service Worker 缓存名与资源列表 |
| `tests/` | Node 内置测试；`readme-consistency.test.mjs` 校验版本与文档链接 |
| `qa/v2.3.4/` | 最近一次测试输出、浏览器核验与截图 |

## AI 今日推荐链路

1. 用户在当日页选动作（计划固定 + `plan.daily.ids`），`todayExercises()` 得到本次清单。
2. `ai-ui.js` 的 `dayDataFor()` 构造 `<data>`：
   - 每个动作最近最多 5 次训练的逐组记录（组型、重量、次数、RPE、记录到的休息）、`setCount`；
   - `step`、`defaultWeight`、`repRange`、`defaultTarget`、`defaultRest`、`loadMode`、`lastTrainedHoursAgo`；
   - 身体档案、本周各肌群已完成组数、恢复状态（睡眠/HRV/静息心率；无健康数据时为 `unknown`）。
3. `streamChat` 调用百炼，逐组计划输出上限 **4096 tokens**。
4. `parseDayRecommendation()` 用配对花括号提取 JSON（可跳过围栏/前后说明），只接受 `<data>.exercises` 里的 id；逐组校验组型/重量/次数/休息，工作重量限制在最近一次 ±2 step 且 ±10%。
5. 若 AI 漏掉部分已选动作，`ai-ui.js` 会只带这些动作补发一次并合并；仍缺失才用默认值并在草稿 notes 提示。
6. 草稿存 `rainlift.ai.day.v1`；「采用」写入 `plan.daily.overrides[id]` 的 `target`、`reps`、`weight`、`rest`、`setPlan`。当日页头部显示覆盖后的目标/休息/重量，下面逐组列出推荐。

提示词证据规则：每条 `why` 必须带用户数据数字和 [文献]/[经验]/[数据] 标签。文献白名单仅 **ACSM 2026、Schoenfeld 2017、Schoenfeld 2016、Grgic 2017**；力竭依据 ACSM 2026；不含 Refalo 2023 与 Grgic 2018；加重幅度、热身、休息取值等定量建议标 [经验]。

## 数据与隐私

默认所有数据只保存在当前浏览器本地，不上传。只有以下两类请求会离开设备：

| 场景 | 发送内容 | 接收方 | 触发 |
|---|---|---|---|
| AI 对话 / 今日推荐 | AI 对话发训练简报；今日推荐发 `<data>`：每个动作最近最多 5 次逐组重量/次数/RPE/休息、默认参数、身体档案、本周组数与恢复状态。不含训练备注、健康原始记录和 AI Key | 阿里云百炼（使用你自己的 Key） | 点击生成或发送时 |
| 健康自动同步（可选，默认关闭） | 最新一份 `rainlift-health` JSON | 你自己的 Cloudflare Worker | iOS 快捷指令定时 POST；打开健康页时读取并预览或自动导入 |

- AI Key 只存本机 `rainlift.ai.settings.v1`，掩码显示，不进入网址、日志或备份；清除 Key 会删除本机 AI 对话。
- 健康自动同步未配置地址和令牌时不会发起请求；断开只删除本机配置。
- 完整报告只在「健康与 AI」手动生成/导出，不随每次提问发送。

## 数据模型

| 数据 | 键 | 说明 |
| --- | --- | --- |
| 训练（当前） | `rainlift.web.v2` | 训练格式 `version: 2`；带负重会话另有 `loadSchemaVersion: 1` 快照 |
| 训练（旧版） | `rainlift.web.v1` | 只读迁移；`v2` 存在时以 v2 为准 |
| 健康 | `rainlift.health.v1` | 上限 2 MiB / 10,000 条 |
| 动作负重类型 | `rainlift.exercise-meta.v2` / `v1` | v2 优先，v1 兼容读取 |
| 身体档案 | `rainlift.body-profile.v1` | 身高、性别、体重变更事件 |
| AI 设置 / 对话 / 今日草稿 | `rainlift.ai.settings.v1`、`rainlift.ai.chat.v1`、`rainlift.ai.day.v1` | 不进入完整备份 |
| 健康同步配置 | `rainlift.health.sync.v1` | 不进入完整备份 |

当日计划字段：

- `plan.daily.ids`：今天额外选入的动作；
- `plan.daily.skipFixed`：今天临时跳过的固定动作（动作库模式使用），可逐个/全部恢复；
- `plan.daily.overrides[id]`：今天的 `target`、`reps`、`weight`、`rest`、`setPlan`（逐组数组）。

完整备份为 `rainlift-full-backup` v1，最低应用版本 `1.8.2`，上限 16 MiB，含训练（v1/v2）、健康、动作类型（v2/v1）与身体档案六个分区；不含 AI 设置、对话、今日草稿和健康同步配置。恢复前校验全部分区并保留恢复前副本与中断回滚日志。

## 已知限制

- 本地存储可能被清除、回收或随换机丢失；持久化申请不构成永久保留保证。
- Safari 与主屏幕可能不共享存储；GitHub Pages、Sites、localhost 是不同来源，数据不互通。
- 没有原生 HealthKit/Watch App；健康依赖快捷指令导出，自动同步需自建 Worker 与 iOS 自动化。
- AI 需要联网和有效百炼 Key；模型仍可能漏项或返回不合规 JSON（已做一次补发与本地校验，但不保证 100%）。真实百炼回答质量与 iPhone 真机仍待用户验收。
- 灵动岛由系统时钟独立计时；网页内调整休息时需到「时钟 → 计时器」处理原系统提醒。
- 线上版本以设置页显示为准，Pages 部署可能晚于仓库提交。

## 开发与验证

```sh
npm test        # Node 内置测试，当前 426 项通过
npm run sync    # 把 docs/ 静态资源复制到 dist/
```

本地预览（内置浏览器或普通浏览器）：

```sh
cd /Users/rain/Documents/ChatGPT/Rain‘s fitness/rain-lift-main
python3 -m http.server 8780 --bind 127.0.0.1 --directory dist
# 打开 http://127.0.0.1:8780/
```

注意：`localhost` 与 Pages 是不同 origin，数据不互通；不要向日常入口导入 `qa/` 里的合成测试文件。

## 发布与版本规则

- **修 bug、没有新增功能只递增 patch**（如 2.3.2 → 2.3.3）；新增功能才升 minor。
- **先复现、再升版本**：至少运行 `npm test` 与该版本的浏览器 QA，并覆盖用户报告的具体场景（如部分动作漏返回、JSON 截断）；不得先升版本后补验证。
- 发布时同步 `package.json`、`docs/app.js` 的 `APP_VERSION`、`docs/index.html` 与各模块的 `?v=`、`docs/sw.js` 的缓存名与资源列表；`npm test` 会校验一致性。
- 更新 `CHANGELOG.md` 与 `docs/version-work-records.md`，运行 `npm run sync`，提交并打标签。
- 推送后核对 Pages 线上静态文件、SW 缓存与设置页版本。

当前标签：`v2.3.0` → `d86b5c7`，`v2.3.1` → `38aae1a`，`v2.3.2` → `b47a975`，`v2.3.3` → `98e22b8`，`v2.3.4` → `8456aa4`，`v2.4.0` → `938e504`（均未推送到远端）。

## 文档索引

- [更新日志](CHANGELOG.md) · [版本工作记录索引](docs/version-work-records.md)
- [v2.4.0 交付与验收](docs/v2.4.0-delivery.md) · [测试](qa/v2.4.0/tests-final.txt) · [浏览器核验](qa/v2.4.0/browser.txt)
- [训练科学依据](docs/training-principles.md)
- [Apple Health 快捷指令协议](docs/apple-health-shortcuts.md) · [健康自动同步部署](docs/health-sync-setup.md) · [Worker 说明](worker/README.md)
- [手机端更新步骤与数据保护](docs/mobile-update.md) · [旧版恢复说明](docs/rollback-v1.8.md)
- [发布要求](AGENTS.md)
