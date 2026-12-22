# 测试站账号与云存档

入口在存档管理器。账号用 3–32 位文字、数字、下划线或短横线，密码 10–128 位；注册后直接登录。当前没有密码找回流程，请保存好账号和密码。

登录后同步两个规则下的正常角色存档，使用单角色导出相同的 `dhsheet/10` JSON 内容并附上存档名称和来源身份。只同步文字与数值，排除头像、卡图和本机图片引用。回收站、卡包安装和房间码仍留在本机。云端覆盖和并集均保留本机能够匹配的已有图片，换设备不会下载图片。

首次注册的空云端自动接收本地集合。再次登录、刷新恢复会话或其他设备改变云端后，只要两边不同就暂停同步，显示三个选择：本地完整覆盖云端、云端完整覆盖本地、保留两边的并集。覆盖前有确认。未选择时不写任何一边。

并集按来源身份、存档名称和规范化的角色文字 JSON 比较，忽略 JSON 键顺序、排列顺序、时间戳和图片。未变角色一份，修改前后各一份，主动复制的角色仍各自保留。新增版本使用独立 ID，但保留来源身份，后续登录不会再次重复添加。每个规则合并后最多 30 张，恰好 30 张可选，超过即禁用。15 张中改 5 张并新增 5 张的并集为 25 张；新增 15 张时并集 35 张，禁用。

退出登录立即停止客户端上传并取消等待中的请求，然后撤销服务端当前会话。其他标签页同时暂停。网络中断时本机保持退出，不会因刷新自动恢复上传。重新登录仍先检查差异。已在退出前完成的请求属于退出前的保存；服务端不接受已撤销会话继续提交。

## 服务与部署

Cloudflare Pages Functions `/api/cloud/*` 配合独立 D1 数据库 `dhsheet-cloud-preview`。`wrangler.jsonc` 仅给本地和 preview 绑定数据库，production 明确不绑定。主分支和正式域名不在本次发布范围。将来上线账号功能前须另配生产数据库并迁移。

密码通过 Node Crypto 原生 scrypt（随机盐、N=32768、r=8、p=3）存储派生值，使用 [OWASP 的 32 MiB 配置](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt)。Workers 线上会拒绝 600000 次 PBKDF2，即使本地模拟通过，也不能采用该实现。会话使用随机令牌，数据库仅存令牌摘要，Cookie 为 HttpOnly、SameSite=Strict，HTTPS 下使用 Secure；写请求校验同源。登录和注册按 IP 与账号限流，错误不会返回密码或数据库细节。

角色集合整体不超过 16 MiB UTF-8 JSON，分块存入 D1。每次写入用旧版本号和有效会话检查，在同一个 D1 batch 事务中更新版本及全部 JSON 分块；过期版本返回 409，重新让用户选择。更新失败保留上一版集合。

## 本地验证

使用 PowerShell，在项目根目录运行：

```powershell
corepack pnpm install --frozen-lockfile
corepack pnpm exec wrangler d1 migrations apply CLOUD_DB --local
corepack pnpm build
corepack pnpm exec wrangler pages dev out --port 8791 --ip 127.0.0.1
```

另一个终端：

```powershell
node scripts/test-cloud-api.mjs
corepack pnpm test:run --maxWorkers=6
corepack pnpm exec tsc --noEmit
```

接口脚本创建 `cloud_test_` 前缀合成账号，验证账号隔离、会话撤销、来源检查、并发冲突、张数限制、分块读写和图片排除。仅允许本地和固定测试预览地址。脚本不读取真实玩家账号；合成账号须由维护者清理。生产静态构建仍沿用原有跳过 lint 的配置。
