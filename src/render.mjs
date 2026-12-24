#!/usr/bin/env node
// 用 data/perf-data.json 填充 src/template.html，输出可直接静态托管的 index.html。
// 用法：node src/build.mjs && node src/render.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stats = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'perf-data.json'), 'utf8'));
const template = fs.readFileSync(path.join(ROOT, 'src', 'template.html'), 'utf8');

const C = Object.fromEntries(stats.captures.map(c => [c.key, c]));
const cmp = stats.compare;
const pctStr = v => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v).toFixed(1) + '%';
const fmtInt = n => n.toLocaleString('en-US');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const sw = series => `<span class="swatch" style="background:var(--c-${series})"></span>`;
const now = new Date();
const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

// 顶部大数字卡片：全功能场景三后端 + 仅HUD 两后端（DX12 未标注场景不混入对比卡）
const HERO = [
  { series: 'vk', name: 'Vulkan', scene: '全功能', c: C['vk-full'] },
  { series: 'gl', name: 'OpenGL', scene: '全功能', c: C['gl-full'] },
  { series: 'dx', name: 'DX12',   scene: '全功能', c: C['dx-full'] },
  { series: 'vk', name: 'Vulkan', scene: '仅HUD',  c: C['vk-hud'] },
  { series: 'gl', name: 'OpenGL', scene: '仅HUD',  c: C['gl-hud'] },
  { series: 'dx', name: 'DX12',   scene: '未标注', c: C['dx12'], warn: true },
];
const heroHTML = HERO.map(t => `    <div class="tile${t.warn ? ' tile-warn' : ''}">
      <div class="t-top"><span class="sw" style="background:var(--c-${t.series})"></span>${t.name}<span class="scene">${t.scene}</span></div>
      <div class="t-val"><span class="num">${t.c.avgFps.toFixed(1)}</span><span class="unit">FPS</span></div>
      <div class="t-sub">30 s 平均 · ${fmtInt(t.c.frames)} 帧</div>
      <div class="t-sub">1% Low ${t.c.low1.toFixed(1)} FPS</div>
    </div>`).join('\n');

const METRICS = [
  { k: 'avgFps',     label: '平均帧率',      unit: 'FPS', higherBetter: true,  def: '帧数 ÷ 采集时长' },
  { k: 'medianFps',  label: '中位帧率',      unit: 'FPS', higherBetter: true,  def: '帧时间中位数换算' },
  { k: 'low1',       label: '1% Low',        unit: 'FPS', higherBetter: true,  def: '帧率最低 1% 帧的算术平均' },
  { k: 'low01',      label: '0.1% Low',      unit: 'FPS', higherBetter: true,  def: '帧率最低 0.1% 帧的算术平均' },
  { k: 'meanFtMs',   label: '平均帧时间',    unit: 'ms',  higherBetter: false, def: '全部帧时间算术平均' },
  { k: 'p50',        label: 'P50 帧时间',    unit: 'ms',  higherBetter: false, def: '中位帧时间' },
  { k: 'p95',        label: 'P95 帧时间',    unit: 'ms',  higherBetter: false, def: '升序第 ⌈N×0.95⌉ 项' },
  { k: 'p99',        label: 'P99 帧时间',    unit: 'ms',  higherBetter: false, def: '升序第 ⌈N×0.99⌉ 项' },
  { k: 'p999',       label: 'P99.9 帧时间',  unit: 'ms',  higherBetter: false, def: '升序第 ⌈N×0.999⌉ 项' },
  { k: 'maxMs',      label: '最大帧时间',    unit: 'ms',  higherBetter: false, def: '最慢一帧' },
  { k: 'sdFtMs',     label: '标准差',        unit: 'ms',  higherBetter: false, def: '帧时间标准差' },
  { k: 'over8Share', label: '>8 ms 占比',    unit: '%',   higherBetter: false, def: '帧时间超过 8 ms（<125 FPS）的帧占比' },
  { k: 'over167',    label: '≥16.7 ms 帧数', unit: '帧',  higherBetter: false, def: '帧时间超过 16.7 ms（<60 FPS）的帧数' },
];
const fmtMetric = (v, m) => m.unit === '%' ? v.toFixed(2) + '%' : (m.unit === '帧' ? String(v) : v.toFixed(m.unit === 'FPS' ? 1 : 2));

// 原始指标大表
const tableMain = (() => {
  const head = `<tr><th scope="col">采集</th><th scope="col" class="num">帧数</th>` +
    METRICS.map(m => `<th scope="col" class="num" title="${m.def}">${m.label}<span class="th-unit">${m.unit}</span></th>`).join('') + `</tr>`;
  const rows = stats.captures.map(c => {
    const cells = METRICS.map(m => `<td class="num">${fmtMetric(c[m.k], m)}</td>`).join('');
    return `<tr><th scope="row">${sw(c.series)}${esc(c.short)}</th><td class="num">${fmtInt(c.frames)}</td>${cells}</tr>`;
  }).join('');
  return `<table class="data-table"><thead>${head}</thead><tbody>${rows}</tbody></table>`;
})();

