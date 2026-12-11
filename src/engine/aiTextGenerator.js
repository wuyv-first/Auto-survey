'use strict';

/**
 * AI 填空答案生成器：兼容 OpenAI 格式的 chat completion 接口
 * （OpenAI / DeepSeek / 通义千问 / Kimi / 本地 vLLM 等均可）。
 *
 * 仅当问卷中存在填空题且需要生成时才被调用；无填空时不会实例化、不发起任何请求。
 */
class AiTextGenerator {
  constructor(cfg = {}) {
    this.apiKey = cfg.apiKey || process.env.OPENAI_API_KEY || process.env.AI_API_KEY || '';
    this.baseURL = (cfg.baseURL || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
    this.model = cfg.model || process.env.OPENAI_MODEL || 'gpt-4o-mini';
    this.batchSize = cfg.batchSize || 20;
    this.timeout = cfg.timeout || 60000;
    this.maxRetries = cfg.maxRetries || 2;
    this.temperature = cfg.temperature ?? 0.9;
    this.systemPrompt = cfg.systemPrompt || '你是一位真实、自然的问卷填写者，正在用中文回答问卷的填空题。';
  }

  enabled() {
    return !!this.apiKey;
  }

  async _chat(messages) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeout);
    let lastErr;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const res = await fetch(`${this.baseURL}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify({
            model: this.model,
            temperature: this.temperature,
            messages,
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (!res.ok) {
          const txt = await res.text().catch(() => '');
          throw new Error(`AI 接口 ${res.status}: ${txt.slice(0, 200)}`);
        }
        const data = await res.json();
        return data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
      } catch (e) {
        lastErr = e;
        if (attempt < this.maxRetries) await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      }
    }
    clearTimeout(timer);
    throw lastErr || new Error('AI 调用失败');
  }

  /**
   * 从文本中提取 JSON 数组
   */
  _extractArray(text) {
    const start = text.indexOf('[');
    const end = text.lastIndexOf(']');
    if (start < 0 || end < 0 || end <= start) throw new Error('AI 返回内容无法解析为 JSON 数组');
    return JSON.parse(text.slice(start, end + 1));
  }

  /**
   * 批量生成填空答案
   * @param {Array} textQuestions  [{ seq, title, prompt?, maxLen? }]
   * @param {number} n  需要的份数
   * @returns {Array}  length=n，每个元素是 { seq: answer }
   */
  async generate(textQuestions, n) {
    if (!textQuestions || textQuestions.length === 0 || n <= 0) return [];
    if (!this.enabled()) throw new Error('检测到填空题但未配置 AI API Key（设置 ai.apiKey 或环境变量 OPENAI_API_KEY）');

    const out = [];
    let generated = 0;
    while (generated < n) {
      const chunk = Math.min(this.batchSize, n - generated);
      const list = textQuestions
        .map((q) => `${q.seq}. ${q.prompt || q.title || '(无题)'}`)
        .join('\n');
      const userMsg =
        `请模拟填写问卷，生成 ${chunk} 份不同、自然、口语化、互不雷同的中文填空答案。\n` +
        `填空题列表（题号: 题干/要求）：\n${list}\n\n` +
        `请严格返回一个 JSON 数组，长度为 ${chunk}，每个元素是对象，键为题号（字符串），值为对应的答案文本。` +
        `只返回 JSON 数组本身，不要任何解释、前后缀或 markdown 代码块。`;

      const content = await this._chat([
        { role: 'system', content: this.systemPrompt },
        { role: 'user', content: userMsg },
      ]);
      let arr;
      try {
        arr = this._extractArray(content);
      } catch (e) {
        throw new Error(`AI 返回解析失败：${e.message}\n原始内容：${content.slice(0, 300)}`);
      }
      if (!Array.isArray(arr) || arr.length === 0) throw new Error('AI 返回数组为空');

      for (const item of arr) {
        const row = {};
        for (const q of textQuestions) {
          const v = item[q.seq] ?? item[String(q.seq)];
          row[q.seq] = v == null ? '' : String(v).trim();
        }
        out.push(row);
        if (out.length >= n) break;
      }
      generated += arr.length;
    }
    return out.slice(0, n);
  }
}

module.exports = AiTextGenerator;