#!/usr/bin/env node
// 从 data/raw 的 CapFrameX 原始采集生成 data/perf-data.json 与 data/csv 逐帧 CSV。
// 只依赖 Node 内置模块，无第三方依赖。
// 用法：node src/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW_DIR = path.join(ROOT, 'data', 'raw');
const CSV_DIR = path.join(ROOT, 'data', 'csv');
const OUT_FILE = path.join(ROOT, 'data', 'perf-data.json');

// 采集清单（按采集时间排序）。scene 为 null 表示采集备注没有写明场景。
const CAPTURES = [
  { key: 'gl-hud',  file: 'CapFrameX-javaw.exe-2026-12-18T181824.json', series: 'gl', backend: 'OpenGL', scene: '仅HUD',  time: '18:18:24', shot: 1 },
  { key: 'gl-full', file: 'CapFrameX-javaw.exe-2026-12-18T181934.json', series: 'gl', backend: 'OpenGL', scene: '全功能', time: '18:19:34', shot: 2 },
  { key: 'dx-full', file: 'CapFrameX-javaw.exe-2026-12-18T182139.json', series: 'dx', backend: 'DX12',   scene: '全功能', time: '18:21:39', shot: 3 },
  { key: 'vk-hud',  file: 'CapFrameX-javaw.exe-2026-12-18T183728.json', series: 'vk', backend: 'Vulkan', scene: '仅HUD',  time: '18:37:28', shot: 4 },
  { key: 'vk-full', file: 'CapFrameX-javaw.exe-2026-12-18T184035.json', series: 'vk', backend: 'Vulkan', scene: '全功能', time: '18:40:35', shot: 5 },
  { key: 'dx12',    file: 'CapFrameX-javaw.exe-2026-12-18T184558.json', series: 'dx', backend: 'DX12',   scene: null,     time: '18:45:58', shot: 6 },
];

// 帧时间分桶：与图表一致
const BINS = [
  { name: '<2 ms',     sub: '>500 FPS',    lo: 0,    hi: 2 },
  { name: '2–4 ms',    sub: '250–500 FPS', lo: 2,    hi: 4 },
  { name: '4–8 ms',    sub: '125–250 FPS', lo: 4,    hi: 8 },
  { name: '8–16.7 ms', sub: '60–125 FPS',  lo: 8,    hi: 16.7 },
  { name: '≥16.7 ms',  sub: '<60 FPS',     lo: 16.7, hi: Infinity },
];

const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
// 分位数：升序第 ceil(N×p) 项，与项目 frame-time 报告口径一致；全部帧保留，不剔除异常值
const quantile = (sortedAsc, p) => sortedAsc[Math.min(sortedAsc.length - 1, Math.max(0, Math.ceil(sortedAsc.length * p) - 1))];
// 1% / 0.1% Low：帧率最低 p 比例帧的算术平均
const lowFps = (ft, p) => {
  const fpsAsc = ft.map(x => 1000 / x).sort((a, b) => a - b);
  const k = Math.max(1, Math.round(fpsAsc.length * p));
  return fpsAsc.slice(0, k).reduce((a, b) => a + b, 0) / k;
};
const r = (v, d = 1) => +v.toFixed(d);
const readCapture = name => JSON.parse(fs.readFileSync(path.join(RAW_DIR, name), 'utf8').replace(/^\uFEFF/, ''));

fs.mkdirSync(CSV_DIR, { recursive: true });

const out = { captures: [] };

