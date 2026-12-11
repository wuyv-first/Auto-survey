'use strict';

const { BrowserManager, readDevToolsActivePort, DEFAULT_EDGE_USER_DATA } = require('./browser/BrowserManager');
const { detectAdapter, getAdapterByName } = require('./adapters/registry');
const { buildAnswerSets, prepareTextAnswers, mergeTextIntoSets } = require('./config');
const SurveyEngine = require('./engine/SurveyEngine');

/**
 * 统一执行流程：扫描全卷 → 生成答案（选择 + 按需 AI 填空）→ 逐份填写提交。
 * @param {Object} cfg   loadConfig 后的配置对象
 * @param {Object} opts  { headless, channel, cdp, attachEdge, log, keepBrowser }
 */
async function runSurvey(cfg, opts = {}) {
  const log = opts.log || (() => {});
  const bm = new BrowserManager();
  let page;
  try {
    if (opts.cdp) {
      log(`连接 CDP: ${opts.cdp}`);
      page = await bm.connectOverCDP(opts.cdp);
    } else if (opts.attachEdge) {
      const port = DEFAULT_EDGE_USER_DATA ? await readDevToolsActivePort(DEFAULT_EDGE_USER_DATA) : null;
      if (!port) throw new Error('未找到 Edge 调试端口，请先在 Edge 打开 edge://inspect/#remote-debugging 并勾选允许远程调试');
      log(`连接已登录的 Edge (${port}) ...`);
      page = await bm.connectOverCDP(port);
    } else {
      log('启动浏览器...');
      page = await bm.launch({ headless: !!opts.headless, channel: opts.channel || undefined });
    }

    log(`打开问卷: ${cfg.url}`);
    await page.goto(cfg.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(1500);

    let adapter;
    if (cfg.adapter && cfg.adapter !== 'auto') {
      adapter = getAdapterByName(cfg.adapter);
      if (!adapter) throw new Error(`未知适配器: ${cfg.adapter}`);
      log(`使用指定平台: ${cfg.adapter}`);
    } else {
      adapter = await detectAdapter(page);
      log(`自动识别平台: ${adapter.constructor.platformName}`);
    }

    const engine = new SurveyEngine({
      adapter, page,
      submit: cfg.submit,
      log,
      url: cfg.url,
      minDelay: cfg.minDelay, maxDelay: cfg.maxDelay,
      maxRetry: cfg.maxRetry, maxPages: cfg.maxPages,
    });

    log('扫描全卷题目...');
    const questionsMeta = await engine.scanAllPages();
    const isChoice = (q) => q.type === 'radio' || q.type === 'checkbox' || q.type === 'select';
    const choiceCount = questionsMeta.filter(isChoice).length;
    const textCount = questionsMeta.filter((q) => q.type === 'text').length;
    const specialCount = questionsMeta.filter((q) => q.type === 'special' || q.type === 'number').length;
    log(`识别到 ${questionsMeta.length} 道题（选择 ${choiceCount} / 填空 ${textCount} / 数值·特殊 ${specialCount}）`);
    for (const q of questionsMeta) {
      const tag = q.subType || q.type;
      if (q.type === 'text') {
        log(`  题${q.seq} [填空/${tag}] ${q.title}`);
      } else if (isChoice(q)) {
        log(`  题${q.seq} [${tag}] ${q.title}（${q.options.length} 个选项）`);
      } else {
        log(`  题${q.seq} [${tag}] ${q.title}（自动填默认值）`);
      }
    }

    const skipSeqs = new Set(questionsMeta.filter((q) => !isChoice(q)).map((q) => q.seq));
    engine.skipSeqs = skipSeqs;

    const count = Number(cfg.count) || 1;
    const answerSets = buildAnswerSets(cfg, questionsMeta);
    if (answerSets.length !== count) {
      log(`注意：生成答案数 ${answerSets.length} 与配置 count ${count} 不一致，以生成数为准`);
    }
    log(`生成 ${answerSets.length} 份选择题答案（模式: ${cfg.mode}）`);

    if (textCount > 0) {
      log('存在填空题，生成填空答案（若无 AI 配置将使用固定值/选项池）...');
      const textRows = await prepareTextAnswers(cfg, questionsMeta, answerSets.length);
      mergeTextIntoSets(answerSets, textRows);
      log(`填空答案已合并（${textCount} 道填空题）`);
    } else {
      log('未发现填空题，不调用 AI 接口。');
    }

    const result = await engine.run(answerSets);
    return { result, bm };
  } finally {
    if (!opts.keepBrowser) {
      try { await bm.close(); } catch (e) {}
    }
  }
}

module.exports = { runSurvey };