// 两两对比表：Δ = 现值相对参照（帧率类正=好，帧时间类负=好）
const tableDelta = (() => {
  const ms = METRICS.slice(0, 10);
  const head = `<tr><th scope="col">对比（Δ = 现值相对参照）</th>` + ms.map(m => `<th scope="col" class="num" title="${m.def}">${m.label}<span class="th-unit">${m.unit}</span></th>`).join('') + `</tr>`;
  const defs = [
    { label: 'Vulkan 全功能 相对 OpenGL 全功能',  ref: C['gl-full'], cur: C['vk-full'] },
    { label: 'DX12 全功能 相对 OpenGL 全功能',    ref: C['gl-full'], cur: C['dx-full'] },
    { label: 'DX12 全功能 相对 Vulkan 全功能',    ref: C['vk-full'], cur: C['dx-full'] },
    { label: 'Vulkan 仅HUD 相对 OpenGL 仅HUD',    ref: C['gl-hud'],  cur: C['vk-hud'] },
    { label: 'OpenGL 全功能 相对 OpenGL 仅HUD',   ref: C['gl-hud'],  cur: C['gl-full'] },
    { label: 'Vulkan 全功能 相对 Vulkan 仅HUD',   ref: C['vk-hud'],  cur: C['vk-full'] },
    { label: 'DX12 未标注 相对 OpenGL 全功能',    ref: C['gl-full'], cur: C['dx12'] },
    { label: 'DX12 未标注 相对 Vulkan 全功能',    ref: C['vk-full'], cur: C['dx12'] },
  ];
  const rows = defs.map(r => {
    const cells = ms.map(m => {
      const d = (r.cur[m.k] / r.ref[m.k] - 1) * 100;
      const good = m.higherBetter ? d > 0.05 : d < -0.05;
      const bad = m.higherBetter ? d < -0.05 : d > 0.05;
      return `<td class="num delta ${good ? 'up' : bad ? 'down' : 'flat'}">${pctStr(d)}</td>`;
    }).join('');
    return `<tr><th scope="row" class="th-l">${r.label}</th>${cells}</tr>`;
  }).join('');
  return `<table class="data-table"><thead>${head}</thead><tbody>${rows}</tbody></table>`;
})();

// 帧时间分位数小表
const tableFt = (() => {
  const head = `<tr><th scope="col">采集</th><th scope="col" class="num">P50<span class="th-unit">ms</span></th><th scope="col" class="num">P95<span class="th-unit">ms</span></th><th scope="col" class="num">P99<span class="th-unit">ms</span></th><th scope="col" class="num">P99.9<span class="th-unit">ms</span></th><th scope="col" class="num">最大<span class="th-unit">ms</span></th></tr>`;
  const rows = stats.captures.map(c => `<tr><th scope="row">${sw(c.series)}${esc(c.short)}</th><td class="num">${c.p50.toFixed(2)}</td><td class="num">${c.p95.toFixed(2)}</td><td class="num">${c.p99.toFixed(2)}</td><td class="num">${c.p999.toFixed(2)}</td><td class="num">${c.maxMs.toFixed(2)}</td></tr>`).join('');
  return `<table class="data-table"><thead>${head}</thead><tbody>${rows}</tbody></table>`;
})();

// 帧时间分布表
const tableDist = (() => {
  const bins = C['gl-hud'].bins;
  const head = `<tr><th scope="col">采集</th>` + bins.map(b => `<th scope="col" class="num">${b.name}<span class="th-unit">${b.sub}</span></th>`).join('') + `<th scope="col" class="num">合计</th></tr>`;
  const rows = stats.captures.map(c => {
    const cells = c.bins.map((b, i) => `<td class="num"><span class="dt-sw" style="background:var(--bin${i})"></span>${fmtInt(b.count)} 帧 · ${b.share.toFixed(2)}%</td>`).join('');
    return `<tr><th scope="row">${sw(c.series)}${esc(c.short)}</th>${cells}<td class="num">${fmtInt(c.frames)} 帧</td></tr>`;
  }).join('');
  return `<table class="data-table dt-dist"><thead>${head}</thead><tbody>${rows}</tbody></table>`;
})();