for (const meta of CAPTURES) {
  const d = readCapture(meta.file);
  const run = d.Runs[0];
  const c = run.CaptureData;
  const s2 = run.SensorData2 || {};
  const ft = c.MsBetweenPresents.slice();
  const t = c.TimeInSeconds.slice();
  const n = ft.length;
  const dur = t[n - 1] + ft[n - 1] / 1000;
  const sorted = ft.slice().sort((a, b) => a - b);
  const avgFt = mean(ft);
  const sd = Math.sqrt(mean(ft.map(x => (x - avgFt) ** 2)));
  const med = quantile(sorted, 0.5);

  const bins = BINS.map(b => {
    const count = ft.filter(x => x >= b.lo && x < b.hi).length;
    return { name: b.name, sub: b.sub, count, share: r(count / n * 100, 2) };
  });

  // 0.5 s 分桶：平均帧率 + 桶内最慢一帧
  const STEP = 0.5;
  const nb = Math.round(dur / STEP);
  const timeline = [];
  for (let b = 0; b < nb; b++) {
    const lo = b * STEP, hi = lo + STEP;
    let cnt = 0, mx = 0;
    for (let j = 0; j < n; j++) if (t[j] >= lo && t[j] < hi) { cnt++; if (ft[j] > mx) mx = ft[j]; }
    timeline.push({ t: +(lo + STEP / 2).toFixed(2), fps: r(cnt / STEP), maxMs: r(mx) });
  }

  const outliers = ft.map((v, i) => ({ i, t: t[i], ms: v })).filter(o => o.ms >= 20).sort((a, b) => b.ms - a.ms);

  const gpuA = c.GpuActive.slice(), cpuA = c.CpuActive.slice();
  const sG = gpuA.slice().sort((a, b) => a - b), sC = cpuA.slice().sort((a, b) => a - b);
  const sensor = k => (s2[k] && s2[k].Values ? s2[k].Values.filter(x => typeof x === 'number') : []);
  const cpuT = sensor('/intelcpu/0/temperature/8');
  const gpuL = sensor('/gpu-nvidia/0/load/0');
  const gpuT = sensor('/gpu-nvidia/0/temperature/0');
  const cpuClk = sensor('/intelcpu/0/clock/7');
  const gpuP = sensor('/gpu-nvidia/0/power/0');

  out.captures.push({
    key: meta.key, series: meta.series, backend: meta.backend, scene: meta.scene, time: meta.time, shot: meta.shot,
    label: meta.backend + (meta.scene ? ' ' + meta.scene : ''),
    short: meta.backend + ' · ' + (meta.scene || '未标注'),
    comment: d.Info.Comment,
    frames: n,
    durationS: r(dur, 2),
    avgFps: r(n / dur),
    medianFps: r(1000 / med),
    low1: r(lowFps(ft, 0.01)),
    low01: r(lowFps(ft, 0.001)),
    low5: r(lowFps(ft, 0.05)),
    meanFtMs: r(avgFt, 2),
    sdFtMs: r(sd, 2),
    cvPct: r(sd / avgFt * 100, 1),
    p50: r(med, 2),
    p95: r(quantile(sorted, 0.95), 2),
    p99: r(quantile(sorted, 0.99), 2),
    p999: r(quantile(sorted, 0.999), 2),
    maxMs: r(sorted[n - 1], 2),
    over8: ft.filter(x => x > 8).length,
    over167: ft.filter(x => x > 16.7).length,
    over33: ft.filter(x => x > 33.4).length,
    over8Share: r(ft.filter(x => x > 8).length / n * 100, 2),
    over167Share: r(ft.filter(x => x > 16.7).length / n * 100, 3),
    bins,
    timeline,
    outliers: outliers.map(o => ({ i: o.i, t: r(o.t, 2), ms: r(o.ms, 1) })),
    gpuActive: { mean: r(mean(gpuA), 2), p99: r(quantile(sG, 0.99), 2), max: r(sG[n - 1], 2) },
    cpuActive: { mean: r(mean(cpuA), 2), p99: r(quantile(sC, 0.99), 2), max: r(sC[n - 1], 2) },
    api: {
      inPresentMean: r(mean(c.MsInPresentAPI), 3),
      untilDisplayedMean: r(mean(c.MsUntilDisplayed), 2),
      displayChangeMean: r(mean(c.MsBetweenDisplayChange), 2),
      displayChangeP99: r(quantile(c.MsBetweenDisplayChange.slice().sort((a, b) => a - b), 0.99), 2),
    },
    sensor: {
      cpuTempMean: r(mean(cpuT)), cpuTempMax: r(Math.max(...cpuT)),
      gpuLoadMean: r(mean(gpuL)), gpuTempMean: r(mean(gpuT)),
      cpuClockMean: r(mean(cpuClk)), gpuPowerMean: r(mean(gpuP), 1),
    },
    info: {
      gpu: d.Info.GPU, cpu: d.Info.Processor, ram: d.Info.SystemRam, os: d.Info.OS,
      comment: d.Info.Comment, game: d.Info.GameName, process: d.Info.ProcessName,
      createdUtc: d.Info.CreationDate,
      presentMode: [...new Set(c.PresentMode)].join(','),
      syncInterval: [...new Set(c.SyncInterval)].join(','),
      allowsTearing: [...new Set(c.AllowsTearing)].join(','),
    },
  });

  // 逐帧 CSV（便于核对与二次计算）：时间、帧时间、GPU/CPU 活动、Present API
  const lines = ['frame,time_s,frame_ms,gpu_active_ms,cpu_active_ms,in_present_api_ms'];
  for (let i = 0; i < n; i++) {
    lines.push([i, t[i].toFixed(6), ft[i].toFixed(4), c.GpuActive[i].toFixed(4), c.CpuActive[i].toFixed(4), c.MsInPresentAPI[i].toFixed(4)].join(','));
  }
  fs.writeFileSync(path.join(CSV_DIR, meta.key + '.csv'), lines.join('\n') + '\n');
  console.log(`${meta.key.padEnd(8)} ${String(n).padStart(6)} 帧  avg ${out.captures.at(-1).avgFps} FPS  1% Low ${out.captures.at(-1).low1}  P99 ${out.captures.at(-1).p99} ms  max ${out.captures.at(-1).maxMs} ms`);
}

