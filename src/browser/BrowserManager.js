'use strict';

const { chromium } = require('playwright');

class BrowserManager {
  constructor() {
    this.browser = null;
    this.context = null;
    this.page = null;
  }

  async launch(opts = {}) {
    const channel = opts.channel || 'msedge';
    this.browser = await chromium.launch({
      headless: !!opts.headless,
      channel,
      args: ['--disable-blink-features=AutomationControlled'],
    });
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
  const fs = require('fs');
  const path = require('path');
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