'use strict';

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function weightedPick(arr) {
  const total = arr.reduce((s, x) => s + (x.w || 0), 0);
  let r = Math.random() * total;
  for (const x of arr) {
    r -= x.w || 0;
    if (r <= 0) return x.text;
  }
  return arr[arr.length - 1].text;
}

function normalizeDist(dist) {
  const out = {};
  for (const k of Object.keys(dist)) {
    const seq = Number(k);
    const entry = dist[k];
    if (entry == null) continue;
    if (entry && !Array.isArray(entry) && typeof entry === 'object') {
      if (entry.type === 'text') {
        out[seq] = { type: 'text', prompt: entry.prompt, text: entry.text, options: entry.options, maxLen: entry.maxLen };
        continue;
      }
      const vals = Object.values(entry);
      if (vals.length && vals.every((v) => typeof v === 'number')) {
        out[seq] = Object.entries(entry).map(([text, w]) => ({ text, w }));
        continue;
      }
    }
    const arr = Array.isArray(entry) ? entry : [entry];
    out[seq] = arr.map((o) => (typeof o === 'string' ? { text: o, w: 1 } : { text: o.text, w: o.w == null ? 1 : o.w }));
  }
  return out;
}

function isTextEntry(v) {
  return v && typeof v === 'object' && !Array.isArray(v) && v.type === 'text';
}

/**
 * 选择题答案集生成：dist 中已配置的题按权重采样；
 * 未配置的题（题目不确定时）从 questionsMeta 识别到的选项里均匀随机。
 * @param {Object} dist  原始 dist（可为空 {}）
 * @param {Set<number>} multi
 * @param {number} n
 * @param {Array} questionsMeta  [{seq,type,title,options:[{text}]}]  扫描得到的全卷题目
 */
function buildChoiceSets(dist, multi, n, questionsMeta = []) {
  const d = normalizeDist(dist || {});
  const metaMap = {};
  for (const q of questionsMeta || []) metaMap[q.seq] = q;

  const covered = new Set(Object.keys(d).map(Number));
  for (const q of questionsMeta || []) {
    if (q.type !== 'text' && !covered.has(q.seq) && q.options && q.options.length) {
      d[q.seq] = q.options.map((o) => ({ text: o.text, w: 1 }));
    }
  }

  const choiceSeqs = Object.keys(d).map(Number).filter((s) => !isTextEntry(d[s]));
  const sets = [];
  for (let i = 0; i < n; i++) {
    const a = {};
    for (const seq of choiceSeqs) {
      if (multi.has(seq)) {
        const picked = d[seq].filter((o) => Math.random() < o.w).map((o) => o.text);
        a[seq] = picked.length ? picked : [d[seq].reduce((m, o) => (o.w > m.w ? o : m)).text];
      } else {
        a[seq] = weightedPick(d[seq]);
      }
    }
    sets.push(a);
  }
  return sets;
}

/**
 * 随机权重模式：每份独立按权重采样
 * @param {Object} dist  { seq: [{text, w}] }
 * @param {Set<number>} multi  多选题号集合
 * @param {number} n  生成份数
 */
function generateWeighted(dist, multi, n) {
  const d = normalizeDist(dist);
  const sets = [];
  for (let i = 0; i < n; i++) {
    const a = {};
    for (const seq of Object.keys(d).map(Number)) {
      if (multi.has(seq)) {
        const picked = d[seq].filter((o) => Math.random() < o.w).map((o) => o.text);
        a[seq] = picked.length ? picked : [d[seq].reduce((m, o) => (o.w > m.w ? o : m)).text];
      } else {
        a[seq] = weightedPick(d[seq]);
      }
    }
    sets.push(a);
  }
  return sets;
}

/**
 * 配额精确补填：生成 n 份答案，使每题每选项的总票数恰好等于 target - current
 * @param {Object} target   { seq: { opt: count } }  196 份目标票数
 * @param {Object} current  { seq: { opt: count } }  当前已有票数
 * @param {Set<number>} multi
 * @param {number} n  本批要生成的份数
 */
function generateQuota(target, current, multi, n) {
  const remain = {};
  for (const seqStr of Object.keys(target)) {
    const seq = Number(seqStr);
    remain[seq] = {};
    for (const opt of Object.keys(target[seq])) {
      const need = target[seq][opt] - ((current[seq] && current[seq][opt]) || 0);
      if (need < 0) {
        throw new Error(`题${seq} 选项「${opt}」已超标：当前 ${current[seq][opt]} > 目标 ${target[seq][opt]}`);
      }
      remain[seq][opt] = need;
    }
  }

  const sets = Array.from({ length: n }, () => ({}));
  for (const seq of Object.keys(remain).map(Number)) {
    const pool = [];
    for (const [opt, cnt] of Object.entries(remain[seq])) {
      for (let k = 0; k < cnt; k++) pool.push(opt);
    }
    shuffle(pool);
    if (multi.has(seq)) {
      const slots = Array.from({ length: n }, () => new Set());
      for (let i = 0; i < pool.length; i++) {
        const base = i % n;
        let placed = false;
        for (let off = 0; off < n; off++) {
          const slot = (base + off) % n;
          if (!slots[slot].has(pool[i])) {
            slots[slot].add(pool[i]);
            placed = true;
            break;
          }
        }
        if (!placed) throw new Error(`题${seq} 配额分配失败`);
      }
      for (let i = 0; i < n; i++) sets[i][seq] = [...slots[i]];
    } else {
      if (pool.length !== n) {
        throw new Error(`题${seq} 单选配额合计 ${pool.length} ≠ ${n}`);
      }
      for (let i = 0; i < n; i++) sets[i][seq] = pool[i];
    }
  }

  for (const seq of multi) {
    for (let i = 0; i < n; i++) {
      if (!sets[i][seq] || sets[i][seq].length === 0) {
        const top = Object.entries(remain[seq]).sort((a, b) => b[1] - a[1])[0][0];
        sets[i][seq] = [top];
      }
    }
  }

  for (const seq of Object.keys(remain).map(Number)) {
    const cnt = {};
    for (let i = 0; i < n; i++) {
      const v = sets[i][seq];
      const arr = Array.isArray(v) ? v : [v];
      for (const o of arr) cnt[o] = (cnt[o] || 0) + 1;
    }
    for (const [opt, need] of Object.entries(remain[seq])) {
      if ((cnt[opt] || 0) !== need) {
        throw new Error(`题${seq} 选项「${opt}」配额不符：生成 ${cnt[opt] || 0} ≠ 需要 ${need}`);
      }
    }
  }
  return sets;
}

function tally(sets, skipSeqs = new Set()) {
  const counts = {};
  for (const a of sets) {
    for (const s of Object.keys(a)) {
      const seq = Number(s);
      if (skipSeqs.has(seq)) continue;
      counts[seq] = counts[seq] || {};
      const v = a[seq];
      const arr = Array.isArray(v) ? v : [v];
      for (const t of arr) counts[seq][t] = (counts[seq][t] || 0) + 1;
    }
  }
  return counts;
}

module.exports = { generateWeighted, generateQuota, tally, shuffle, weightedPick, normalizeDist, buildChoiceSets, isTextEntry };