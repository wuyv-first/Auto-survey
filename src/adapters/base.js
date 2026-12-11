'use strict';

/**
 * 适配器基类：定义问卷平台接口，并提供一套通用启发式实现。
 * 子类（各平台）可覆盖任意方法以适配特定 DOM 结构。
 *
 * 接口约定：
 *   static platformName: string
 *   static async detect(page): boolean        // 判断当前页面是否属于该平台
 *   async readQuestions(page): Question[]     // 读取当前屏所有题目
 *   async pickOption(page, seq, optText, multi)
 *   async findNextButton(page): Locator|null
 *   async findSubmitButton(page): Locator|null
 *   async dismissDialog(page)                 // 处理"继续上次填写"等弹窗
 *   async clearState(page)                    // 清理 localStorage/sessionStorage
 *   async waitForQuestions(page)
 *   async waitForSuccess(page)
 *   async waitForPageChange(page, prevSeq)
 */
class BaseAdapter {
  static platformName = 'generic';

  static async detect(page) {
    try {
      return await page.evaluate(() => {
        return !!document.querySelector('input[type="radio"], input[type="checkbox"], textarea, input[type="text"], input:not([type])');
      });
    } catch (e) {
      return false;
    }
  }

  async clearState(page) {
    await page.evaluate(() => {
      try { localStorage.clear(); } catch (e) {}
      try { sessionStorage.clear(); } catch (e) {}
    });
  }

  async dismissDialog(page) {
    const candidates = [
      page.getByRole('button', { name: /重新填写|重新开始|重填|继续填写|继续上次/ }),
      page.getByText(/重新填写|重新开始|重填/),
    ];
    for (const c of candidates) {
      try {
        if ((await c.count()) > 0) {
          await c.first().click({ timeout: 2000 });
          await page.waitForTimeout(800);
          return true;
        }
      } catch (e) {}
    }
    return false;
  }

  async waitForQuestions(page) {
    await page.waitForSelector(
      'input[type="radio"], input[type="checkbox"], textarea, input[type="text"], input:not([type])',
      { state: 'visible', timeout: 20000 }
    );
  }

  /**
   * 通用启发式：把同 name 的 input 聚为一题，找最小公共祖先作为题块，
   * 提取题号 / 题干 / 选项文本。
   */
  async readQuestions(page) {
    return page.evaluate(() => {
      const clean = (s) => (s == null ? '' : String(s).replace(/\s+/g, ' ').trim());
      const inputs = [...document.querySelectorAll('input[type="radio"], input[type="checkbox"]')];
      if (inputs.length === 0) return [];

      const groups = new Map();
      for (const inp of inputs) {
        const key = inp.name || ('__no_name_' + inp.type);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(inp);
      }

      const lca = (els) => {
        if (els.length === 1) return els[0].parentElement || els[0];
        const chains = els.map((el) => {
          const chain = [];
          let cur = el;
          while (cur) { chain.push(cur); cur = cur.parentElement; }
          return chain;
        });
        let common = null;
        const minLen = Math.min(...chains.map((c) => c.length));
        for (let i = 0; i < minLen; i++) {
          const node = chains[0][chains[0].length - 1 - i];
          if (chains.every((c) => c[c.length - 1 - i] === node)) common = node;
          else break;
        }
        return common;
      };

      const optionTextOf = (inp) => {
        const lab = inp.closest('label');
        if (lab) return clean(lab.innerText) || clean(inp.value);
        const id = inp.id;
        if (id) {
          const lab2 = document.querySelector(`label[for="${id}"]`);
          if (lab2) return clean(lab2.innerText);
        }
        const parent = inp.parentElement;
        if (parent) {
          const clone = parent.cloneNode(true);
          clone.querySelectorAll('input').forEach((x) => x.remove());
          const t = clean(clone.innerText);
          if (t) return t;
        }
        return clean(inp.value);
      };

      const seqOf = (block) => {
        const m = block.innerText.match(/(?:^|\s)(\d{1,2})\s*[.、．]\s/);
        if (m) return Number(m[1]);
        const b = block.querySelector('b, strong, .question-seq');
        if (b) {
          const m2 = clean(b.innerText).match(/^0?(\d{1,2})$/);
          if (m2) return Number(m2[1]);
        }
        return null;
      };

      const titleOf = (block, seq) => {
        const clone = block.cloneNode(true);
        clone.querySelectorAll('input, label, button, svg').forEach((x) => x.remove());
        let t = clean(clone.innerText);
        if (seq != null) {
          const re = new RegExp(`^0?${seq}\\s*[.、．]\\s*`);
          t = t.replace(re, '');
        }
        return t;
      };

      const blocks = [];
      const seen = new Set();
      for (const [key, arr] of groups) {
        if (arr.length === 0) continue;
        let block = lca(arr);
        if (!block) continue;
        if (seen.has(block)) continue;
        seen.add(block);
        const seq = seqOf(block);
        const title = titleOf(block, seq);
        const options = arr.map((inp) => ({
          text: optionTextOf(inp),
          checked: !!inp.checked,
          type: inp.type,
        }));
        blocks.push({
          seq: seq == null ? -1 : seq,
          title,
          type: options[0] && options[0].type === 'checkbox' ? 'checkbox' : 'radio',
          options,
          value: '',
        });
      }

      const textInputs = [...document.querySelectorAll('textarea, input')].filter((el) => {
        const t = (el.type || '').toLowerCase();
        return el.tagName === 'TEXTAREA' || ['text', 'number', 'email', 'tel', 'search', 'url', ''].includes(t);
      });
      const seenSeqs = new Set(blocks.map((b) => b.seq).filter((s) => s !== -1));
      for (const inp of textInputs) {
        let inChoice = false;
        let up = inp.parentElement;
        while (up && up !== document.body) {
          if (seen.has(up)) { inChoice = true; break; }
          up = up.parentElement;
        }
        if (inChoice) continue;
        let qb = inp;
        let seq = null;
        while (qb && qb !== document.body) {
          seq = seqOf(qb);
          if (seq != null) break;
          qb = qb.parentElement;
        }
        if (seq == null || seenSeqs.has(seq)) continue;
        seenSeqs.add(seq);
        blocks.push({ seq, title: titleOf(qb, seq), type: 'text', options: [], value: inp.value || '' });
      }
      blocks.sort((a, b) => a.seq - b.seq);
      return blocks;
    });
  }

