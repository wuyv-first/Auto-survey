'use strict';

const BaseAdapter = require('./base');

/**
 * 腾讯问卷 (wj.qq.com) 适配器
 * 覆盖题型：单选 / 多选 / 下拉 / 单行文本 / 多行文本 / 多项填空 /
 *          量表(star) / NPS / 费力度(ces) / 满意度(csat) / 图片单选 / 图片多选 /
 *          滑动条 / 比重 / 矩阵(单选/多选/量表/填空) / MaxDiff / 排序 /
 *          文件上传 / 手写签名 / 地理位置 / 日期时间 / 多级联动 / 自增表格 / 手机
 */
class WjqqAdapter extends BaseAdapter {
  static platformName = 'wj.qq.com';

  static async detect(page) {
    try {
      const url = page.url();
      if (/wj\.qq\.com/i.test(url)) return true;
      return await page.evaluate(() => !!document.querySelector('section.question'));
    } catch (e) {
      return false;
    }
  }

  /** 提取 section 的原始题型标识 question-type-xxx */
  _rawType(cls) {
    const m = (cls || '').match(/question-type-(\S+)/);
    return m ? m[1] : '';
  }

  async readQuestions(page) {
    const list = await page.evaluate(() => {
      const clean = (el) => {
        if (el == null) return '';
        const txt = typeof el === 'string' ? el : (el.innerText != null ? el.innerText : el.textContent);
        return String(txt == null ? '' : txt).replace(/\s+/g, ' ').trim();
      };
      const rawType = (cls) => {
        const m = (cls || '').match(/question-type-(\S+)/);
        return m ? m[1] : '';
      };
      const inputOf = (lab) => {
        let inp = lab.querySelector('input');
        if (!inp && lab.getAttribute && lab.getAttribute('for')) inp = document.getElementById(lab.getAttribute('for'));
        if (!inp && lab.previousElementSibling && /^INPUT$/i.test(lab.previousElementSibling.tagName)) inp = lab.previousElementSibling;
        return inp;
      };
      // 选项文本提取：优先可见文本，无可见文本（如图标/星级）再回退 aria/value
      const optTextOf = (lab) => {
        const inp = inputOf(lab);
        const visible = clean(lab.querySelector('.pe-line') || lab.querySelector('.checkbtn-txt') || lab);
        if (visible) return visible;
        return (
          clean(lab.getAttribute && lab.getAttribute('aria-label')) ||
          clean(lab.getAttribute && lab.getAttribute('aria')) ||
          clean(inp && inp.value) ||
          clean(inp && inp.getAttribute && inp.getAttribute('val')) ||
          ''
        );
      };
      const isCheckedLab = (lab) => {
        const inp = inputOf(lab);
        if (inp && inp.checked) return true;
        return /(^|\s)(high-light|checked|is-checked|active|selected)(\s|$)/.test(lab.className || '');
      };
      return [...document.querySelectorAll('section.question')].map((sec) => {
        const seq = Number(clean(sec.querySelector('.question-seq b')));
        const title = clean(sec.querySelector('.question-title .text'));
        const cls = sec.className || '';
        const raw = rawType(cls);

        // —— 文本类（单值填空，可由 AI/固定值填写）——
        // 注意：blanks / matrix_blank / sheet 是多输入框题，归为 special 由 prefill 填满，不走 AI 单值
        if (/^(text|textarea|phone|email|name|idcard)$/.test(raw)) {
          return { seq, title, type: 'text', options: [], subType: raw };
        }
        // —— 数值类（滑动条 / 比重 / 矩阵滑动）——
        if (/^(single-slide|slide|constant_sum)$/.test(raw)) {
          return { seq, title, type: 'number', options: [], subType: raw };
        }
        // —— 下拉 ——
        if (raw === 'select') {
          const inp = sec.querySelector('input.t-input__inner');
          return { seq, title, type: 'select', options: [], subType: raw, _select: true, _value: inp ? clean(inp.value) : '' };
        }
        // —— 一维选项类：单选 / 多选 / 量表 / NPS / 费力度 / 满意度 / 图片 ——
        const isMulti = raw === 'checkbox' || raw === 'image_checkbox';
        const isScale = /^(radio|checkbox|star|nps|ces|csat|image_radio|image_checkbox)$/.test(raw);

        if (isScale) {
          let options = [];
          // 量表类（checkbtn-label）
          const scaleLabels = [...sec.querySelectorAll('label.checkbtn-label')];
          if (scaleLabels.length) {
            options = scaleLabels.map((lab) => ({
              text: optTextOf(lab),
              checked: isCheckedLab(lab),
              type: isMulti ? 'checkbox' : 'radio',
            }));
          } else {
            // 普通选项 label
            const labels = [...sec.querySelectorAll('label.checkbox-cell')];
            options = labels.map((lab) => {
              const input = inputOf(lab);
              return {
                text: clean(lab.querySelector('.pe-line') || lab.querySelector('.checkbtn-txt') || lab),
                checked: !!(input && input.checked),
                type: isMulti ? 'checkbox' : 'radio',
              };
            });
          }
          // 图片题：从 .image-vote--item 读选项文本
          if (/^image_/.test(raw) && options.length === 0) {
            options = [...sec.querySelectorAll('.image-vote--item')].map((it) => ({
              text: clean(it.querySelector('.pe-line') || it),
              checked: /(^|\s)checked(\s|$)/.test(it.className) || !!it.querySelector('.checked, .selected'),
              type: isMulti ? 'checkbox' : 'radio',
            }));
          }
          return { seq, title, type: isMulti ? 'checkbox' : 'radio', options, subType: raw };
        }

        // —— 其余归为 special：矩阵 / MaxDiff / 排序 / 上传 / 签名 / 定位 / 日期 / 级联 ——
        return { seq, title, type: 'special', options: [], subType: raw };
      });
    });

    // 下拉题异步读取浮层选项
    for (const q of list) {
      if (q._select) {
        const texts = await this._readSelectOptions(page, q.seq);
        q.options = texts.map((t) => ({ text: t, checked: t === q._value, type: 'radio' }));
        delete q._select;
        delete q._value;
      }
    }
    return list;
  }

