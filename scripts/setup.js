'use strict';

/**
 * auto-survey 一键环境准备（跨平台核心逻辑）。
 * 只使用 Node 内置模块，不依赖任何外部包，可在 npm ci 之前运行。
 *
 * 做的事：
 *   1. 检查 Node 版本（≥16），不满足给出明确提示（Windows 下由 setup.bat 负责自动安装）。
 *   2. 运行 npm ci（严格按 package-lock.json 安装，版本零漂移）。
 *   3. 探测系统浏览器（Edge / Chrome）；都没有时自动安装 playwright 的 chromium。
 *
 * 用法：
 *   node scripts/setup.js          # 完整执行
 *   node scripts/setup.js --check  # 只体检，不安装
 */

const { execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.resolve(__dirname, '..');
const checkOnly = process.argv.includes('--check');

function run(cmd, opts = {}) {
  console.log(`  $ ${cmd}`);
  return execSync(cmd, { stdio: opts.silent ? 'pipe' : 'inherit', cwd: root, ...opts });
}

function fileExists(p) {
  try { return fs.existsSync(p); } catch (e) { return false; }
}

// ---------- 1. Node 版本 ----------
function checkNode() {
  const v = process.versions.node.split('.').map(Number);
  const ok = v[0] >= 16;
  console.log(`[1/3] Node 版本: v${process.versions.node}  ${ok ? 'OK' : '过旧，需要 ≥ 16'}`);
  if (!ok && !checkOnly) {
    if (process.platform === 'win32') {
      console.log('  请先关闭本窗口，双击 scripts\\setup.bat 让它自动安装 Node LTS，或手动安装 https://nodejs.cn/');
    } else {
      console.log('  请手动安装 Node ≥ 16：https://nodejs.cn/');
    }
    process.exit(1);
  }
  return ok;
}

// ---------- 2. npm ci（按 lockfile 精确安装） ----------
function installDeps() {
  console.log('[2/3] 安装依赖（npm ci，版本与 package-lock.json 完全一致）...');
  const lock = path.join(root, 'package-lock.json');
  if (!fileExists(lock)) {
    console.log('  未找到 package-lock.json，改用 npm install ...');
    run('npm install');
  } else {
    run('npm ci');
  }
  console.log('  依赖安装完成。');
}

// ---------- 3. 浏览器探测 / 安装 ----------
function detectBrowser() {
  const found = [];
  if (process.platform === 'win32') {
    const pfx86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const candidates = {
      msedge: [
        path.join(pfx86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      ],
      chrome: [
        path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(pfx86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      ],
    };
    for (const [name, paths] of Object.entries(candidates)) {
      if (paths.some(fileExists)) found.push(name);
    }
  } else if (process.platform === 'darwin') {
    if (fileExists('/Applications/Microsoft Edge.app')) found.push('msedge');
    if (fileExists('/Applications/Google Chrome.app')) found.push('chrome');
  } else {
    for (const bin of ['msedge', 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
      try { run(`which ${bin}`, { silent: true }); found.push(bin); } catch (e) {}
    }
  }
  return found;
}

function ensureBrowser() {
  console.log('[3/3] 探测系统浏览器...');
  const found = detectBrowser();
  if (found.length) {
    console.log(`  已检测到: ${found.join(', ')} —— 程序会自动选用，无需额外安装。`);
    return;
  }
  console.log('  未检测到 Edge / Chrome，自动安装 playwright chromium ...');
  if (!checkOnly) {
    run('npx playwright install chromium');
    console.log('  chromium 安装完成。程序启动时若没有 Edge/Chrome 会自动使用它。');
  }
}

function main() {
  console.log('==> auto-survey 环境准备' + (checkOnly ? '（仅体检）' : ''));
  checkNode();
  if (checkOnly) {
    console.log('[2/3] 依赖: ' + (fileExists(path.join(root, 'node_modules', 'playwright')) ? '已安装' : '未安装（运行 node scripts/setup.js 安装）'));
    ensureBrowser();
    console.log('==> 体检完成。');
    return;
  }
  installDeps();
  ensureBrowser();
  console.log('==> 全部就绪。运行: npm start  或  node src/cli.js --url <问卷URL> --count 10');
}

main();
