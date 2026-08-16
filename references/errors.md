# 错误排查手册 / Troubleshooting Guide

按症状查找，每个场景给出"人话版"排查步骤。给用户解释时用这种粒度，不要只说"检查防火墙"。

Find by symptom. Give the user concrete click-by-click steps, not vague advice.

## 1. 连接失败 / Connection failed

### 症状：连接超时 / Timed out（卡住十几秒后失败）

最可能是**云服务商安全组没放行 22 端口**或 IP 填错。

排查步骤（腾讯云为例）：

1. 登录腾讯云控制台 → 云服务器 → 实例列表
2. 点你的实例 → 安全组 → 配置规则
3. 入站规则 → 添加规则：来源 `0.0.0.0/0`，端口 `22`，协议 TCP
4. 确认填的 IP 是**公网 IP**（不是内网 172.x/10.x）
5. 还不行：服务器是否关机了？（控制台看状态）

### 症状：连接被拒绝 / ECONNREFUSED

sshd 没在跑或 IP 错了。在服务器控制台的 VNC/网页终端里执行：

```bash
systemctl status sshd   # 或 ssh
systemctl start sshd
```

### 症状：认证失败 / All configured authentication methods failed

- 密码错：注意有些云服务商初始密码要先去控制台重置
- 密钥模式：公钥没上传成功。重跑 `node deploy.mjs setup-key`
- 密钥权限问题：服务器上 `chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys`

### 症状：host key 变化 / Host key verification changed

重装过系统、或换了服务器但 IP 相同。确认是自己的操作后，删除本地 `~/.ssh/known_hosts` 中对应 IP 的那一行，重试。

## 2. 环境安装失败 / Environment setup failed

### nvm 安装卡住或 git clone 失败（国内服务器）

GitHub 直连不稳定。改用 gitee 镜像：

```bash
git clone https://gitee.com/mirrors/nvm.git ~/.nvm
```

### npm install 极慢或卡住（国内服务器）

没换源。执行：

```bash
npm config set registry https://registry.npmmirror.com
```

### 命令找不到 nvm / nvm: command not found

nvm 写在 `~/.bashrc` 里，但非交互 shell 不加载。执行远程命令时加 `bash -c 'source ~/.bashrc && <命令>'`，或直接把 node 装成系统级：

```bash
# 兜底方案：nodesource（国内慢但能用）或直接下载二进制
```

## 3. 应用启动失败 / App won't start

### 症状：curl 127.0.0.1:端口 无响应

按顺序查：

```bash
# 1. 端口有没有在监听？
ss -tlnp | grep <端口>
# 2. 进程在不在？
pm2 list          # 或 ps aux | grep node
# 3. 看日志（最重要）：
pm2 logs <项目名> --lines 50
# 无 pm2 时：
tail -50 app.log
```

把日志里的报错读一遍再下结论。常见：端口被占用（改端口或 kill 旧进程）、`.env` 缺失（环境变量没配置）、依赖没装全（删 node_modules 重装）。

### 症状：端口被占用 / EADDRINUSE

```bash
# 找是谁占的
ss -tlnp | grep <端口>
# 杀掉（确认不是重要服务）
kill -9 <PID>
```

### 症状：启动成功但 curl 返回 502/504

Nginx 代理配置指向的端口错了，或应用没在跑。检查 `proxy_pass` 的端口和应用实际端口是否一致。

## 4. 网站打不开（服务器内能访问）/ Site unreachable from outside

**安全组没放行 80/443**（或应用端口）。这是最高频问题：

1. 腾讯云控制台 → 实例 → 安全组 → 入站规则
2. 添加：`80`（HTTP）、`443`（HTTPS）和你的应用端口
3. 等 30 秒再试

还不行再查：

```bash
ufw status          # 服务器自己的防火墙
systemctl status nginx
curl -I http://域名   # 从本机测试
```

## 5. HTTPS 证书失败 / Certificate failed

- `certbot` 报域名解析失败：先去 DNS 服务商把 A 记录指向服务器 IP，`dig 域名` 确认生效
- 证书申请频率限制：Let's Encrypt 每周限额，报 rate limit 就等一小时或换域名
- 续期：`certbot renew --dry-run` 测试，确认 `systemctl list-timers | grep certbot` 有定时任务

## 6. PM2 相关问题 / PM2 issues

### `pm2 startup` 后重启服务器应用没起来

`pm2 startup` 只是**打印**一条 sudo 命令，必须把输出的那条命令复制执行一遍才真正生效。执行后 `pm2 save` 再试。

### pm2 命令找不到

```bash
npm i -g pm2
# 或找到 nvm 里的路径加进 PATH
```

## 7. 更新部署后网站还是旧版本 / Old version after redeploy

- PM2 没重启：`pm2 restart <项目名>`
- 前端项目没重新 build：build 产物还是旧的
- 浏览器缓存：Ctrl+Shift+R 强刷，或 curl 看响应确认

## 排查心法 / Debugging mindset

1. **先看日志**——90% 的问题日志里写着答案
2. **分层排查**——网络层（安全组/防火墙）→ 服务层（sshd/nginx）→ 应用层（日志/端口）
3. **一次只改一个变量**——别同时改三个配置再测
4. **复制报错原文**给 Claude 看，比转述有效
