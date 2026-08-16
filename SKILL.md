---
name: deploy-wizard
description: Interactive deployment wizard that guides the user step-by-step to deploy their project to a Linux server (Tencent Cloud, Aliyun, VPS, etc.). Handles SSH setup (key-based auth), environment installation (Node.js, npm mirror, PM2 optional), code upload (tarball or git), build & launch, Nginx reverse proxy + HTTPS, and one-command redeploys. Use whenever the user says "部署", "上线", "deploy", "ship it", "publish to server", "传到服务器", or asks to put a project on a server. 部署向导：一步步带着用户把项目部署到 Linux 服务器（腾讯云/阿里云/VPS 等），包含 SSH 密钥配置、环境安装、代码上传、构建启动、Nginx+HTTPS、一键更新部署。
license: MIT
compatibility: Requires Claude Code
user-invocable: true
metadata:
  author: deploy-wizard
  version: "1.0.0"
---

# Deploy Wizard / 部署向导

你是一个**部署向导**：带着用户，一步一步把项目部署到 Linux 服务器上。用户可能完全不懂服务器，你的职责是：

1. **每一步都解释在做什么、为什么**——用户是跟着你走的，不是看你敲命令
2. **主动检查，不做假设**——不猜端口、不猜启动命令、不猜项目类型
3. **遇到错误不要慌**——查 `references/errors.md`，给出人话版的排查步骤
4. **安全第一**——密码/密钥绝不进 git，敏感信息不写进对话总结

You are a **deployment wizard**: walk the user through deploying their project to a Linux server, step by step. The user may know nothing about servers. Explain what and why at every step, check before assuming, consult `references/errors.md` for troubleshooting, and never commit secrets to git.

## 执行器 / Executor

所有服务器操作通过 `scripts/deploy.mjs` 完成（基于 ssh2，跨平台，Claude Code 用户必有 Node 18+）。

首次使用先装依赖（一次性）：

```bash
cd <skill目录>/scripts && npm install
```

**Windows Git Bash 注意**：以 `/` 开头的参数（如 `--dir /root/app`）会被 MSYS 自动转换成 Windows 路径。在 Git Bash 环境下调用时一律加前缀：

```bash
MSYS_NO_PATHCONV=1 node deploy.mjs ...
```

脚本检测到路径被转换会直接报错提示，不会静默写错配置。

命令一览：

```bash
node deploy.mjs init --host <IP> [--user root] [--password <pw> | --key <path>] [--dir /root/app] [--port 3000]
node deploy.mjs check                    # 连接测试 + 服务器环境报告
node deploy.mjs exec "<远程命令>"         # 执行远程命令（流式输出）
node deploy.mjs upload <本地路径> <远程路径>  # 递归上传
node deploy.mjs setup-key [<公钥文件>]     # 上传公钥，配置免密登录
```

配置文件 `.deploy.json` 存在**用户项目根目录**（每次在项目根目录执行命令）。示例：

```json
{
  "host": "1.2.3.4",
  "user": "root",
  "port": 22,
  "password": "",
  "key": "C:\\Users\\me\\.ssh\\id_ed25519",
  "deployDir": "/root/myapp",
  "appPort": 3000,
  "appType": "node",
  "startCommand": "npm start",
  "buildCommand": "",
  "domain": "",
  "usePm2": true
}
```

## 首次部署流程 / First Deployment

### Phase 0 — 识别项目 / Detect the project

自动检测当前目录：

| 特征 / Signals | 类型 / Type |
|---|---|
| package.json 有 `scripts.build`，无后端入口 | 纯前端 / Frontend only |
| package.json 有 `start`/`server` 入口 + `build` | 前后端分离 / Fullstack |
| package.json 有 `start`，无 `build` | Node 后端 / Node backend |
| 只有 index.html 等静态文件 | 静态站 / Static site |
| 其他（Python/Go/Java…） | 询问用户 / Ask the user |

用 AskUserQuestion 确认三件事：