  async fillText(page, seq, value) {
    const ok = await page.evaluate(
      ({ seq, value }) => {
        const inputs = [...document.querySelectorAll('textarea, input')].filter((el) => {
          const t = (el.type || '').toLowerCase();
          return el.tagName === 'TEXTAREA' || ['text', 'number', 'email', 'tel', 'search', 'url', ''].includes(t);
        });
        for (const inp of inputs) {
          let cur = inp;
          let seqFound = null;
          while (cur && cur !== document.body) {
            const m = (cur.innerText || '').match(/(?:^|\s)(\d{1,2})\s*[.、．]\s/);
            if (m) { seqFound = Number(m[1]); break; }
            cur = cur.parentElement;
          }
          if (seqFound === Number(seq)) {
            inp.focus();
            const proto = inp.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
            setter.call(inp, value);
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            inp.dispatchEvent(new Event('change', { bubbles: true }));
            return true;
          }
        }
        return false;
      },
      { seq, value }
    );
    if (!ok) throw new Error(`第 ${seq} 题找不到填空输入框`);
  }

  async readTextValue(page, seq) {
    return page.evaluate((seq) => {
      const inputs = [...document.querySelectorAll('textarea, input')].filter((el) => {
        const t = (el.type || '').toLowerCase();
        return el.tagName === 'TEXTAREA' || ['text', 'number', 'email', 'tel', 'search', 'url', ''].includes(t);
      });
      for (const inp of inputs) {
        let cur = inp;
        let seqFound = null;
        while (cur && cur !== document.body) {
          const m = (cur.innerText || '').match(/(?:^|\s)(\d{1,2})\s*[.、．]\s/);
          if (m) { seqFound = Number(m[1]); break; }
          cur = cur.parentElement;
        }
        if (seqFound === Number(seq)) return inp.value || '';
      }
      return '';
    }, seq);
  }

