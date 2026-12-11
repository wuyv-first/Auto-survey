'use strict';

const WjqqAdapter = require('./wjqq');
const WenjuanxingAdapter = require('./wenjuanxing');
const JinshujuAdapter = require('./jinshuju');
const GenericAdapter = require('./base');

const ADAPTERS = [WjqqAdapter, WenjuanxingAdapter, JinshujuAdapter, GenericAdapter];

async function detectAdapter(page) {
  for (const A of ADAPTERS) {
    try {
      if (await A.detect(page)) {
        return new A();
      }
    } catch (e) {}
  }
  return new GenericAdapter();
}

function listPlatforms() {
  return ADAPTERS.map((A) => A.platformName);
}

function getAdapterByName(name) {
  const A = ADAPTERS.find((x) => x.platformName === name);
  return A ? new A() : null;
}

module.exports = { detectAdapter, listPlatforms, getAdapterByName, ADAPTERS };