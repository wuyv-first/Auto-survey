'use strict';

const { tally } = require('./answerGenerator');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => Math.floor(a + Math.random() * (b - a));

class SurveyEngine {
  constructor(opts = {}) {
    this.adapter = opts.adapter;
    this.page = opts.page;
    this.log = opts.log || (() => {});
    this.minDelay = opts.minDelay ?? 300;
    this.maxDelay = opts.maxDelay ?? 900;
    this.maxRetry = opts.maxRetry ?? 3;
    this.maxPages = opts.maxPages ?? 10;
    this.gotoTimeout = opts.gotoTimeout ?? 30000;
    this.submit = opts.submit !== false;
    this.url = opts.url;
    this.skipSeqs = opts.skipSeqs || opts.textSeqs || new Set();
  }

  /**
   * 扫描翻页前临时填写当前页：所有题填默认值（选择首项 / 填空占位 / 特殊题兜底），
   * 以通过必填校验顺利翻到下一页（扫描不提交，不影响最终结果）。
   */
  async _prefillForNavigation(questions) {
    for (const q of questions) {
      try { await this.adapter.prefillQuestion(this.page, q); } catch (e) {}
    }
  }

  /**
   * 扫描全卷：走一遍所有分页（不提交），收集每题的 seq/type/title/options。
   * 用于：题目数量不确定时自动识别、发现填空题以决定是否调用 AI。
   */
  async scanAllPages() {
    const all = [];
    const seen = new Set();
    await this.adapter.clearState(this.page);
    await this.page.goto(this.url, { waitUntil: 'domcontentloaded', timeout: this.gotoTimeout });
    await sleep(rand(1200, 2000));
    await this.adapter.dismissDialog(this.page);
    await this.adapter.waitForQuestions(this.page);
    await sleep(rand(500, 1000));
    for (let p = 1; p <= this.maxPages; p++) {
      const qs = await this.adapter.readQuestions(this.page);
      for (const q of qs) {
        if (q.seq != null && q.seq !== -1 && !seen.has(q.seq)) {
          seen.add(q.seq);
          all.push(q);
        }
      }
      const next = await this.adapter.findNextButton(this.page);
      if (!next) break;
      await this._prefillForNavigation(qs);
      await sleep(rand(300, 700));
      await this.adapter.closeDialogs(this.page);
      const beforeSeq = await this.adapter.firstSeq(this.page);
      await next.first().click();
      let changed = false;
      try {
        await this.adapter.waitForPageChange(this.page, beforeSeq);
        changed = true;
      } catch (e) {}
      if (!changed) {
        const afterSeq = await this.adapter.firstSeq(this.page);
        if (afterSeq === beforeSeq) break;
      }
      await sleep(rand(500, 1200));
    }
    return all;
  }

  async fillCurrentPage(answers) {
    const questions = await this.adapter.readQuestions(this.page);
    for (const q of questions) {
      const want = answers[q.seq];
      this.log(`  填写题${q.seq} [${q.subType || q.type}] ...`);
      await this.adapter.fillQuestion(this.page, q, want);
      this.log(`  题${q.seq} 完成`);
      await sleep(rand(this.minDelay, this.maxDelay));
    }
    return questions.length;
  }

  async verifyPage(answers) {
    const questions = await this.adapter.readQuestions(this.page);
    const missing = [];
    for (const q of questions) {
      const want = answers[q.seq];
      if (want === undefined || want === null || want === '') continue;
      const res = await this.adapter.verifyQuestion(this.page, q, want);
      if (res && res.length) missing.push(...res);
    }
    return missing;
  }

  async submitOnce(answers) {
    await this.adapter.clearState(this.page);
    await this.page.goto(this.url, { waitUntil: 'domcontentloaded', timeout: this.gotoTimeout });
    await sleep(rand(1200, 2000));
    await this.adapter.dismissDialog(this.page);
    await this.adapter.waitForQuestions(this.page);
    await sleep(rand(500, 1000));

    for (let p = 1; p <= this.maxPages; p++) {
      await this.fillCurrentPage(answers);
      await sleep(rand(300, 700));
      const missing = await this.verifyPage(answers);
      if (missing.length) this.log(`  [校验] ${missing.join('; ')}`);

      await this.adapter.closeDialogs(this.page);
      const next = await this.adapter.findNextButton(this.page);
      const submit = await this.adapter.findSubmitButton(this.page);

      if (!next) {
        if (!submit) throw new Error(`第${p}屏既无「下一页」也无「提交」按钮`);
        if (this.submit) {
          await sleep(rand(1200, 2500));
          await this.adapter.closeDialogs(this.page);
          await submit.first().click();
          await this.adapter.waitForSuccess(this.page);
          return true;
        }
        return true;
      }
      const beforeSeq = await this.adapter.firstSeq(this.page);
      await next.first().click();
      await this.adapter.waitForPageChange(this.page, beforeSeq);
      await sleep(rand(500, 1200));
    }
    throw new Error('翻页超过 MAX_PAGES');
  }

  async run(answerSets) {
    const result = { total: answerSets.length, done: 0, failed: 0, rounds: [], counts: {} };
    const successAnswers = [];
    for (let i = 1; i <= answerSets.length; i++) {
      const answers = answerSets[i - 1];
      let ok = false;
      let lastErr = '';
      for (let attempt = 1; attempt <= this.maxRetry; attempt++) {
        try {
          ok = await this.submitOnce(answers);
          if (ok) break;
        } catch (e) {
          lastErr = (e && e.message) || String(e);
          this.log(`  第${i}份 第${attempt}次重试失败: ${lastErr}`);
          await sleep(rand(2000, 4000));
        }
      }
      if (ok) {
        result.done += 1;
        successAnswers.push(answers);
        this.log(`✔ 第 ${i}/${answerSets.length} 份提交成功`);
      } else {
        result.failed += 1;
        this.log(`✘ 第 ${i}/${answerSets.length} 份失败: ${lastErr}`);
      }
      result.rounds.push({ i, ok, err: lastErr || undefined });
      await sleep(rand(600, 1500));
    }
    result.counts = tally(successAnswers, this.skipSeqs);
    return result;
  }
}

module.exports = SurveyEngine;