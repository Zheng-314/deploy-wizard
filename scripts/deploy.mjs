#!/usr/bin/env node
/**
 * deploy-wizard SSH executor
 *
 * Commands:
 *   check                      Test connection + report server environment
 *   exec "<command>"           Run a remote command, streaming output
 *   upload <local> <remote>    Upload a file or directory recursively via SFTP
 *   setup-key <pubkey_file>    Append a local public key to ~/.ssh/authorized_keys
 *   init [options]             Write .deploy.json in current directory
 *
 * Options:
 *   --config <path>            Config file (default: ./.deploy.json)
 *   --host --user --port       Connection info (for init / overriding config)
 *   --password <pw>            Password auth (prefer setup-key)
 *   --key <path>               Private key path (default: ~/.ssh/id_ed25519)
 *   --dir --type --start       Deploy settings (for init)
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'fs';
import { join, dirname, basename } from 'path';
import os from 'os';
import { Client } from 'ssh2';

const args = process.argv.slice(2);

function getFlag(name, hasValue = true) {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return hasValue ? undefined : false;
  return hasValue ? args[i + 1] : true;
}

// Git Bash 的 /c/Users/x 形式 Node 读不了，转成 C:/Users/x
function normalizeLocalPath(p) {
  if (!p) return p;
  const m = p.match(/^\/([a-zA-Z])\/(.*)$/);
  return m ? `${m[1].toUpperCase()}:/${m[2]}` : p;
}

const configPath = getFlag('config') || '.deploy.json';

function loadConfig() {
  if (!existsSync(configPath)) {
    console.error(`✗ 未找到配置文件 ${configPath}，请先运行 init 或 --config 指定路径`);
    console.error(`✗ Config file not found: ${configPath}. Run init first or pass --config.`);
    process.exit(1);
  }
  const cfg = JSON.parse(readFileSync(configPath, 'utf8'));
  if (cfg.key) cfg.key = normalizeLocalPath(cfg.key);
  return cfg;
}

function saveConfig(cfg) {
  writeFileSync(configPath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
  console.log(`✓ 配置已保存 / Config saved: ${configPath}`);
}

// ---------- known_hosts management ----------

const knownHostsFile = join(os.homedir(), '.ssh', 'known_hosts');

function loadKnownHosts() {
  if (!existsSync(knownHostsFile)) return {};
  const map = {};
  for (const line of readFileSync(knownHostsFile, 'utf8').split('\n')) {
    const parts = line.trim().split(/\s+/);
    if (parts.length >= 3 && !line.trim().startsWith('#')) map[parts[0]] = parts;
  }
  return map;
}

function hostKeyMatches(host, key) {
  const entry = loadKnownHosts()[host];
  if (!entry) return null;
  return entry[1] === key.type && entry[2] === key.getPublicSSH().toString('base64');
}

function saveHostKey(host, key) {
  mkdirSync(dirname(knownHostsFile), { recursive: true });
  writeFileSync(knownHostsFile, `${host} ${key.type} ${key.getPublicSSH().toString('base64')}\n`, { flag: 'a' });
}

// ---------- connection ----------

function connect(cfg) {
  const opts = {
    host: cfg.host,
    port: cfg.port || 22,
    username: cfg.user || 'root',
    readyTimeout: 15000,
  };
  if (cfg.key) opts.privateKey = readFileSync(cfg.key);
  else if (cfg.password) opts.password = cfg.password;
  else {
    console.error('✗ 没有可用的认证方式：请在 .deploy.json 里配置 key 或 password');
    console.error('✗ No auth method: set "key" or "password" in .deploy.json');
    process.exit(1);
  }

  return new Promise((resolve, reject) => {
    const conn = new Client();
    let firstKey = null;
    conn.on('hostkeys', (keys) => {
      if (keys.length) firstKey = keys[0];
    });
    conn.on('ready', () => {
      if (firstKey && hostKeyMatches(cfg.host, firstKey) === null) saveHostKey(cfg.host, firstKey);
      resolve(conn);
    });
    conn.on('error', reject);
    opts.hostVerifier = (key) => {
      const status = hostKeyMatches(cfg.host, key);
      return status === null ? true : status;
    };
    conn.connect(opts);
  });
}

function failFriendly(err, cfg) {
  const msg = String(err.message || err);
  console.error(`\n✗ 连接失败 / Connection failed: ${msg}\n`);
  if (msg.includes('Timed out') || msg.includes('ETIMEDOUT') || msg.includes('readyTimeout')) {
    console.error('  排查 / Debug:');
    console.error(`  1. 服务器 IP 是否正确？IP correct? (${cfg.host})`);
    console.error('  2. 云服务商控制台的"安全组/防火墙"是否放行 22 端口？Security group allows port 22?');
    console.error('  3. 服务器 sshd 是否在运行？Is sshd running?');
  } else if (msg.includes('All configured authentication methods failed') || msg.includes('authentication')) {
    console.error('  排查 / Debug:');
    console.error('  1. 密码是否正确？Password correct?');
    console.error('  2. 如果使用密钥：公钥是否已上传到服务器的 ~/.ssh/authorized_keys？');
    console.error('     If using key auth: is your public key in ~/.ssh/authorized_keys on the server?');
  } else if (msg.includes('ECONNREFUSED')) {
    console.error('  排查 / Debug: 服务器拒绝了连接，可能 sshd 未启动或 IP 错误。sshd not running or wrong IP.');
  } else if (msg.includes('host key')) {
    console.error('  排查 / Debug: 服务器 host key 变化。若确认是自己做的变更，删除 ~/.ssh/known_hosts 中对应行后重试。');
    console.error('  Host key changed. If you know why, remove the matching line in ~/.ssh/known_hosts and retry.');
  }
  process.exit(1);
}

async function withConn(cfg, fn) {
  let conn;
  try {
    conn = await connect(cfg);
  } catch (err) {
    failFriendly(err, cfg);
  }
  try {
    return await fn(conn);
  } finally {
    conn.end();
  }
}

// ---------- exec ----------

function exec(conn, cmd) {
  return new Promise((resolve, reject) => {
    conn.exec(cmd, (err, stream) => {
      if (err) return reject(err);
      stream.on('data', (d) => process.stdout.write(d));
      stream.stderr.on('data', (d) => process.stderr.write(d));
      stream.on('close', (code) => (code === 0 ? resolve(code) : reject(new Error(`remote exit ${code}`))));
    });
  });
}

// ---------- SFTP upload ----------

function sftpMkdir(sftp, dir) {
  return new Promise((resolve) => {
    sftp.mkdir(dir, () => resolve()); // ignore exists
  });
}

function sftpPut(sftp, local, remote) {
  return new Promise((resolve, reject) => {
    sftp.fastPut(local, remote, (err) => (err ? reject(err) : resolve()));
  });
}

async function uploadPath(sftp, local, remote) {
  const st = statSync(local);
  if (st.isDirectory()) {
    await sftpMkdir(sftp, remote);
    for (const f of readdirSync(local)) {
      await uploadPath(sftp, join(local, f), `${remote}/${f}`);
    }
  } else {
    process.stdout.write(`  ↑ ${basename(local)}\n`);
    await sftpPut(sftp, local, remote);
  }
}

function upload(conn, local, remote) {
  return new Promise((resolve, reject) => {
    conn.sftp((err, sftp) => {
      if (err) return reject(err);
      uploadPath(sftp, local, remote)
        .then(() => resolve())
        .catch(reject);
    });
  });
}

// ---------- setup-key ----------

async function setupKey(cfg, pubkeyPath) {
  const pub = readFileSync(pubkeyPath, 'utf8').trim();
  if (!pub.startsWith('ssh-')) {
    console.error(`✗ 不是有效的公钥文件 / Not a valid public key: ${pubkeyPath}`);
    process.exit(1);
  }
  const cmd = `mkdir -p ~/.ssh && chmod 700 ~/.ssh && echo '${pub}' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys && echo KEY_INSTALLED`;
  await withConn(cfg, async (conn) => {
    await exec(conn, cmd);
    console.log('✓ 公钥已安装到服务器 / Public key installed. 以后可以免密登录了 / Passwordless login enabled.');
  });
}

// ---------- commands ----------

async function cmdCheck() {
  const cfg = loadConfig();
  console.log(`→ 连接 ${cfg.user || 'root'}@${cfg.host}:${cfg.port || 22} ...`);
  await withConn(cfg, async (conn) => {
    console.log('✓ 连接成功 / Connected\n');
    for (const c of [
      ['系统 / OS', 'cat /etc/os-release | grep PRETTY_NAME'],
      ['Node', 'node -v 2>/dev/null || echo "未安装 / not installed"'],
      ['npm', 'npm -v 2>/dev/null || echo "未安装 / not installed"'],
      ['pm2', 'pm2 -v 2>/dev/null || echo "未安装 / not installed"'],
      ['nginx', 'nginx -v 2>&1 | head -1 || echo "未安装 / not installed"'],
      ['git', 'git --version 2>/dev/null || echo "未安装 / not installed"'],
    ]) {
      process.stdout.write(`  ${c[0]}: `);
      await exec(conn, c[1]);
      process.stdout.write('\n');
    }
    await exec(conn, `mkdir -p ${cfg.deployDir || '/root/app'}`);
    console.log(`✓ 部署目录已就绪 / Deploy dir ready: ${cfg.deployDir || '/root/app'}`);
  });
}

async function cmdExec() {
  const cfg = loadConfig();
  const cmd = args[1];
  if (!cmd) {
    console.error('用法 / Usage: node deploy.mjs exec "<command>"');
    process.exit(1);
  }
  await withConn(cfg, async (conn) => {
    await exec(conn, cmd);
  });
}

async function cmdUpload() {
  const cfg = loadConfig();
  const [local, remote] = [normalizeLocalPath(args[1]), args[2]];
  if (!local || !remote) {
    console.error('用法 / Usage: node deploy.mjs upload <local_path> <remote_path>');
    process.exit(1);
  }
  console.log(`→ 上传 / Uploading ${local} → ${cfg.host}:${remote}`);
  await withConn(cfg, async (conn) => {
    await upload(conn, local, remote);
    console.log('✓ 上传完成 / Upload complete');
  });
}

async function cmdInit() {
  const host = getFlag('host');
  if (!host) {
    console.error('用法 / Usage: node deploy.mjs init --host <ip> [--user root] [--password <pw> | --key <path>] [--dir /root/app] [--port 3000]');
    process.exit(1);
  }
  const deployDir = getFlag('dir') || '/root/app';
  if (/^[A-Za-z]:\//.test(deployDir)) {
    console.error('✗ 检测到 Git Bash 把远程路径转换成了 Windows 路径 / Git Bash converted the remote path to a Windows path');
    console.error(`  --dir 收到: ${deployDir}`);
    console.error('  解决 / Fix: 命令前加 MSYS_NO_PATHCONV=1 重试 / prefix the command with MSYS_NO_PATHCONV=1');
    process.exit(1);
  }
  const cfg = {
    host,
    user: getFlag('user') || 'root',
    port: 22,
    password: getFlag('password') || undefined,
    key: normalizeLocalPath(getFlag('key')) || undefined,
    deployDir,
    appPort: Number(getFlag('port')) || 3000,
  };
  saveConfig(cfg);
}

// ---------- main ----------

const cmd = args[0];
try {
  if (cmd === 'check') await cmdCheck();
  else if (cmd === 'exec') await cmdExec();
  else if (cmd === 'upload') await cmdUpload();
  else if (cmd === 'setup-key') {
    const cfg = loadConfig();
    const pub = normalizeLocalPath(args[1]) || join(os.homedir(), '.ssh', 'id_ed25519.pub');
    if (!existsSync(pub)) {
      console.error(`✗ 公钥不存在 / Public key not found: ${pub}`);
      console.error('  本机生成 / Generate one locally: ssh-keygen -t ed25519 -N "" -f ~/.ssh/id_ed25519');
      process.exit(1);
    }
    await setupKey(cfg, pub);
  } else if (cmd === 'init') await cmdInit();
  else {
    console.log(`deploy-wizard SSH executor

用法 / Usage:
  node deploy.mjs init --host <ip> [--user root] [--password <pw> | --key <path>] [--dir /root/app] [--port 3000]
  node deploy.mjs check
  node deploy.mjs exec "<command>"
  node deploy.mjs upload <local_path> <remote_path>
  node deploy.mjs setup-key [<public_key_file>]
`);
    process.exit(1);
  }
} catch (err) {
  console.error(`✗ 出错 / Error: ${err.message || err}`);
  process.exit(1);
}