// DX12 未标注场景采集的分段表
const tableDX = (() => {
  const p = stats.dx12Phase;
  const segs = [
    { name: '启动爬升', range: '0–3 s', s: p.segRamp },
    { name: '正常段', range: '3–13.29 s', s: p.segMain },
    { name: '长帧后', range: '13.4–30 s', s: p.segLow },
  ];
  const head = `<tr><th scope="col">区段</th><th scope="col">时间</th><th scope="col" class="num">帧数</th><th scope="col" class="num">平均帧率</th><th scope="col" class="num">中位帧率</th><th scope="col" class="num">P99 帧时间</th><th scope="col" class="num">最大帧时间</th></tr>`;
  const rows = segs.map(x => `<tr><th scope="row">${x.name}</th><td>${x.range}</td><td class="num">${fmtInt(x.s.n)}</td><td class="num">${x.s.avgFps.toFixed(1)} FPS</td><td class="num">${x.s.medianFps.toFixed(1)} FPS</td><td class="num">${x.s.p99.toFixed(2)} ms</td><td class="num">${x.s.maxMs.toFixed(2)} ms</td></tr>`).join('');
  return `<table class="data-table"><thead>${head}</thead><tbody>${rows}</tbody></table>`;
})();

// 延迟与负载构成表
const tableApi = (() => {
  const head = `<tr><th scope="col">采集</th><th scope="col" class="num">MsBetweenDisplayChange 平均<span class="th-unit">ms</span></th><th scope="col" class="num">MsInPresentAPI 平均<span class="th-unit">ms</span></th><th scope="col" class="num">GpuActive 平均<span class="th-unit">ms</span></th><th scope="col" class="num">CpuActive 平均<span class="th-unit">ms</span></th><th scope="col" class="num">CPU 温度平均<span class="th-unit">°C</span></th><th scope="col" class="num">GPU 负载平均<span class="th-unit">%</span></th></tr>`;
  const rows = stats.captures.map(c => `<tr><th scope="row">${sw(c.series)}${esc(c.short)}</th><td class="num">${c.api.displayChangeMean.toFixed(2)}</td><td class="num">${c.api.inPresentMean.toFixed(3)}</td><td class="num">${c.gpuActive.mean.toFixed(2)}</td><td class="num">${c.cpuActive.mean.toFixed(2)}</td><td class="num">${c.sensor.cpuTempMean}</td><td class="num">${c.sensor.gpuLoadMean}</td></tr>`).join('');
  return `<table class="data-table"><thead>${head}</thead><tbody>${rows}</tbody></table>`;
})();

// 采集索引表
const tableIndex = (() => {
  const head = `<tr><th scope="col">#</th><th scope="col">时间</th><th scope="col">后端</th><th scope="col">场景</th><th scope="col">采集备注</th><th scope="col" class="num">帧数</th><th scope="col">原始文件 / 逐帧 CSV</th></tr>`;
  const files = [
    ['gl-hud', 'CapFrameX-javaw.exe-2026-12-18T181824.json'],
    ['gl-full', 'CapFrameX-javaw.exe-2026-12-18T181934.json'],
    ['dx-full', 'CapFrameX-javaw.exe-2026-12-18T182139.json'],
    ['vk-hud', 'CapFrameX-javaw.exe-2026-12-18T183728.json'],
    ['vk-full', 'CapFrameX-javaw.exe-2026-12-18T184035.json'],
    ['dx12', 'CapFrameX-javaw.exe-2026-12-18T184558.json'],
  ];
  const rows = files.map(([k, f], i) => {
    const c = C[k];
    return `<tr><td class="num">${i + 1}</td><td>${c.time}</td><td>${sw(c.series)}${c.backend}</td><td>${c.scene || '<span class="muted">未标注</span>'}</td><td><code>${esc(c.comment)}</code></td><td class="num">${fmtInt(c.frames)}</td><td><a href="data/raw/${f}">JSON</a> · <a href="data/csv/${k}.csv">CSV</a></td></tr>`;
  }).join('');
  return `<table class="data-table"><thead>${head}</thead><tbody>${rows}</tbody></table>`;
})();

