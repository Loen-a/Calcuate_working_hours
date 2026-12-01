# 本地 Markdown 任务跟踪

- 每个功能使用 `.scratch/<feature-slug>/`，规格写入 `spec.md`。
- 每个实施任务单独写入 `issues/<NN>-<slug>.md`，按依赖顺序从 `01` 编号。
- 在规格或任务开头用 `Status:` 记录分诊状态，取值见 [分诊标签](triage-labels.md)。
- 在任务开头用 `Blocked by:` 记录阻塞它的任务编号。读取任务时使用文件路径，或按所属功能和编号查找。
- 评论和讨论记录追加到相应文件末尾的 `## Comments` 下。

## Wayfinding operations

- 决策地图写入 `.scratch/<effort>/map.md`。每个待决问题单独写入 `issues/<NN>-<slug>.md`，从 `01` 编号。
- 用 `Type:` 标明 `research`、`prototype`、`grilling` 或 `task`，用 `Blocked by:` 列出阻塞编号。所有阻塞项标为 `resolved` 后，该任务可以领取。
- 按编号选择第一个待处理、无阻塞、未领取的任务，开始前写入 `Status: claimed`。
- 完成后在 `## Answer` 下记录结论，改为 `Status: resolved`，并在地图的 `Decisions-so-far` 中追加结论摘要和任务链接。
