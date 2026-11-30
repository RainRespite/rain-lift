# 训练科学依据与应用规则

本文说明 v2.2.2 的「AI 今日推荐」依据什么、哪些是研究结论、哪些是本应用的保守规则。适用于健康成人的一般增肌与力量训练，不构成医疗、康复或个体化处方；有疼痛、伤病或疾病时请咨询医生或康复治疗师。

## 1. 应用内规则

| 规则 | 应用中的做法 | 依据 |
| --- | --- | --- |
| 渐进超负荷 | 只有最近一次**所有工作组**都达到次数上限、且没有力竭或 RPE > 8 的记录时，才加一个最小步进；否则保持重量 | ACSM 2026；Schoenfeld 2017 |
| 周容量 | 大肌群（胸/背/腿）每周 10–20 组，肩 8–18，手臂 6–14，核心 6–16；固定计划先占容量，可选动作只补缺口，超过上限不加 | Schoenfeld 2017；ACSM 2026 |
| 频率与分配 | 同一肌群每周至少 2 次更便于分配容量；48 小时内不重复堆高同一肌群的**可选**容量（应用内保守规则） | ACSM 2026；Grgic 2018 |
| 努力程度 | 多数组保留 1–3 次余力；记录到力竭或 RPE > 8 时保持重量，不追加强度 | Refalo 2023 |
| 恢复信号 | 近 3 天睡眠平均 < 6 小时、HRV 低于基线 15%、静息心率高于基线 5 次/分；出现 2 个信号（或睡眠 < 5 小时）判为「偏低」：不加重、可选动作各减 1 组 | 应用内保守规则，不是经验证的恢复评分 |
| 可选动作 | 只从本周容量低于上限、且剩余容量 > 0 的肌群中选；优先补低于下限的肌群 | ACSM 2026；Schoenfeld 2017 |
| 本地强制 | 模型返回的组数只能在建议值 ±1 组内、重量只能在 ±1 个步进内；超出会被拉回，并把理由改成实际依据 | 本应用校验逻辑 |

固定计划动作始终保留；容量超限时先削减可选动作，再考虑固定动作之外的调整。AI 只负责在规则内挑选和微调，不修改固定计划。

## 2. 这些规则来自哪里

### ACSM 2026 立场声明

Currier BS, D'Souza AC, Fiatarone Singh MA, et al. American College of Sports Medicine position stand. **Resistance training prescription for muscle function, hypertrophy, and physical performance in healthy adults: an overview of reviews.** *Medicine & Science in Sports & Exercise.* 2026;58(4):851–872. DOI: [10.1249/MSS.0000000000003897](https://doi.org/10.1249/MSS.0000000000003897)

该声明是 ACSM 自 2009 年后时隔 17 年的更新，汇总系统综述证据，面向健康成人。公开摘要与解读普遍强调：每周至少 2 次抗阻训练、覆盖主要肌群、渐进增加负荷；增肌需要足够周容量，负荷范围较宽（在努力程度足够时 30–100% 1RM 都可增肌）；力量提升更偏向较高负荷（如 ≥80% 1RM）；训练至力竭并非必需，个体差异较大。

### 周组数与增肌的剂量反应

Schoenfeld BJ, Ogborn D, Krieger JW. **Dose-response relationship between weekly resistance training volume and increases in muscle mass: a systematic review and meta-analysis.** *Journal of Sports Sciences.* 2017;35(11):1073–1082. DOI: [10.1080/02640414.2016.1210197](https://doi.org/10.1080/02640414.2016.1210197)

该荟萃分析显示每周组数与肌肉增长存在剂量反应关系，每肌群每周 10 组以上通常优于更低容量；更高容量收益递减、个体差异大。因此应用把 10–20 组作为大肌群的通用区间，而不是硬性目标。

### 力竭与余力

Refalo MC, Helms ER, Trexler ET, Hamilton DL, Fyfe JJ. **Influence of resistance training proximity-to-failure on skeletal muscle hypertrophy: a systematic review with meta-analysis.** *Sports Medicine.* 2023;53(3):649–665. DOI: [10.1007/s40279-022-01784-y](https://doi.org/10.1007/s40279-022-01784-y)

力竭与非力竭训练的增肌差异很小；接近力竭会增加急性疲劳。应用默认保留 1–3 次余力，记录到力竭或高 RPE 时不加重。

### 频率

Grgic J, Schoenfeld BJ, Davies TB, Lazinica B, Krieger JW, Pedisic Z. **Effect of resistance training frequency on gains in muscular strength: a systematic review and meta-analysis.** *Sports Medicine.* 2018. DOI: [10.1007/s40279-018-0872-x](https://doi.org/10.1007/s40279-018-0872-x)

更高训练频率对力量有小幅优势；把总容量分散到每周至少 2 次更容易执行。应用据此提示「同一肌群每周至少 2 次」，并把 48 小时不重复堆高容量标为应用内保守规则，而非论文结论。

## 3. 明确不做的

- 不根据单次睡眠、HRV 或静息心率做诊断、恢复评分或疾病判断。
- 不自动做周期化、减载周或 1RM 测试；状态持续下降时只提示减量或保持。
- 不把未确认负重类型、自重原记录或辅助负重当成外部负重来加重。
- 不保证增肌、减脂、力量或康复效果；计划与动作选择仍由用户确认。

## 4. 数据与可解释性

- 建议在本地计算，AI 只收到精简报告、最近表现证据和容量规则，不发送健康原始记录。
- 每次推荐后，应用会显示本周组数、恢复信号和规则依据；被本地拉回的数值会在理由中说明。
- 规则阈值是通用默认值，可在后续版本按个人反馈调整；当前不提供自定义阈值界面。