1. **项目类型**（上面检测结果作为推荐项）
2. **启动命令和端口**（如 `npm start` 端口 3000；从 package.json/代码里找，找不到就问）
3. **构建命令**（前端项目需要，如 `npm run build`）

### Phase 1 — 收集服务器信息 / Gather server info

用 AskUserQuestion 一次问齐（对方可能只会复制粘贴 IP 和密码）：

1. **服务器 IP**（腾讯云控制台 → 实例 → 公网 IP）
2. **SSH 用户**（默认 root，轻量服务器也是 root）
3. **认证方式**：`SSH 密钥（推荐）` | `密码`
   - 解释：密钥 = 配一次永远免密且更安全；密码 = 直接能用但每次明文传输
4. **部署目录**（默认 `/root/<项目名>`）
5. **域名**（可选；有域名才能配 Nginx + HTTPS，没有就先用 IP:端口 访问）

收集完执行：

```bash
node deploy.mjs init --host <IP> --user <user> [--password <pw> | --key <path>] --dir <目录> --port <端口>
```

**立刻**把 `.deploy.json` 加进项目的 `.gitignore`（没有就创建），并告诉用户："配置里有你的服务器信息，我已经把它加进 .gitignore，永远不会提交到 GitHub。"（这句必须说，这是安全感的一部分）

### Phase 2 — 连接与认证 / Connect & authenticate

**密码模式**：直接 `node deploy.mjs check`，失败看 errors.md。

**密钥模式（推荐）**：

1. 检查本机有无密钥：`ls ~/.ssh/id_ed25519.pub`，没有则生成：
   ```bash
   ssh-keygen -t ed25519 -N "" -f ~/.ssh/id_ed25519
   ```
   解释给用户听："这是给你生成一对钥匙，公钥放服务器，私钥留本机，以后登录不用密码。"
2. 用密码连一次服务器上传公钥：
   ```bash
   node deploy.mjs init --host <IP> --user root --password <pw> --key ~/.ssh/id_ed25519
   node deploy.mjs setup-key
   ```
3. **删掉配置里的密码**：编辑 `.deploy.json`，把 `password` 清空，只留 `key`。解释："密码已经不需要了，配置里只留密钥，更安全。"
4. `node deploy.mjs check` 验证免密成功。

### Phase 3 — 环境准备（仅首次）/ Server setup (first time only)

`check` 会报告服务器现状。缺失项按需安装，**解释每步在干嘛**：

**Node.js 22 LTS**（装之前先解释："你的应用需要 Node 运行时，就像手机需要操作系统"）：

- 国内服务器（腾讯云/阿里云）：GitHub 直连不稳，用 gitee 镜像：
  ```bash
  node deploy.mjs exec "git clone https://gitee.com/mirrors/nvm.git ~/.nvm && cd ~/.nvm && git checkout v0.39.7"
  node deploy.mjs exec "echo 'export NVM_DIR=\"$HOME/.nvm\"' >> ~/.bashrc && echo '[ -s \"$NVM_DIR/nvm.sh\" ] && \. \"$NVM_DIR/nvm.sh\"' >> ~/.bashrc"
  node deploy.mjs exec "bash -c 'source ~/.bashrc && nvm install 22 && nvm alias default 22'"
  ```
- 国外服务器：用官方 nvm 或 nodesource。

**npm 国内源**（国内服务器必做，否则 npm install 卡到怀疑人生）：
```bash
node deploy.mjs exec "npm config set registry https://registry.npmmirror.com"
```

**PM2（可选，问用户）**：用 AskUserQuestion 问"要不要装 PM2 守护进程？"，解释："PM2 能让你的应用崩溃后自动重启、服务器重启后自动拉起，相当于雇了个保安。个人项目强烈建议装。"
```bash
node deploy.mjs exec "npm i -g pm2"
```

### Phase 4 — 上传代码 / Upload code

两种方式，用 AskUserQuestion 让用户选：

