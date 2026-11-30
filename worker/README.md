# Rain Lift 健康同步 Worker

一个单文件 Cloudflare Worker：手机快捷指令把 `rainlift-health` v1 JSON `POST` 到这里，Rain Lift 网页版再从 `GET /health` 读取。只保存**最新一份**数据，免费额度足够个人使用。

## 接口

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| GET | `/` | 无 | 健康检查，返回 `{ok:true}` |
| POST | `/ingest` | `Authorization: Bearer <SYNC_TOKEN>` | 保存最新上传；最大 2 MiB、10,000 条 |
| GET | `/health` | 同上 | 返回 `{storedAt, bytes, payload}` |

- 只接受 `format: "rainlift-health"`、`version: 1` 的 JSON。
- KV key 固定为 `health:latest`，后一次上传覆盖前一次；快捷指令建议每次带最近 7 天，漏一天下次会补齐。
- 浏览器跨域只允许 `ALLOWED_ORIGINS` 中的来源（默认 `https://rainrespite.github.io`）。curl 等无 Origin 请求不受此限，但仍需令牌。
- 令牌至少 16 位；未配置或不足 16 位时所有读写都会失败。

## 部署（Cloudflare 控制台）

1. 注册/登录 Cloudflare，进入 **Workers & Pages → Create → Worker**，命名如 `rainlift-health-sync`。
2. 用本目录的 `worker.js` 覆盖默认代码，先 **Deploy**。
3. **Storage & Databases → KV → Create namespace**，命名 `rainlift-health`。
4. 回到 Worker → **Settings → Variables and Bindings**：
   - KV namespace binding：变量名 `HEALTH`，选择刚建的命名空间；
   - Plaintext variable：`ALLOWED_ORIGINS = https://rainrespite.github.io`（多个用英文逗号分隔）；
   - Secret：`SYNC_TOKEN`，值用至少 16 位随机字符，例如 `openssl rand -hex 24`。
5. 重新 Deploy。记下 `https://<worker>.<子域>.workers.dev`。
6. 自测：

```sh
curl -s https://<worker>.workers.dev/
curl -s -H "Authorization: Bearer <SYNC_TOKEN>" https://<worker>.workers.dev/health   # 首次应为 404
```

## 部署（wrangler）

```sh
cd worker
npx wrangler login
npx wrangler kv namespace create HEALTH   # 把返回的 id 填进 wrangler.toml
npx wrangler secret put SYNC_TOKEN        # 交互输入随机令牌
npx wrangler deploy
```

## 上传示例（快捷指令之外的手工测试）

```sh
curl -s -X POST https://<worker>.workers.dev/ingest \
  -H "Authorization: Bearer <SYNC_TOKEN>" \
  -H "Content-Type: application/json" \
  --data-binary @RainLift-Health.json
```

成功返回 `{ "ok": true, "storedAt": "...", "bytes": 1234, "records": 42 }`。

## 常见问题

| 现象 | 处理 |
| --- | --- |
| 部署提示「You need to register a workers.dev subdomain」 | 在 Cloudflare 控制台 Workers 页面注册一次账号级 workers.dev 子域，或用 API `PUT /accounts/<id>/workers/subdomain` |
| 刚部署后 HTTPS 报 TLS handshake failure | 新 workers.dev 子域通常需要 2–3 分钟生效，稍后重试 |
| 浏览器请求报 CORS | 把当前网址加入 `ALLOWED_ORIGINS`（默认只允许 `https://rainrespite.github.io`） |

## 安全与隐私

- 令牌只放在 Worker Secret 和应用本机存储，不要写进仓库、截图或快捷指令分享链接。
- 数据存放在你 Cloudflare 账号的 KV 中；删除命名空间或改令牌即可让旧数据/旧客户端失效。
- Worker 不记录请求体；响应带 `Cache-Control: no-store`。
- 应用默认纯本地，只有你配置地址和令牌后才会发起同步请求。