// 两两对比：Δ = 现值相对参照的变化（帧率类正值=变好，帧时间类负值=变好）
const byKey = Object.fromEntries(out.captures.map(c => [c.key, c]));
const pct = (a, b) => r((b / a - 1) * 100, 1);
const cmp = (a, b) => ({
  avgFps: pct(byKey[a].avgFps, byKey[b].avgFps),
  medianFps: pct(byKey[a].medianFps, byKey[b].medianFps),
  low1: pct(byKey[a].low1, byKey[b].low1),
  low01: pct(byKey[a].low01, byKey[b].low01),
  p99: pct(byKey[a].p99, byKey[b].p99),
  p999: pct(byKey[a].p999, byKey[b].p999),
});
out.compare = {
  hudVkVsGl: cmp('gl-hud', 'vk-hud'),
  fullVkVsGl: cmp('gl-full', 'vk-full'),
  fullDxVsGl: cmp('gl-full', 'dx-full'),
  fullDxVsVk: cmp('vk-full', 'dx-full'),
  fullDxLateVsGl: cmp('gl-full', 'dx12'),
  fullDxLateVsVk: cmp('vk-full', 'dx12'),
  glScene: cmp('gl-hud', 'gl-full'),
  vkScene: cmp('vk-hud', 'vk-full'),
};

// DX12 未标注场景采集的分段：13.300 s 的 160.9 ms 长帧前后
{
  const d = readCapture(CAPTURES.find(c => c.key === 'dx12').file);
  const cd = d.Runs[0].CaptureData;
  const ft = cd.MsBetweenPresents, t = cd.TimeInSeconds;
  const stat = idxs => {
    const arr = idxs.map(i => ft[i]).sort((a, b) => a - b);
    return { n: arr.length, avgFps: r(1000 / mean(arr)), medianFps: r(1000 / quantile(arr, 0.5)), p99: r(quantile(arr, 0.99), 2), maxMs: r(arr[arr.length - 1], 2) };
  };
  const range = (lo, hi) => { const idx = []; for (let i = 0; i < ft.length; i++) if (t[i] >= lo && t[i] < hi) idx.push(i); return stat(idx); };
  const hitch = ft.indexOf(Math.max(...ft));
  out.dx12Phase = {
    hitchIndex: hitch, hitchT: r(t[hitch], 3), hitchMs: r(ft[hitch], 1),
    hitchGpu: r(cd.GpuActive[hitch], 2), hitchCpu: r(cd.CpuActive[hitch], 2),
    segRamp: range(0, 3),
    segMain: range(3, 13.29),
    segLow: range(13.4, 30.1),
    afterShare: r(100 * ft.filter((_, i) => t[i] >= 13.3).length / ft.length, 1),
  };
}