  async pickOption(page, seq, optText, multi) {
    const ok = await page.evaluate(
      ({ seq, optText, multi }) => {
        const clean = (s) => (s == null ? '' : String(s).replace(/\s+/g, ' ').trim());
        const inputs = [...document.querySelectorAll('input[type="radio"], input[type="checkbox"]')];
        const groups = new Map();
        for (const inp of inputs) {
          const key = inp.name || ('__no_name_' + inp.type);
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push(inp);
        }
        for (const arr of groups.values()) {
          const texts = arr.map((inp) => {
            const lab = inp.closest('label');
            return clean((lab && lab.innerText) || inp.value);
          });
          const hit = texts.findIndex((t) => t === optText);
          if (hit >= 0) {
            const inp = arr[hit];
            if (multi) {
              if (!inp.checked) inp.click();
            } else {
              inp.click();
            }
            return true;
          }
        }
        return false;
      },
      { seq, optText, multi }
    );
    if (!ok) throw new Error(`第 ${seq} 题找不到选项「${optText}」`);
  }

  /** 关闭残留的对话框/浮层，避免遮挡点击。子类覆盖。 */
  async closeDialogs(page) {}

  /** 填默认值（用于扫描翻页 / 未配置答案的题），保证必填校验通过。子类覆盖。 */
  async prefillQuestion(page, q) {
    try {
      if (q.type === 'text') {
        await this.fillText(page, q.seq, '填');
      } else if (q.options && q.options.length) {
        await this.pickOption(page, q.seq, q.options[0].text, q.type === 'checkbox');
      }
    } catch (e) {}
  }

  /** 统一填写入口：有答案精确填，无答案填默认。子类覆盖。 */
  async fillQuestion(page, q, value) {
    const empty = value === undefined || value === null || value === '';
    if (empty) { await this.prefillQuestion(page, q); return; }
    if (q.type === 'text') { await this.fillText(page, q.seq, String(value)); return; }
    if (Array.isArray(value)) {
      for (const t of value) await this.pickOption(page, q.seq, t, true);
    } else {
      await this.pickOption(page, q.seq, String(value), false);
    }
  }

  /** 校验：返回 missing 描述数组。子类覆盖。 */
  async verifyQuestion(page, q, value) {
    if (value === undefined || value === null || value === '') return [];
    if (q.type === 'text') {
      let val = '';
      try { val = (await this.readTextValue(page, q.seq)) || ''; } catch (e) {}
      if (val !== String(value)) return [`第${q.seq}题(填空)期望[${value}] 实际[${val || '空'}]`];
      return [];
    }
    const picked = (q.options || []).filter((o) => o.checked).map((o) => o.text);
    const ok = Array.isArray(value) ? value.every((t) => picked.includes(t)) : picked.includes(String(value));
    if (!ok) return [`第${q.seq}题期望[${Array.isArray(value) ? value.join('、') : value}] 实际[${picked.join('、') || '未选'}]`];
    return [];
  }

  async findNextButton(page) {
    const sel = page.getByRole('button', { name: /下一页|下一题|下一步|Next/ });
    if ((await sel.count()) > 0) return sel.first();
    const a = page.getByText(/下一页|下一题|下一步/);
    if ((await a.count()) > 0) return a.first();
    return null;
  }

  async findSubmitButton(page) {
    const sel = page.getByRole('button', { name: /提交|提交问卷|完成|Submit/ });
    if ((await sel.count()) > 0) return sel.first();
    return null;
  }

  async waitForSuccess(page) {
    await page.getByText(/问卷到此结束|提交成功|感谢您的参与|感谢您的支持|问卷已提交|已成功提交|提交完成/).first().waitFor({ state: 'visible', timeout: 15000 });
  }

  async firstSeq(page) {
    return page.evaluate(() => {
      const b = document.querySelector('input[type="radio"], input[type="checkbox"], textarea, input[type="text"], input:not([type])');
      if (!b) return null;
      let cur = b;
      while (cur) {
        const m = (cur.innerText || '').match(/^\s*(\d{1,2})\s*[.、．]/);
        if (m) return m[1];
        cur = cur.parentElement;
        if (cur && cur.tagName === 'BODY') break;
      }
      return null;
    });
  }

  async waitForPageChange(page, prevSeq) {
    await page.waitForFunction(
      (prev) => {
        const b = document.querySelector('input[type="radio"], input[type="checkbox"], textarea, input[type="text"], input:not([type])');
        if (!b) return true;
        let cur = b;
        let curSeq = null;
        while (cur) {
          const m = (cur.innerText || '').match(/^\s*(\d{1,2})\s*[.、．]/);
          if (m) { curSeq = m[1]; break; }
          cur = cur.parentElement;
          if (cur && cur.tagName === 'BODY') break;
        }
        return curSeq !== prev;
      },
      prevSeq,
      { timeout: 15000 }
    );
  }
}

module.exports = BaseAdapter;