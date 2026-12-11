'use strict';

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
process.chdir(root);

console.log('==> 安装构建依赖 pkg ...');
try { execSync('npm install --no-save pkg@^5.8.1', { stdio: 'inherit' }); } catch (e) {}

console.log('==> 打包 exe (node18-win-x64) ...');
execSync('npx pkg . --targets node18-win-x64 --output dist/auto-survey.exe', { stdio: 'inherit' });

console.log('\n==> 打包完成: dist/auto-survey.exe');
console.log('注意: Playwright 浏览器二进制不在 exe 内。首次在新机器运行时，');
console.log('      请先执行一次:  npx -y playwright install chromium');
console.log('      或在环境变量设置 PLAYWRIGHT_BROWSERS_PATH 指向已有浏览器缓存。');