// 结论卡片的叙述文字：所有数字都从上面的计算结果取，避免手写后与数据不一致
out.insights = {
  fullRanking: {
    big: `${byKey['vk-full'].avgFps.toFixed(1)} <small>vs</small> ${byKey['gl-full'].avgFps.toFixed(1)} <small>vs</small> ${byKey['dx-full'].avgFps.toFixed(1)}`,
    label: '平均帧率（FPS）· Vulkan · OpenGL · DX12 全功能',
    body: `Vulkan 平均帧率比 OpenGL ${pctStr(out.compare.fullVkVsGl.avgFps)}、比 DX12 ${pctStr(out.compare.fullDxVsVk.avgFps)}，1% Low 也最高（${byKey['vk-full'].low1.toFixed(1)} vs ${byKey['dx-full'].low1.toFixed(1)} vs ${byKey['gl-full'].low1.toFixed(1)}）。DX12 与 OpenGL 平均只差 ${Math.abs(out.compare.fullDxVsGl.avgFps).toFixed(1)}%，但尾部更稳：1% Low ${pctStr(out.compare.fullDxVsGl.low1)}、P99 帧时间低 ${((byKey['gl-full'].p99 - byKey['dx-full'].p99) / byKey['gl-full'].p99 * 100).toFixed(1)}%、最长一帧 ${byKey['dx-full'].maxMs.toFixed(2)} ms 对比 ${byKey['gl-full'].maxMs.toFixed(2)} ms。`,
  },
  dxTwoRuns: {
    big: `${byKey['dx-full'].avgFps.toFixed(1)} <small>→</small> ${byKey['dx12'].avgFps.toFixed(1)} <small>FPS</small>`,
    label: 'DX12 全功能（18:21）与 DX12 未标注（18:45）',
    body: `18:21 的 DX12 全功能采集 ${byKey['dx-full'].over167} 帧超过 16.7 ms，最大帧 ${byKey['dx-full'].maxMs.toFixed(2)} ms，P99.9 ${byKey['dx-full'].p999.toFixed(2)} ms；18:45 的未标注采集在 ${out.dx12Phase.hitchT.toFixed(1)} s 出现 ${out.dx12Phase.hitchMs.toFixed(1)} ms 长帧（CpuActive ${out.dx12Phase.hitchCpu} ms、GpuActive ${out.dx12Phase.hitchGpu} ms）后帧率跌到约 ${out.dx12Phase.segLow.avgFps.toFixed(0)} FPS 并持续到结束。拿 18:45 那一次当“DX12 的水平”不成立。`,
  },
  latencyTradeoff: {
    big: `${byKey['vk-full'].avgFps.toFixed(1)} <small>FPS · 全功能</small>`,
    label: '全功能平均帧率 · 最高',
    body: `Vulkan 的 CpuActive 平均最低（${byKey['vk-full'].cpuActive.mean.toFixed(2)} ms，OpenGL ${byKey['gl-full'].cpuActive.mean.toFixed(2)}，DX12 ${byKey['dx-full'].cpuActive.mean.toFixed(2)}），MsBetweenDisplayChange 平均也最短（${byKey['vk-full'].api.displayChangeMean.toFixed(2)} ms，OpenGL ${byKey['gl-full'].api.displayChangeMean.toFixed(2)}、DX12 ${byKey['dx-full'].api.displayChangeMean.toFixed(2)} ms），但每帧花在 Present API 里的时间最长（${byKey['vk-full'].api.inPresentMean.toFixed(3)} ms，OpenGL ${byKey['gl-full'].api.inPresentMean.toFixed(3)}、DX12 ${byKey['dx-full'].api.inPresentMean.toFixed(3)} ms）。帧率最高不等于每个环节都最短。`,
  },
  caveats: {
    big: `${out.captures.length} <small>段 · 每段 30 s · 各 1 次</small>`,
    label: '采集条件',
    body: `六段在 18:18–18:45 之间先后采集，DX12 全功能 18:21 与 Vulkan 两段（18:37 / 18:40）相隔约 16 分钟，期间 CPU 温度均值从约 ${Math.round((byKey['gl-full'].sensor.cpuTempMean + byKey['dx-full'].sensor.cpuTempMean) / 2)} °C 降到 ${Math.round(byKey['vk-hud'].sensor.cpuTempMean)}–${Math.round(byKey['vk-full'].sensor.cpuTempMean)} °C，可能影响结果。DX12 未标注场景只作单独展示，不参与全功能三后端对比；采集分辨率未记录（ResolutionInfo 为空）。`,
  },
};

function pctStr(v) { return (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v).toFixed(1) + '%'; }

// 数据构建时间：固定写在 data/built-at.txt 里（不在构建时取当前时间），保证在任意机器、任意时刻
// 重跑都得到同一份 perf-data.json 与 index.html，CI 的 git diff 校验才能通过。
const STAMP_FILE = path.join(ROOT, 'data', 'built-at.txt');
out.builtAt = fs.existsSync(STAMP_FILE)
  ? fs.readFileSync(STAMP_FILE, 'utf8').trim()
  : new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
fs.writeFileSync(OUT_FILE, JSON.stringify(out));
console.log(`\n已生成 ${path.relative(ROOT, OUT_FILE)} 与 ${CAPTURES.length} 份逐帧 CSV`);
