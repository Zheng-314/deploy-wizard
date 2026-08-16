# 配置与命令模板 / Templates

## Nginx 反代模板 / Reverse proxy template

### HTTP（无 HTTPS 需求）

```nginx
server {
    listen 80;
    server_name example.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # 前端静态资源直接由 Nginx 托管（前后端分离项目）
    # location / {
    #     root /root/myapp/dist;
    #     try_files $uri $uri/ /index.html;
    # }
    # location /api {
    #     proxy_pass http://127.0.0.1:3000;
    # }
}
```

### WebSocket 支持（聊天、实时应用需要）

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
}
```

### 上传文件大小限制（默认 1MB，图片上传必调）

```nginx
client_max_body_size 50m;
```

## 环境安装命令 / Environment setup

### Node.js 22 LTS — 国内服务器（gitee nvm 镜像）

```bash
git clone https://gitee.com/mirrors/nvm.git ~/.nvm && cd ~/.nvm && git checkout v0.39.7
echo 'export NVM_DIR="$HOME/.nvm"' >> ~/.bashrc
echo '[ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh"' >> ~/.bashrc
bash -c 'source ~/.bashrc && nvm install 22 && nvm alias default 22 && node -v'
```

### Node.js 22 LTS — 国外服务器（官方 nvm）

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
bash -c 'source ~/.bashrc && nvm install 22 && nvm alias default 22 && node -v'
```

### npm 国内源

```bash
npm config set registry https://registry.npmmirror.com
```

### PM2

```bash
npm i -g pm2
pm2 start npm --name myapp -- start        # npm start 的 PM2 写法
pm2 start app.js --name myapp              # 直接跑入口文件
pm2 save
pm2 startup                                 # 注意：要执行它输出的 sudo 命令
```

## 服务器一键命令（通过 exec 执行）/ One-shot commands

### 打包上传后解压

```bash
cd /root/myapp && tar -xzf deploy.tar.gz && rm deploy.tar.gz
```

### 验证应用（返回 200 即成功）

```bash
curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000
```

### HTTPS（Let's Encrypt）

```bash
apt install -y certbot python3-certbot-nginx
certbot --nginx -d example.com --non-interactive --agree-tos -m your@email.com
# 测试自动续期
certbot renew --dry-run
```

## 静态站部署 / Static site

不需要 Node 运行时，直接 Nginx 托管：

```bash
apt install -y nginx
# 上传 dist 内容后：
cat > /etc/nginx/sites-available/static <<'EOF'
server {
    listen 80;
    server_name example.com;
    root /root/site;
    index index.html;
    location / {
        try_files $uri $uri/ /index.html;
    }
}
EOF
ln -sf /etc/nginx/sites-available/static /etc/nginx/sites-enabled/ && nginx -t && systemctl reload nginx
```

## 其他语言项目 / Other stacks

- **Python**：`apt install python3 python3-pip`，`pip install -r requirements.txt`，用 `nohup` 或 `systemd` 或 PM2（`pm2 start app.py --interpreter python3`）
- **Go**：本地交叉编译 `GOOS=linux go build` 后只上传二进制文件
- **Java**：服务器装 JDK（`apt install default-jdk`），上传 jar，`java -jar app.jar`
- **数据库**：`apt install mysql-server redis-server` 即可起步，记得 `systemctl enable --now mysql`
