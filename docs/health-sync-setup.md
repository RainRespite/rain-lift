# 自动同步：快捷指令 → 你的 Cloudflare Worker → Rain Lift

v2.2.0 起，健康页可选「自动同步」。链路：

```
Apple Watch / iPhone 健康
        │  每天定时
        ▼
iOS 快捷指令（生成 rainlift-health v1 JSON）
        │  POST /ingest（Bearer 令牌）
        ▼
你自己的 Cloudflare Worker + KV（只存最新一份）
        │  GET /health（Bearer 令牌）
        ▼
Rain Lift 网页版（预览或自动导入，合并去重）
```

全程不使用第三方健康 App、不需要付费订阅；Worker 用 Cloudflare 免费额度即可。健康数据会离开手机、存放在你自己的 Cloudflare 账号里；训练记录始终不上传。

## 0. 准备

- 一个免费 Cloudflare 账号；
- 手机入口网址（默认发布来源 `https://rainrespite.github.io`）；
- 你现有的「Rain Lift 健康导出」快捷指令，且能输出 [协议](apple-health-shortcuts.md) 规定的 JSON。

## 1. 部署 Worker

按 [worker/README.md](../worker/README.md) 操作，核心只有四件事：

1. 新建 Worker，粘贴 `worker/worker.js`；
2. 新建 KV 命名空间，并以变量名 `HEALTH` 绑定；
3. 设置 Secret `SYNC_TOKEN`（至少 16 位随机字符）；
4. 设置变量 `ALLOWED_ORIGINS`，默认 `https://rainrespite.github.io`；如果你从别的网址打开应用，把它也加进去（逗号分隔）。

部署完成后记下地址，例如：

```
https://rainlift-health-sync.example.workers.dev
```

自测：

```sh
curl -s https://<worker>/                                  # {"ok":true,...}
curl -s -H "Authorization: Bearer <SYNC_TOKEN>" https://<worker>/health
```

第一次 `/health` 返回 404 是正常的：还没有上传过数据。

## 2. 改造现有快捷指令

打开你已验证能读取健康样本的快捷指令，在生成顶层字典之后：

1. 添加 **获取 URL 内容**；
2. URL：`https://<worker>/ingest`；
3. 方法：**POST**；
4. 请求头：`Authorization` = `Bearer <SYNC_TOKEN>`（注意中间有一个空格）；
5. 请求体：**JSON**，文件选择顶层字典（不是文本）；
6. 原来的「存储文件」可以保留作为本机备份，也可以删除。

手动运行一次，应看到返回：

```json
{ "ok": true, "storedAt": "2026-11-30T12:00:00.000Z", "bytes": 1234, "records": 42 }
```

> 你的快捷指令如果目前只导出步数样本，也可以先只同步步数；应用会显示步数趋势，其他指标等你在快捷指令里扩展后再出现。协议与字段映射见 [apple-health-shortcuts.md](apple-health-shortcuts.md)。

## 3. 每天自动运行

iPhone「快捷指令 → 自动化 → 新建自动化 → 时间」：

- 选一个你通常在用手机的时间（例如 21:30）；
- 打开「立即运行」，关闭「运行前询问」；
- 动作选「运行快捷指令」，选择上面的快捷指令。

注意：

- iOS 由系统决定后台实际执行时机；锁屏、重启后未解锁、健康数据尚不可读时可能延后。重启后先手动打开一次快捷指令或健康 App。
- Apple Watch 的数据要先同步到 iPhone「健康」；刚运动完立刻运行可能还没有 Watch 记录。
- 失败不影响本机已有数据；下次运行会带最近 7 天，自动补齐。

## 4. 在 Rain Lift 中连接

设置 → 健康与 AI → **自动同步（可选）**：

1. 填 Worker 地址与令牌；
2. 「保存并测试连接」：第一次会弹出导入预览，确认后才写入本机；
3. 确认过一次后，可点「开启自动导入」，以后打开健康页时自动合并，不再逐次弹窗；
4. 打开健康页时最多每 10 分钟自动尝试一次；也可随时点「立即同步」；
5. 「断开自动同步」只删本机地址、令牌和同步状态，不动本机健康记录，也不删服务器数据。

地址和令牌只保存在当前网址的本机存储；换网址或清除网站数据后需要重新配置。

## 5. 隐私与边界

- 数据只发给你自己账号下的 Worker；不发开发者、不发第三方。
- Worker 只保存最新一份上传，不含训练记录、备注或 AI Key。
- 服务器端数据可用 Cloudflare 控制台删除 KV 命名空间；删除后旧地址返回 404。
- 令牌泄露时，在 Worker 里更换 `SYNC_TOKEN`，再在应用里重新保存即可让旧令牌失效。
- 2 MiB / 10,000 条是单次上传上限；超过时缩短快捷指令的日期范围。

## 6. 常见问题

| 现象 | 处理 |
| --- | --- |
| 应用提示「无法连接同步服务器」 | 检查地址是否 `https://`、Worker 是否已部署、手机网络；CORS 还需把当前网址加入 `ALLOWED_ORIGINS` |
| 提示「同步令牌不正确或请求被拒绝」 | 应用里重新粘贴完整令牌；确认 Worker Secret 名称是 `SYNC_TOKEN`；快捷指令请求头是 `Bearer ` + 令牌 |
| 提示「同步服务器还没有数据」 | 先在快捷指令里手动运行一次；确认它请求的是 `/ingest` 且返回 `ok:true` |
| 快捷指令返回 413 | 单次超过 2 MiB 或 10,000 条，缩短日期范围 |
| 快捷指令返回 400 | JSON 不符合协议：检查 `format/version/timeZone/exportedAt/records`，以及数值/单位/时区格式 |
| 浏览器控制台 CORS 错误 | `ALLOWED_ORIGINS` 缺少当前网址（例如 `https://rainrespite.github.io`） |
| 自动运行没发生 | iOS 自动化需要手机解锁且健康数据可读；改为你常用手机的时间，或先手动运行 |
| 换了新手机/新网址 | 新网址数据独立：重新填地址和令牌；旧记录用完整备份迁移 |
