'use strict';

const BaseAdapter = require('./base');

/**
 * 金数据 (jinshuju.net) 适配器
 * 域名识别 + 通用启发式识别。
 */
class JinshujuAdapter extends BaseAdapter {
  static platformName = 'jinshuju';

  static async detect(page) {
    try {
      const url = page.url();
      return /jinshuju\.net|jinshuju/i.test(url);
    } catch (e) {
      return false;
    }
  }

  async readQuestions(page) {
    return page.evaluate(() => {
      const clean = (s) => (s == null ? '' : String(s).replace(/\s+/g, ' ').trim());
      const blocks = [...document.querySelectorAll('.form_field, .field, .question-item, .jf_item')];
      if (blocks.length === 0) return [];
      return blocks.map((block, idx) => {
        const titleEl = block.querySelector('.form_field_label, .field-label, label.field-label, .question_title');
        let title = clean(titleEl ? titleEl.innerText : block.innerText);
        const m = title.match(/^\s*(\d{1,2})\s*[.、．\s]/);
        const seq = m ? Number(m[1]) : idx + 1;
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
}

module.exports = JinshujuAdapter;