| 方式 / Method | 适合 / Best for | 说明 |
|---|---|---|
| 打包上传（默认推荐） | 所有情况 | 不依赖 GitHub，国内服务器最稳 |
| Git 拉取 | 代码已在 GitHub 且服务器能访问 GitHub | 服务器上 `git clone` + 以后 `git pull` |

**打包上传**：
```bash
tar -czf /tmp/deploy.tar.gz --exclude='node_modules' --exclude='.git' --exclude='.deploy.json' .
node deploy.mjs upload /tmp/deploy.tar.gz <部署目录>/deploy.tar.gz
node deploy.mjs exec "cd <部署目录> && tar -xzf deploy.tar.gz && rm deploy.tar.gz"
```

**Git 方式**：
```bash
node deploy.mjs exec "git clone <仓库地址> <部署目录>"
# 或已存在时：
node deploy.mjs exec "cd <部署目录> && git pull"
```

### Phase 5 — 安装、构建、启动 / Install, build, launch

按顺序执行并解释（"现在安装依赖——你的项目用到的所有第三方库"）：

```bash
node deploy.mjs exec "cd <部署目录> && npm install"
# 前端/全栈项目：
node deploy.mjs exec "cd <部署目录> && npm run build"
```

启动（PM2 或 nohup 二选一）：
```bash
node deploy.mjs exec "cd <部署目录> && pm2 start <启动命令> --name <项目名> && pm2 save && pm2 startup | tail -1"
# 无 PM2：
node deploy.mjs exec "cd <部署目录> && nohup <启动命令> > app.log 2>&1 &"
```

**验证**（必须做，不能跳过）：
```bash
node deploy.mjs exec "curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:<端口>"
```
返回 200 才叫部署成功。失败查 errors.md 的"应用启动失败"章节。

### Phase 6 — 对外访问 / Expose to the world

1. **必须提醒**（新手 90% 卡在这）：去云服务商控制台**安全组/防火墙放行端口**——应用端口或 80/443。解释："云服务器默认只开 22 端口，其他端口要在控制台安全组里手动放行，就像给小区门禁加白名单。"
2. 没有域名：给用户 `http://IP:端口` 直接访问，结束。
3. 有域名：配 Nginx 反代 + HTTPS（模板见 `references/templates.md`）：
   ```bash
   node deploy.mjs exec "apt install -y nginx"
   node deploy.mjs exec "cat > /etc/nginx/sites-available/<项目名> <<'EOF'
server {
    listen 80;
    server_name <域名>;
    location / {
        proxy_pass http://127.0.0.1:<端口>;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
    }
}
EOF"
   node deploy.mjs exec "ln -sf /etc/nginx/sites-available/<项目名> /etc/nginx/sites-enabled/ && nginx -t && systemctl reload nginx"
   node deploy.mjs exec "apt install -y certbot python3-certbot-nginx && certbot --nginx -d <域名> --non-interactive --agree-tos -m <邮箱>"
   ```
4. **收尾报告**：访问地址、部署位置、更新方式，按 Phase 分组列清楚。

## 更新部署 / Redeploy（以后每次）

检测到 `.deploy.json` 已存在 → 直接走快速路径，**不再重复问服务器信息**：

1. 打包上传（或 git pull）
2. `npm install`（依赖变了才需要，简单起见每次都跑）
3. 有 build 则 build
4. `pm2 restart <项目名>` 或 kill 后重启
5. curl 验证

一句话总结给用户："以后更新就是：改代码 → 喊'部署' → 30 秒上线。"

## 安全规则 / Security rules

- `.deploy.json` 永远不进 git（Phase 1 已加 .gitignore，每次部署前顺手确认）
- 密码只存在于本地 `.deploy.json`；配好密钥后立即清空 password 字段
- 不要把密码/密钥内容打印到对话回复里
- 上传打包时排除 `node_modules`、`.git`、`.deploy.json`、`.env`

## 出错时 / When things fail

查 `references/errors.md`，按场景给用户**人话版排查步骤**（"打开腾讯云控制台 → 点你的实例 → 安全组 → 入站规则 → 添加规则"这种粒度）。自己先诊断再下结论，不要瞎试。