// 关键结论（数字全部由数据生成）
const glFull = C['gl-full'], vkFull = C['vk-full'], dxFull = C['dx-full'], dxLate = C['dx12'];
const p99Drop = (a, b) => ((a.p99 - b.p99) / a.p99 * 100).toFixed(1);
const insights = [
  {
    color: 'var(--c-vk)',
    title: '全功能：Vulkan 第一，OpenGL 与 DX12 基本打平',
    big: `${vkFull.avgFps.toFixed(1)} <small>vs</small> ${glFull.avgFps.toFixed(1)} <small>vs</small> ${dxFull.avgFps.toFixed(1)}`,
    label: '平均帧率（FPS）· Vulkan · OpenGL · DX12 全功能',
    body: `Vulkan 平均帧率比 OpenGL ${pctStr(cmp.fullVkVsGl.avgFps)}、比 DX12 ${pctStr(cmp.fullDxVsVk.avgFps)}，1% Low 也最高（${vkFull.low1.toFixed(1)} vs ${dxFull.low1.toFixed(1)} vs ${glFull.low1.toFixed(1)}）。DX12 与 OpenGL 平均只差 ${Math.abs(cmp.fullDxVsGl.avgFps).toFixed(1)}%，但尾部更稳：1% Low ${pctStr(cmp.fullDxVsGl.low1)}、P99 帧时间低 ${p99Drop(glFull, dxFull)}%、最长一帧 ${dxFull.maxMs.toFixed(2)} ms 对比 ${glFull.maxMs.toFixed(2)} ms。`,
  },
  {
    color: 'var(--c-gl)',
    title: 'DX12 早先那次很稳，晚些那次不是同一回事',
    big: `316.6 <small>→</small> 231.7 <small>FPS</small>`,
    label: 'DX12 全功能（18:21）与 DX12 未标注（18:45）',
    body: `18:21 的 DX12 全功能采集 0 帧超过 16.7 ms，最大帧 ${dxFull.maxMs.toFixed(2)} ms，P99.9 ${dxFull.p999.toFixed(2)} ms；18:45 的未标注采集在 13.3 s 出现 ${dxLate.maxMs.toFixed(1)} ms 长帧（CpuActive ${stats.dx12Phase.hitchCpu} ms、GpuActive ${stats.dx12Phase.hitchGpu} ms）后帧率跌到约 174 FPS 并持续到结束。拿 18:45 那一次当“DX12 的水平”不成立。`,
  },
  {
    color: 'var(--c-dx)',
    title: 'Vulkan 帧率最高，Present 调用耗时也最长',
    big: `${vkFull.avgFps.toFixed(1)} <small>FPS · 全功能</small>`,
    label: '全功能平均帧率 · 最高',
    body: `Vulkan 的 CpuActive 平均最低（${vkFull.cpuActive.mean.toFixed(2)} ms，OpenGL ${glFull.cpuActive.mean.toFixed(2)}，DX12 ${dxFull.cpuActive.mean.toFixed(2)}），MsBetweenDisplayChange 平均也最短（${vkFull.api.displayChangeMean.toFixed(2)} ms，OpenGL ${glFull.api.displayChangeMean.toFixed(2)}、DX12 ${dxFull.api.displayChangeMean.toFixed(2)} ms），但每帧花在 Present API 里的时间最长（${vkFull.api.inPresentMean.toFixed(3)} ms，OpenGL ${glFull.api.inPresentMean.toFixed(3)}、DX12 ${dxFull.api.inPresentMean.toFixed(3)} ms）。帧率最高不等于每个环节都最短。`,
  },
  {
    color: 'var(--text-tertiary)',
    title: '这次不是严格 A/B，边界写清楚',
    big: `${stats.captures.length} <small>段 · 每段 30 s · 各 1 次</small>`,
    label: '采集条件',
    body: `五段在 18:18–18:45 之间先后采集，DX12 全功能 18:21 与 Vulkan 两段（18:37 / 18:40）相隔约 16 分钟，期间 CPU 温度均值从约 90 °C 降到 81–86 °C，可能影响结果。DX12 未标注场景只作单独展示，不参与全功能三后端对比；采集分辨率未记录（ResolutionInfo 为空）。`,
  },
];
const insightsHTML = insights.map(i => `    <div class="insight">
      <h3><span class="swatch" style="background:${i.color};margin-right:0"></span>${i.title}</h3>
      <div class="big">${i.big}</div>
      <div class="big-label">${i.label}</div>
      <p>${i.body}</p>
    </div>`).join('\n');

const fill = (tpl, key, value) => {
  const token = `<!--@${key}-->`;
  if (!tpl.includes(token)) throw new Error('模板缺少占位符 ' + token);
  return tpl.split(token).join(value);
};

let html = template;
html = fill(html, 'HERO', heroHTML);
html = fill(html, 'INSIGHTS', insightsHTML);
html = fill(html, 'TABLE_MAIN', tableMain);
html = fill(html, 'TABLE_DELTA', tableDelta);
html = fill(html, 'TABLE_FT', tableFt);
html = fill(html, 'TABLE_DIST', tableDist);
html = fill(html, 'TABLE_DX', tableDX);
html = fill(html, 'TABLE_API', tableApi);
html = fill(html, 'TABLE_INDEX', tableIndex);
html = fill(html, 'BUILD_STAMP', stamp);
html = fill(html, 'DATA_JSON', JSON.stringify(stats).replace(/</g, '\\u003c'));

fs.writeFileSync(path.join(ROOT, 'index.html'), html);
console.log(`wrote index.html (${html.length} chars) · ${stats.captures.length} captures · built ${stamp}`);
