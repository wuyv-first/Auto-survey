#!/usr/bin/env node
'use strict';

const path = require('path');
const { loadConfig } = require('./config');
const { listPlatforms } = require('./adapters/registry');
const { runSurvey } = require('./runner');

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) { args[key] = next; i++; }
      else { args[key] = true; }
    } else {
      args._.push(a);
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args.h) {
    console.log(`通用问卷自动填写工具

用法:
  auto-survey --config <配置文件.json>
  auto-survey --url <问卷URL> --count <份数> [选项]

选项:
  --config <path>       JSON 配置文件（包含 url/dist/multi/count 等）
  --url <url>           问卷地址
  --count <n>           提交份数 (默认 1)
  --mode <random|quota> 答案生成模式 (默认 random)
  --dist-file <path>    权重分布 JSON（random 模式）
  --multi "12,14"       多选题题号，逗号分隔
  --adapter <name>      平台适配器：${listPlatforms().join(' / ')} / auto (默认 auto)
  --submit / --no-submit  是否真实提交 (默认不提交/演练，需 --submit 才真实提交)
  --headless            无头模式（不显示浏览器窗口）
  --channel <name>      使用系统浏览器：msedge / chrome
  --cdp <url>           连接已打开的浏览器（用于已登录场景），如 http://localhost:9222
  --attach-edge         自动连接已开启远程调试的系统 Edge
  --list-platforms      列出支持的平台
  -h, --help            显示帮助

支持平台: ${listPlatforms().join(', ')}
`);
    process.exit(0);
  }
  if (args['list-platforms']) {
    console.log(listPlatforms().join('\n'));
    process.exit(0);
  }

  let cfg;
  if (args.config) {
    cfg = loadConfig(args.config);
  } else {
    cfg = {
      url: args.url,
      count: Number(args.count) || 1,
      mode: args.mode || 'random',
      multi: args.multi ? args.multi.split(',').map(Number) : [],
      adapter: args.adapter || 'auto',
      submit: !!args.submit,
    };
    if (args['dist-file']) cfg.dist = loadConfig(args['dist-file']).dist || JSON.parse(require('fs').readFileSync(args['dist-file'], 'utf8'));
  }

  if (args.url) cfg.url = args.url;
  if (args.count) cfg.count = Number(args.count);
  if (args.mode) cfg.mode = args.mode;
  if (args.multi) cfg.multi = args.multi.split(',').map(Number);
  if (args.adapter) cfg.adapter = args.adapter;
  if (args['no-submit']) cfg.submit = false;
  if (args.submit === true) cfg.submit = true;

  if (!cfg.url) { console.error('错误：需要 --url 或配置文件中的 url'); process.exit(1); }

  const keepBrowser = !!(args['attach-edge'] || args.cdp);
  const { result } = await runSurvey(cfg, {
    headless: !!args.headless,
    channel: args.channel,
    cdp: args.cdp,
    attachEdge: !!args['attach-edge'],
    keepBrowser,
    log: (m) => console.log(m),
  });

  console.log('\n===== 完成 =====');
  console.log(`成功: ${result.done} / 失败: ${result.failed} / 总计: ${result.total}`);
  console.log('本批分布统计:');
  for (const s of Object.keys(result.counts).sort((a, b) => a - b)) {
    const parts = Object.entries(result.counts[s]).map(([o, n]) => `${o}=${n}`);
    console.log(`  题${s}: ${parts.join(', ')}`);
  }

  if (keepBrowser) {
    console.log('（已连接到外部浏览器，保持其打开；按 Ctrl+C 退出）');
    await new Promise(() => {});
  }
}

main().catch((e) => {
  console.error('运行出错:', e);
  process.exit(1);
});