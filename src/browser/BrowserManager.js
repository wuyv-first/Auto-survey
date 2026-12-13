'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

class BrowserManager {
  constructor() {
    this.browser = null;
    this.context = null;
    this.page = null;
  }

  // 未指定 channel 时自动探测：优先 Edge，其次 Chrome，都没有则用 playwright 自带 chromium。
  _resolveChannel(explicit) {
    if (explicit) return explicit;
    const exists = (p) => { try { return fs.existsSync(p); } catch (e) { return false; } };
    if (process.platform === 'win32') {
      const pfx86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
      const pf = process.env.ProgramFiles || 'C:\\Program Files';
      if ([path.join(pfx86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
           path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe')].some(exists)) return 'msedge';
      if ([path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
           path.join(pfx86, 'Google', 'Chrome', 'Application', 'chrome.exe')].some(exists)) return 'chrome';
    } else if (process.platform === 'darwin') {
      if (exists('/Applications/Microsoft Edge.app')) return 'msedge';
      if (exists('/Applications/Google Chrome.app')) return 'chrome';
    }
    return undefined; // 让 playwright 使用自带的 chromium
  }

  async launch(opts = {}) {
    const channel = this._resolveChannel(opts.channel);
    const launchOpts = {
      headless: !!opts.headless,
      args: ['--disable-blink-features=AutomationControlled'],
    };
    if (channel) launchOpts.channel = channel;
    this.browser = await chromium.launch(launchOpts);
    this.context = await this.browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: 'zh-CN',
      permissions: ['geolocation'],
      geolocation: { latitude: 39.9042, longitude: 116.4074, accuracy: 100 },
    });
    try { await this.context.grantPermissions(['geolocation']); } catch (e) {}
    this.page = await this.context.newPage();
    return this.page;
  }

  async connectOverCDP(endpointURL) {
    this.browser = await chromium.connectOverCDP(endpointURL);
    const contexts = this.browser.contexts();
    this.context = contexts[0] || (await this.browser.newContext());
    const pages = this.context.pages();
    this.page = pages[0] || (await this.context.newPage());
    try { await this.context.grantPermissions(['geolocation']); } catch (e) {}
    return this.page;
  }

  getPage() {
    return this.page;
  }

  async close() {
    try {
      if (this.context) await this.context.close();
    } catch (e) {}
    try {
      if (this.browser) await this.browser.close();
    } catch (e) {}
  }
}

async function readDevToolsActivePort(userDataDir) {
  const f = path.join(userDataDir, 'DevToolsActivePort');
  if (!fs.existsSync(f)) return null;
  const content = fs.readFileSync(f, 'utf8').trim().split(/\r?\n/);
  const port = content[0].trim();
  return `http://localhost:${port}`;
}

const DEFAULT_EDGE_USER_DATA =
  process.env.LOCALAPPDATA
    ? `${process.env.LOCALAPPDATA}\\Microsoft\\Edge\\User Data`
    : null;

module.exports = { BrowserManager, readDevToolsActivePort, DEFAULT_EDGE_USER_DATA };
