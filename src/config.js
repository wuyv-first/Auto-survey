'use strict';

const fs = require('fs');
const {
  generateWeighted,
  generateQuota,
  buildChoiceSets,
  normalizeDist,
  isTextEntry,
} = require('./engine/answerGenerator');
const AiTextGenerator = require('./engine/aiTextGenerator');

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

/**
 * 生成选择题答案集（不包含填空）。
 * - random 模式：dist 中配置的题按权重；未配置的题从 questionsMeta 识别到的选项均匀随机。
 * - quota  模式：target/current 精确配额；未在 target 中的选择题同样自动随机。
 * @param {Object} cfg
 * @param {Array} questionsMeta  扫描得到的全卷题目 [{seq,type,title,options}]
 */
function buildAnswerSets(cfg, questionsMeta = []) {
  const multi = new Set((cfg.multi || []).map(Number));
  for (const q of questionsMeta || []) if (q && q.type === 'checkbox') multi.add(Number(q.seq));
  const count = Number(cfg.count) || 1;
  let sets;
  if (cfg.mode === 'quota') {
    if (!cfg.quota || !cfg.quota.target) throw new Error('quota 模式需要配置 quota.target');
    sets = generateQuota(cfg.quota.target, cfg.quota.current || {}, multi, count);
    const quotaSeqs = new Set(Object.keys(cfg.quota.target).map(Number));
    const extra = buildChoiceSets({}, multi, count, questionsMeta);
    for (let i = 0; i < count; i++) {
      for (const s of Object.keys(extra[i])) {
        const seq = Number(s);
        if (!quotaSeqs.has(seq)) sets[i][seq] = extra[i][seq];
      }
    }
  } else {
    sets = buildChoiceSets(cfg.dist, multi, count, questionsMeta);
  }
  return sets;
}

/**
 * 准备填空答案：无填空题时直接返回空行（不调用 AI）。
 * 每题策略：
 *   - dist 中 {type:'text', text:'固定值'}  → 全部填固定值
 *   - dist 中 {type:'text', options:[...]}   → 从选项池随机（不调 AI）
 *   - 其余 → 用题干（或自定义 prompt）批量调 AI 生成
 * @returns {Array}  length=count，每行 { seq: value }
 */
async function prepareTextAnswers(cfg, questionsMeta = [], count, ai) {
  const d = normalizeDist(cfg.dist || {});
  const metaMap = {};
  for (const q of questionsMeta || []) metaMap[q.seq] = q;

  const textSeqs = new Set();
  for (const q of questionsMeta || []) if (q.type === 'text') textSeqs.add(q.seq);
  for (const s of Object.keys(d)) if (isTextEntry(d[s])) textSeqs.add(Number(s));

  const rows = Array.from({ length: count }, () => ({}));
  const aiQuestions = [];

  for (const seq of textSeqs) {
    const entry = isTextEntry(d[seq]) ? d[seq] : null;
    const meta = metaMap[seq];
    if (entry && entry.text != null && entry.text !== '') {
      for (const r of rows) r[seq] = entry.text;
      continue;
    }
    if (entry && Array.isArray(entry.options) && entry.options.length) {
      for (const r of rows) r[seq] = entry.options[Math.floor(Math.random() * entry.options.length)];
      continue;
    }
    aiQuestions.push({
      seq,
      title: (meta && meta.title) || `第${seq}题`,
      prompt: entry && entry.prompt,
      maxLen: entry && entry.maxLen,
    });
  }

  if (aiQuestions.length === 0) return rows; // 无填空 → 不调用 AI

  const generator = ai instanceof AiTextGenerator ? ai : new AiTextGenerator(cfg.ai || {});

  // 未配置 AI Key：不调用接口，用合理占位符填充（保证流程不中断）
  if (!generator.enabled()) {
    for (const q of aiQuestions) {
      const meta = metaMap[q.seq] || {};
      const sub = (meta.subType || '') + ' ' + (q.title || '');
      let v = '自动填写';
      if (/phone|手机|电话/.test(sub)) v = '13800138000';
      else if (/email|邮箱|@/.test(sub)) v = 'auto@example.com';
      else if (/身份证|idcard/.test(sub)) v = '110101199001011234';
      else if (/姓名|名字|name/.test(sub)) v = '张三';
      else if (/微信|qq|QQ|微信号/.test(sub)) v = 'auto_user_001';
      for (const r of rows) r[q.seq] = v;
    }
    return rows;
  }

  const generated = await generator.generate(aiQuestions, count);
  for (let i = 0; i < count; i++) {
    Object.assign(rows[i], generated[i] || {});
  }
  return rows;
}

/**
 * 合并选择题与填空答案
 */
function mergeTextIntoSets(answerSets, textRows) {
  for (let i = 0; i < answerSets.length; i++) {
    Object.assign(answerSets[i], textRows[i] || {});
  }
  return answerSets;
}

function loadConfig(input) {
  let cfg;
  if (typeof input === 'string') {
    cfg = readJson(input);
  } else if (input && typeof input === 'object') {
    cfg = JSON.parse(JSON.stringify(input));
  } else {
    throw new Error('需要配置文件路径或配置对象');
  }
  cfg.mode = cfg.mode || 'random';
  cfg.submit = cfg.submit !== false;
  cfg.adapter = cfg.adapter || 'auto';
  cfg.multi = (cfg.multi || []).map(Number);
  cfg.ai = cfg.ai || {};
  return cfg;
}

module.exports = { loadConfig, buildAnswerSets, prepareTextAnswers, mergeTextIntoSets, readJson };