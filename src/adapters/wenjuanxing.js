'use strict';

const BaseAdapter = require('./base');

/**
 * 问卷星 (wjx.cn / wenjuanxing) 适配器
 * 域名识别 + 通用启发式识别。若某份问卷结构特殊，可在此覆盖 readQuestions / pickOption。
 */
class WenjuanxingAdapter extends BaseAdapter {
  static platformName = 'wenjuanxing';

  static async detect(page) {
    try {
      const url = page.url();
      return /wjx\.cn|wenjuanxing|sojump/i.test(url);
    } catch (e) {
      return false;
    }
  }

  async readQuestions(page) {
    return page.evaluate(() => {
      const clean = (s) => (s == null ? '' : String(s).replace(/\s+/g, ' ').trim());
      const blocks = [...document.querySelectorAll('.div_question, .field, .question')];
      if (blocks.length === 0) return [];
      return blocks.map((block) => {
        const titleEl = block.querySelector('.div_title_question, .field-label, .topichtml, .q-title');
        const title = clean(titleEl ? titleEl.innerText : block.innerText);
        const m = title.match(/^\s*(\d{1,2})\s*[.、．\s]/);
        const seq = m ? Number(m[1]) : null;
        const inputs = [...block.querySelectorAll('input[type="radio"], input[type="checkbox"]')];
        const options = inputs.map((inp) => {
          const lab = inp.closest('label');
          const text = clean((lab && lab.innerText) || inp.value);
          return { text, checked: !!inp.checked, type: inp.type };
        });
        return {
          seq,
          title,
          type: options[0] && options[0].type === 'checkbox' ? 'checkbox' : 'radio',
          options,
        };
      }).filter((q) => q.options.length > 0);
    });
  }

  async dismissDialog(page) {
    const candidates = [
      page.getByRole('button', { name: /重新填写|重新开始|重填|继续填写/ }),
      page.getByText(/重新填写|重新开始|重填/),
    ];
    for (const c of candidates) {
      try {
        if ((await c.count()) > 0) { await c.first().click({ timeout: 2000 }); await page.waitForTimeout(800); return true; }
      } catch (e) {}
    }
    return false;
  }
}

module.exports = WenjuanxingAdapter;