  /** 在页面内定位指定题号的 section（evaluate 内调用） */
  _findSectionEval(seq) {
    return `(() => {
      const clean = (el) => { if (el == null) return ''; const t = el.innerText != null ? el.innerText : el.textContent; return String(t == null ? '' : t).replace(/\\s+/g, ' ').trim(); };
      const pad = (n) => (String(n).length < 2 ? '0' + n : String(n));
      return [...document.querySelectorAll('section.question')].find((s) => {
        const b = clean(s.querySelector('.question-seq b'));
        return b === String(${seq}) || b === pad(${seq});
      });
    })()`;
  }

  async _readSelectOptions(page, seq) {
    const secLoc = page.locator('section.question').filter({ has: page.locator('.question-seq b', { hasText: new RegExp(`^0?${seq}$`) }) }).first();
    await secLoc.locator('.t-input, input.t-input__inner').first().click();
    try { await page.locator('.t-select__list .t-select-option').first().waitFor({ state: 'visible', timeout: 5000 }); } catch (e) { return []; }
    await page.waitForTimeout(300);
    const texts = await page.evaluate(() => [...document.querySelectorAll('.t-select__list .t-select-option')].map((li) => {
      const sp = li.querySelector('span[title]') || li.querySelector('span');
      const raw = sp ? (sp.getAttribute('title') || sp.innerText) : li.innerText;
      return String(raw).replace(/\s+/g, ' ').trim();
    }));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    return texts;
  }

  async pickOption(page, seq, optText, multi) {
    const isSelect = await page.evaluate((seq) => {
      const clean = (el) => { if (el == null) return ''; const t = el.innerText != null ? el.innerText : el.textContent; return String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); };
      const pad = (n) => (String(n).length < 2 ? '0' + n : String(n));
      const sec = [...document.querySelectorAll('section.question')].find((s) => { const b = clean(s.querySelector('.question-seq b')); return b === String(seq) || b === pad(seq); });
      return !!(sec && /question-type-select/.test(sec.className));
    }, seq);

