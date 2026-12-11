'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadConfig } = require('./config');
const { listPlatforms } = require('./adapters/registry');
const { runSurvey } = require('./runner');

const PORT = Number(process.env.PORT) || 7788;
let clients = [];
let running = false;

function send(data) {
  const msg = `data: ${JSON.stringify(data)}\n\n`;
  clients = clients.filter((c) => {
    try { c.res.write(msg); return true; } catch (e) { return false; }
  });
}
const log = (m) => send({ type: 'log', msg: String(m) });

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

async function runTask(cfg, opts) {
  running = true;
  try {
    const keepBrowser = !!opts.attachEdge;
    const { result } = await runSurvey(cfg, {
      headless: !!opts.headless,
      channel: opts.channel,
      cdp: opts.cdp,
      attachEdge: !!opts.attachEdge,
      keepBrowser,
      log,
    });
    log(`\n===== 完成 =====`);
    log(`成功 ${result.done} / 失败 ${result.failed} / 总计 ${result.total}`);
    for (const s of Object.keys(result.counts).sort((a, b) => a - b)) {
      const parts = Object.entries(result.counts[s]).map(([o, n]) => `${o}=${n}`);
      log(`  题${s}: ${parts.join(', ')}`);
    }
    send({ type: 'done', result });
  } catch (e) {
    log(`出错: ${(e && e.message) || e}`);
    send({ type: 'error', msg: (e && e.message) || String(e) });
  } finally {
    running = false;
  }
}

const server = http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];

  if (url === '/' || url === '/index.html') {
    const html = fs.readFileSync(path.join(__dirname, 'gui', 'public', 'index.html'), 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(html);
  }

  if (url === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(': connected\n\n');
    const client = { res };
    clients.push(client);
    req.on('close', () => { clients = clients.filter((c) => c !== client); });
    return;
  }

  if (url === '/platforms') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify(['auto', ...listPlatforms()]));
  }

  if (url === '/run' && req.method === 'POST') {
    if (running) {
      res.writeHead(409, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: '已有任务在运行' }));
    }
    const body = await readBody(req);
    let payload;
    try { payload = JSON.parse(body); } catch (e) {
      res.writeHead(400); return res.end(JSON.stringify({ error: 'JSON 解析失败' }));
    }
    const cfg = loadConfig(payload.cfg || payload);
    const opts = payload.opts || {};
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    runTask(cfg, opts);
    return;
  }

  res.writeHead(404);
  res.end('Not Found');
});

server.listen(PORT, () => {
  const url = `http://localhost:${PORT}`;
  console.log(`auto-survey GUI 已启动: ${url}`);
  console.log('按 Ctrl+C 退出');
  try {
    const { exec } = require('child_process');
    const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
    exec(cmd);
  } catch (e) {}
});