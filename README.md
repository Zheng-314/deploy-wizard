# deploy-wizard / 部署向导

> 部署自己的项目，有人带着。/ Deploy your project with someone guiding you.

一个 Claude Code skill：你说一句"部署"，它带着你一步步把项目上线到自己的 Linux 服务器（腾讯云、阿里云、VPS 都行）。不需要懂服务器，不需要记命令。

A Claude Code skill that walks you through deploying your project to your own Linux server (Tencent Cloud, Aliyun, any VPS). No server knowledge required — just follow along.

## 它帮你做什么 / What it does

- 🗝️ **SSH 免密配置**：第一次输一次密码，配好密钥，以后全自动
- 📦 **代码上传**：自动打包上传（或 git pull），排除 node_modules/.git/.env
- ⚙️ **环境安装**：Node.js 22 LTS（国内服务器自动走 gitee/npmmirror 镜像）、PM2 守护
- 🚀 **构建启动**：npm install → build → 启动 → 自动验证（curl 检查）
- 🌐 **域名 + HTTPS**：Nginx 反代 + Let's Encrypt 免费证书
- 🔄 **一键更新**：改完代码喊"部署"，30 秒上线新版本
- 🩺 **人话版报错**：安全组没开？端口被占？每一步失败都告诉你点哪里、怎么修

## 快速开始 / Quick start

### 1. 安装 / Install

```bash
npx skills add <owner>/deploy-wizard
```

### 2. 进入你的项目，说"部署"

```
帮我部署到服务器
```

向导会问你：服务器 IP、账号密码、部署目录（回答就行，都是选择题/复制粘贴）。

### 3. 坐等上线

向导会解释每一步在做什么，完成后给你访问地址。以后更新就是：改代码 → 说"部署" → 完事。

## 支持什么 / Supported

| 项目类型 / Project | 说明 / Notes |
|---|---|
| Node.js 后端 | Express/Koa/NestJS…，PM2 守护 |
| 前端 SPA | React/Vue，自动 build，Nginx 托管 |
| 前后端分离 | 前端静态托管 + 后端反代 |
| 纯静态站 | Nginx 直接托管 |
| Python / Go / Java | 走通用流程（详见 references/templates.md） |

服务器：任何 Linux（Ubuntu/Debian/CentOS），国内国外都行。
本地环境：Windows / macOS / Linux（唯一要求：有 Node 18+，装 Claude Code 就有）。

## 安全 / Security

- 服务器密码/密钥只存在项目本地的 `.deploy.json`，自动加入 `.gitignore`，**永不提交到 GitHub**
- 推荐 SSH 密钥认证：配好密钥后密码立即从配置中删除
- 上传打包时自动排除 `node_modules`、`.git`、`.env`、`.deploy.json`

## 常见问题 / FAQ

**Q: 部署到一半失败了怎么办？**
向导会按错误场景给你排查步骤（比如"去腾讯云控制台 → 安全组 → 放行 80 端口"）。绝大多数失败是安全组没放行端口。

**Q: 我的代码一定要在 GitHub 上吗？**
不用。默认走打包上传，不依赖 GitHub。

**Q: 需要服务器上有 Node 吗？**
不用，向导会检测并帮你装好（国内服务器自动用镜像源，不卡）。

**Q: 支持 Docker 部署吗？**
当前版本是裸机 + PM2 方案（个人项目最轻量可靠）。Docker 支持在路线图上。

## 项目结构 / Structure

```
deploy-wizard/
├── SKILL.md              # 向导主流程（中英双语）
├── scripts/
│   └── deploy.mjs        # SSH 执行器（ssh2，零系统依赖）
└── references/
    ├── errors.md         # 错误排查手册
    └── templates.md      # Nginx/环境安装模板
```

## License

MIT