    if (isSelect) {
      const secLoc = page.locator('section.question').filter({ has: page.locator('.question-seq b', { hasText: new RegExp(`^0?${seq}$`) }) }).first();
      await secLoc.locator('.t-input, input.t-input__inner').first().click();
      try { await page.locator('.t-select__list .t-select-option').first().waitFor({ state: 'visible', timeout: 5000 }); } catch (e) { throw new Error(`第 ${seq} 题下拉未展开`); }
      await page.waitForTimeout(300);
      const idx = await page.evaluate((optText) => {
        const clean = (s) => { if (s == null) return ''; const t = typeof s === 'string' ? s : (s.innerText != null ? s.innerText : s.textContent); return String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); };
        const opts = [...document.querySelectorAll('.t-select__list .t-select-option')];
        return opts.findIndex((o) => clean(o.querySelector('span[title]') || o.querySelector('span') || o) === optText);
      }, optText);
      if (idx < 0) { await page.keyboard.press('Escape'); throw new Error(`第 ${seq} 题找不到选项「${optText}」`); }
      await page.locator('.t-select__list .t-select-option').nth(idx).click();
      await page.waitForTimeout(400);
      return;
    }
    const res = await page.evaluate(({ seq, optText, multi }) => {
      const clean = (s) => { if (s == null) return ''; const t = typeof s === 'string' ? s : (s.innerText != null ? s.innerText : s.textContent); return String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); };
      const pad = (n) => { const s = String(n); return s.length < 2 ? '0' + s : s; };
      const sec = [...document.querySelectorAll('section.question')].find((s) => { const b = clean(s.querySelector('.question-seq b')); return b === String(seq) || b === pad(seq); });
      if (!sec) return { ok: false, reason: 'section' };
      const cls = sec.className || '';
      // 量表 / 满意度
      if (/question-type-(star|nps|ces|csat)/.test(cls)) {
        const labels = [...sec.querySelectorAll('label.checkbtn-label')];
        const idx = labels.findIndex((lab) => {
          const inp = lab.querySelector('input') || (lab.getAttribute('for') && document.getElementById(lab.getAttribute('for')));
          const t = clean(lab.getAttribute('aria-label')) || clean(inp && inp.value) || clean(lab);
          return t === optText;
        });
        if (idx < 0) return { ok: false, reason: 'option' };
        labels[idx].click();
        return { ok: true };
      }
      // 图片题
      if (/question-type-image_/.test(cls)) {
        const items = [...sec.querySelectorAll('.image-vote--item')];
        const idx = items.findIndex((it) => clean(it.querySelector('.pe-line') || it) === optText);
        if (idx < 0) return { ok: false, reason: 'option' };
        items[idx].click();
        return { ok: true };
      }
      // 普通单选/多选
      const labels = [...sec.querySelectorAll('label.checkbox-cell, label.checkbtn-label')];
      const idx = labels.findIndex((lab) => {
        const t = clean(lab.querySelector('.pe-line') || lab.querySelector('.checkbtn-txt') || lab);
        return t === optText;
      });
      if (idx < 0) return { ok: false, reason: 'option', count: labels.length };
      const lab = labels[idx];
      let inp = lab.querySelector('input');
      if (!inp && lab.getAttribute && lab.getAttribute('for')) inp = document.getElementById(lab.getAttribute('for'));
      if (multi && inp && inp.checked) return { ok: true, skipped: true };
      lab.click();
      return { ok: true };
    }, { seq, optText, multi });
    if (!res.ok) throw new Error(`第 ${seq} 题找不到选项「${optText}」`);
  }

  /** 多选：按 texts 出现次序点击互不相同的选项，解决重复标签问题 */
  async pickOptionsDistinct(page, seq, texts) {
    const resolved = await page.evaluate(({ seq, texts }) => {
      const clean = (el) => { if (el == null) return ''; if (typeof el === 'string') return el.replace(/\s+/g, ' ').trim(); const t = el.innerText != null ? el.innerText : el.textContent; return String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); };
      const pad = (n) => { const s = String(n); return s.length < 2 ? '0' + s : s; };
      const sec = [...document.querySelectorAll('section.question')].find((s) => { const b = clean(s.querySelector('.question-seq b')); return b === String(seq) || b === pad(seq); });
      if (!sec) return { ok: false, reason: 'section' };
      const cls = sec.className || '';
      const inputOf = (lab) => { let inp = lab.querySelector('input'); if (!inp && lab.getAttribute && lab.getAttribute('for')) inp = document.getElementById(lab.getAttribute('for')); return inp; };
      let selector = '';
      let textOf = (el) => '';
      if (/question-type-(star|nps|ces|csat)/.test(cls)) {
        selector = 'label.checkbtn-label';
        textOf = (lab) => { const inp = inputOf(lab); const visible = clean(lab.querySelector('.pe-line') || lab.querySelector('.checkbtn-txt') || lab); return visible || clean(lab.getAttribute && lab.getAttribute('aria-label')) || clean(lab.getAttribute && lab.getAttribute('aria')) || clean(inp && inp.value) || ''; };
      } else if (/question-type-image_/.test(cls)) {
        selector = '.image-vote--item';
        textOf = (it) => clean(it.querySelector('.pe-line') || it);
      } else {
        selector = 'label.checkbox-cell, label.checkbtn-label';
        textOf = (lab) => clean(lab.querySelector('.pe-line') || lab.querySelector('.checkbtn-txt') || lab);
      }
      const elems = [...sec.querySelectorAll(selector)];
      const used = new Set();
      const indices = [];
      for (const want of texts) {
        const idx = elems.findIndex((el, i) => !used.has(i) && textOf(el) === want);
        if (idx < 0) return { ok: false, reason: 'option', want, count: elems.length };
        used.add(idx);
        indices.push(idx);
      }
      return { ok: true, indices, selector };
    }, { seq, texts });
    if (!resolved.ok) throw new Error(`第 ${seq} 题找不到选项「${resolved.want}」`);
    for (const idx of resolved.indices) {
      await page.evaluate(({ seq, idx, selector }) => {
        const clean = (el) => { if (el == null) return ''; if (typeof el === 'string') return el.replace(/\s+/g, ' ').trim(); const t = el.innerText != null ? el.innerText : el.textContent; return String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); };
        const pad = (n) => { const s = String(n); return s.length < 2 ? '0' + s : s; };
        const sec = [...document.querySelectorAll('section.question')].find((s) => { const b = clean(s.querySelector('.question-seq b')); return b === String(seq) || b === pad(seq); });
        if (!sec) return;
        const el = [...sec.querySelectorAll(selector)][idx];
        if (el) el.click();
      }, { seq, idx, selector: resolved.selector });
      await page.waitForTimeout(180);
    }
  }

  async closeDialogs(page) {
    try {
      for (let round = 0; round < 3; round++) {
        const visible = await page.evaluate(() => [...document.querySelectorAll('.t-dialog, .t-popup, .t-message-box')].some((el) => !!el.offsetParent));
        if (!visible) return;
        await page.evaluate(() => {
          for (const c of document.querySelectorAll('.t-dialog__close, .t-popup__close, .t-message-box__close')) {
            try { c.click(); } catch (e) {}
          }
        });
        await page.waitForTimeout(300);
      }
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
    } catch (e) {}
  }

  async fillText(page, seq, value) {
    const ok = await page.evaluate(({ seq, value }) => {
      const clean = (el) => { if (el == null) return ''; const t = el.innerText != null ? el.innerText : el.textContent; return String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); };
      const pad = (n) => (String(n).length < 2 ? '0' + n : String(n));
      const sec = [...document.querySelectorAll('section.question')].find((s) => { const b = clean(s.querySelector('.question-seq b')); return b === String(seq) || b === pad(seq); });
      if (!sec) return false;
      const inp = sec.querySelector('textarea, input[type="text"], input[type="number"], input[type="tel"], input[type="email"], input.blank-input, input:not([type])');
      if (!inp || inp.readOnly || inp.getAttribute('readonly')) return false;
      const proto = inp.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      if (setter) { setter.call(inp, value); inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); }
      return true;
    }, { seq, value });
    if (!ok) throw new Error(`第 ${seq} 题找不到填空输入框`);
  }

  async readTextValue(page, seq) {
    return page.evaluate((seq) => {
      const clean = (el) => { if (el == null) return ''; const t = el.innerText != null ? el.innerText : el.textContent; return String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); };
      const pad = (n) => (String(n).length < 2 ? '0' + n : String(n));
      const sec = [...document.querySelectorAll('section.question')].find((s) => { const b = clean(s.querySelector('.question-seq b')); return b === String(seq) || b === pad(seq); });
      if (!sec) return '';
      const inp = sec.querySelector('textarea, input[type="text"], input[type="number"], input[type="tel"], input[type="email"], input.blank-input, input:not([type])');
      return inp ? (inp.value || '').trim() : '';
    }, seq);
  }

  /** 填默认值：保证必填校验通过。用于扫描翻页 / 未配置答案的题。 */
  async prefillQuestion(page, q) {
    const { seq, subType, type } = q;
    if (subType === 'address') { await this._fillAddress(page, seq); return; }
    // 一维选择：选首项
    if ((type === 'radio' || type === 'checkbox' || type === 'select') && q.options && q.options.length) {
      try { await this.pickOption(page, seq, q.options[0].text, type === 'checkbox'); return; } catch (e) {}
    }
    // 文本 / 数值 / 特殊：浏览器内兜底
    await page.evaluate(({ seq, subType, type }) => {
      const clean = (el) => { if (el == null) return ''; const t = el.innerText != null ? el.innerText : el.textContent; return String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); };
      const pad = (n) => (String(n).length < 2 ? '0' + n : String(n));
      const sec = [...document.querySelectorAll('section.question')].find((s) => { const b = clean(s.querySelector('.question-seq b')); return b === String(seq) || b === pad(seq); });
      if (!sec) return;
      const setVal = (inp, v) => {
        if (!inp) return;
        const proto = inp.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
        if (setter) { setter.call(inp, v); inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); }
      };

      // 文本类：填满所有输入框
      if (type === 'text' || subType === 'blanks' || subType === 'matrix_blank' || subType === 'sheet') {
        const inputs = [...sec.querySelectorAll('textarea, input[type="text"], input.blank-input, input.input-matrix-blanks, input:not([type])')];
        for (const inp of inputs) {
          if (inp.readOnly || inp.getAttribute('readonly')) continue;
          setVal(inp, '填');
        }
        return;
      }
      // 数值类：填一个非零随机值
      if (type === 'number') {
        const inputs = [...sec.querySelectorAll('input[type="number"]')];
        for (const inp of inputs) setVal(inp, String(1 + Math.floor(Math.random() * 9)));
        return;
      }
      // 矩阵单选/多选：每行点第一个可点击单元
      if (subType === 'matrix_radio' || subType === 'matrix_checkbox') {
        for (const tr of sec.querySelectorAll('tbody tr')) {
          const cell = tr.querySelector('.clickBlock, label, input[type="radio"], input[type="checkbox"]');
          if (cell) (cell.tagName === 'INPUT' ? cell : cell).click();
        }
        return;
      }
      // 矩阵量表：每行点中间分
      if (subType === 'matrix_star') {
        const groups = [...sec.querySelectorAll('tbody tr, .question-tips-fill-area')];
        // 每行的 checkbtn-label 成组；简单点所有行第 5 个 label
        const labels = [...sec.querySelectorAll('label.checkbtn-label')];
        const perRow = 11; // 0-10
        const rows = Math.ceil(labels.length / perRow);
        for (let r = 0; r < rows; r++) {
          const lab = labels[r * perRow + Math.floor(perRow / 2)];
          if (lab) lab.click();
        }
        return;
      }
      // MaxDiff：每个任务组选第一个 positive + 第一个 negative
      if (subType === 'max_diff') {
        const groups = [...sec.querySelectorAll('.max-diff-task--group-item')];
        for (const g of groups) {
          const pos = g.querySelector('input[type="radio"][value^="positive"]');
          const neg = g.querySelector('input[type="radio"][value^="negative"]');
          if (pos) pos.click();
          if (neg) neg.click();
        }
        return;
      }
      // 排序：双击所有未选中项，按原序填满
      if (subType === 'sort') {
        const opts = [...sec.querySelectorAll('.sort-option')];
        for (const o of opts) {
          if (/未选中/.test(o.getAttribute('aria-label') || '')) {
            o.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
          }
        }
        return;
      }
      // 日期：填今天
      if (subType === 'datetime') {
        const inp = sec.querySelector('input.t-input__inner');
        if (inp) {
          const d = new Date();
          const v = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
          setVal(inp, v);
        }
        return;
      }
      // 多级联动 / 其他未知：点第一个可点击元素
      const fallback = sec.querySelector('label, button, [role="button"], [role="radio"], .clickBlock, .image-vote--item, .sort-option, input:not([readonly])');
      if (fallback) fallback.click();
    }, { seq, subType, type });
  }

  /** 上传题：传一个临时文本文件 */
  async _uploadFile(page, seq) {
    try {
      const sec = page.locator('section.question').filter({ has: page.locator('.question-seq b', { hasText: new RegExp(`^0?${seq}$`) }) }).first();
      const input = sec.locator('input.upload-input[type="file"]').first();
      if ((await input.count()) === 0) return;
      const fs = require('fs');
      const os = require('os');
      const path = require('path');
      const tmp = path.join(os.tmpdir(), `wj-upload-${seq}-${Date.now()}.txt`);
      fs.writeFileSync(tmp, 'auto survey placeholder');
      await input.setInputFiles(tmp);
      await page.waitForTimeout(500);
      try { fs.unlinkSync(tmp); } catch (e) {}
    } catch (e) {}
  }

  /** 签名：在 canvas 上画一笔 */
  async _signCanvas(page, seq) {
    try {
      const sec = page.locator('section.question').filter({ has: page.locator('.question-seq b', { hasText: new RegExp(`^0?${seq}$`) }) }).first();
      const canvas = sec.locator('canvas#sign').first();
      if ((await canvas.count()) === 0) return;
      const box = await canvas.boundingBox();
      if (!box) return;
      const x0 = box.x + box.width * 0.2, y0 = box.y + box.height * 0.5;
      await page.mouse.move(x0, y0);
      await page.mouse.down();
      await page.mouse.move(x0 + box.width * 0.6, y0 - 20, { steps: 12 });
      await page.mouse.move(x0 + box.width * 0.6, y0 + 20, { steps: 12 });
      await page.mouse.up();
      await page.waitForTimeout(400);
    } catch (e) {}
  }

  /** 多级联动：展开选第一项 */
  async _fillCascader(page, seq) {
    try {
      const opened = await page.evaluate((seq) => {
        const clean = (el) => { if (el == null) return ''; const t = el.innerText != null ? el.innerText : el.textContent; return String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); };
        const pad = (n) => (String(n).length < 2 ? '0' + n : String(n));
        const sec = [...document.querySelectorAll('section.question')].find((s) => { const b = clean(s.querySelector('.question-seq b')); return b === String(seq) || b === pad(seq); });
        if (!sec) return false;
        const inp = sec.querySelector('input.t-input__inner');
        if (!inp) return false;
        inp.click();
        return true;
      }, seq);
      if (!opened) return;
      await page.waitForTimeout(500);
      // 本题专属浮层：chained-selects-popup-q-{seq}-{rand}
      const popup = page.locator(`[class*="chained-selects-popup-q-${seq}-"]`).first();
      if ((await popup.count()) === 0) { await page.keyboard.press('Escape'); return; }
      try { await popup.waitFor({ state: 'visible', timeout: 4000 }); } catch (e) {}
      // 逐级点第一个选项，直到叶子（无 t-cascader__item--with-icon）
      for (let level = 0; level < 6; level++) {
        const menu = popup.locator('.t-cascader__menu').last();
        const items = menu.locator('.t-cascader__item');
        const cnt = await items.count();
        if (cnt === 0) break;
        const first = items.first();
        const isLeaf = await first.evaluate((el) => !/t-cascader__item--with-icon/.test(el.className || '')).catch(() => true);
        await first.click({ timeout: 4000 });
        await page.waitForTimeout(450);
        if (isLeaf) break;
      }
      await page.waitForTimeout(300);
      await page.keyboard.press('Escape');
    } catch (e) {}
  }

  /** 定位题：点开地图 → 等反查结果卡片 → 点击确认（需授权 geolocation） */
  async _fillAddress(page, seq) {
    try {
      await this.closeDialogs(page);
      const ok = await page.evaluate((seq) => {
        const clean = (el) => { if (el == null) return ''; const t = el.innerText != null ? el.innerText : el.textContent; return String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); };
        const pad = (n) => (String(n).length < 2 ? '0' + n : String(n));
        const sec = [...document.querySelectorAll('section.question')].find((s) => { const b = clean(s.querySelector('.question-seq b')); return b === String(seq) || b === pad(seq); });
        if (!sec) return false;
        const card = sec.querySelector('.location-card, [class*="location"]');
        if (card) card.click();
        return !!card;
      }, seq);
      if (!ok) return;
      await page.waitForTimeout(500);
      const result = page.locator('.map-locate-search-container .location-card').first();
      try { await result.waitFor({ state: 'visible', timeout: 7000 }); } catch (e) {}
      if ((await result.count()) > 0) {
        try { await result.click({ timeout: 4000 }); } catch (e) {}
        await page.waitForTimeout(600);
      }
      await this.closeDialogs(page);
    } catch (e) {}
  }

  /** 统一填写入口：有答案精确填，无答案填默认。 */
  async fillQuestion(page, q, value) {
    await this.closeDialogs(page);
    const empty = value === undefined || value === null || value === '';
    if (q.subType === 'signature') { await this._signCanvas(page, q.seq); return; }
    if (q.subType === 'upload') { await this._uploadFile(page, q.seq); return; }
    if (q.subType === 'chained_selects') { if (empty) await this._fillCascader(page, q.seq); return; }
    if (q.type === 'special') { await this.prefillQuestion(page, q); return; }
    if (empty) { await this.prefillQuestion(page, q); return; }
    if (q.type === 'text') { await this.fillText(page, q.seq, String(value)); return; }
    if (q.type === 'number') {
      await page.evaluate(({ seq, value }) => {
        const clean = (el) => { if (el == null) return ''; const t = el.innerText != null ? el.innerText : el.textContent; return String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); };
        const pad = (n) => (String(n).length < 2 ? '0' + n : String(n));
        const sec = [...document.querySelectorAll('section.question')].find((s) => { const b = clean(s.querySelector('.question-seq b')); return b === String(seq) || b === pad(seq); });
        if (!sec) return;
        const setVal = (inp, v) => {
          const proto = inp.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
          if (setter) { setter.call(inp, v); inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); }
        };
        const inputs = [...sec.querySelectorAll('input[type="number"]')];
        const v = String(value);
        for (const inp of inputs) setVal(inp, v);
      }, { seq: q.seq, value });
      return;
    }
    // 一维选择
    if (Array.isArray(value)) {
      await this.pickOptionsDistinct(page, q.seq, value.map(String));
    } else {
      await this.pickOption(page, q.seq, String(value), false);
    }
  }

  /** 读取某题当前已选中的选项文本（与 readQuestions 的判定保持一致） */
  async _pickedTexts(page, q) {
    return await page.evaluate(({ seq }) => {
      const clean = (el) => { if (el == null) return ''; if (typeof el === 'string') return el.replace(/\s+/g, ' ').trim(); const t = el.innerText != null ? el.innerText : el.textContent; return String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); };
      const pad = (n) => { const s = String(n); return s.length < 2 ? '0' + s : s; };
      const sec = [...document.querySelectorAll('section.question')].find((s) => { const b = clean(s.querySelector('.question-seq b')); return b === String(seq) || b === pad(seq); });
      if (!sec) return [];
      const inputOf = (lab) => { let inp = lab.querySelector('input'); if (!inp && lab.getAttribute && lab.getAttribute('for')) inp = document.getElementById(lab.getAttribute('for')); if (!inp && lab.previousElementSibling && /^INPUT$/i.test(lab.previousElementSibling.tagName)) inp = lab.previousElementSibling; return inp; };
      const isChecked = (el) => {
        const inp = inputOf(el);
        if (inp) return !!inp.checked;
        let n = el;
        for (let k = 0; k < 3 && n && n !== sec; k++) { if (/(^|\s)(is-checked|checked|active|selected)(\s|$)/.test(n.className || '')) return true; n = n.parentElement; }
        return false;
      };
      const optTextOf = (lab) => {
        const inp = inputOf(lab);
        const visible = clean(lab.querySelector('.pe-line') || lab.querySelector('.checkbtn-txt') || lab);
        if (visible) return visible;
        return clean(lab.getAttribute && lab.getAttribute('aria-label')) ||
          clean(lab.getAttribute && lab.getAttribute('aria')) ||
          clean(inp && inp.value) ||
          clean(inp && inp.getAttribute && inp.getAttribute('val')) ||
          '';
      };
      const cls = sec.className || '';
      if (/question-type-select/.test(cls)) {
        const inp = sec.querySelector('input.t-input__inner, .t-input input');
        const t = clean(inp && (inp.value || inp.getAttribute('title')));
        return t ? [t] : [];
      }
      const scaleLabels = [...sec.querySelectorAll('label.checkbtn-label')];
      if (scaleLabels.length) return scaleLabels.filter(isChecked).map(optTextOf).filter(Boolean);
      const labels = [...sec.querySelectorAll('label.checkbox-cell')];
      if (labels.length) return labels.filter(isChecked).map(optTextOf).filter(Boolean);
      return [...sec.querySelectorAll('.image-vote--item')].filter(isChecked).map((it) => clean(it.querySelector('.pe-line') || it)).filter(Boolean);
    }, { seq: q.seq });
  }

  /** 校验：返回 missing 描述数组 */
  async verifyQuestion(page, q, value) {
    if (value === undefined || value === null || value === '') return [];
    if (q.type === 'text') {
      const val = (await this.readTextValue(page, q.seq)) || '';
      if (val !== String(value)) return [`第${q.seq}题(填空)期望[${value}] 实际[${val || '空'}]`];
      return [];
    }
    if (q.type === 'radio' || q.type === 'checkbox' || q.type === 'select') {
      const picked = await this._pickedTexts(page, q);
      const ok = Array.isArray(value) ? value.every((t) => picked.includes(t)) : picked.includes(String(value));
      if (!ok) return [`第${q.seq}题期望[${Array.isArray(value) ? value.join('、') : value}] 实际[${picked.join('、') || '未选'}]`];
    }
    return [];
  }

  async waitForQuestions(page) {
    await page.locator('section.question').first().waitFor({ state: 'visible', timeout: 20000 });
  }

  async dismissDialog(page) {
    const restart = page.getByRole('button', { name: '重新填写' });
    if ((await restart.count()) > 0) {
      await restart.first().click();
      await page.waitForTimeout(1000);
      return true;
    }
    return false;
  }

  async firstSeq(page) {
    return page.evaluate(() => {
      const b = document.querySelector('section.question .question-seq b');
      return b ? b.textContent.trim() : null;
    });
  }

  async waitForPageChange(page, prevSeq) {
    await page.waitForFunction((prev) => {
      const b = document.querySelector('section.question .question-seq b');
      return b && b.textContent.trim() !== prev;
    }, prevSeq, { timeout: 15000 });
  }
}

module.exports = WjqqAdapter;