# MuoniumPlayer 2.8.1+ 渲染性能对比

MuoniumPlayer 2.8.1+ 在 Minecraft 26.3 Fabric 下 OpenGL / Vulkan / DX12 三种渲染后端的 CapFrameX 帧时间实测。
静态站点，无第三方依赖，数据与原始采集全部随仓库公开，可自行复核。

**在线页面**：启用 GitHub Pages 后为 `https://<owner>.github.io/muoniumplayer-perf/`（见下方部署说明）。

## 数据一览（每段 30 秒，全部帧保留）

| 采集 | 帧数 | 平均 FPS | 中位 FPS | 1% Low | P99 ms | P99.9 ms | 最大 ms | >8 ms 占比 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| OpenGL · 仅HUD | 11,530 | 384.3 | 399.8 | 161.3 | 5.25 | 7.97 | 28.16 | 0.10% |
| OpenGL · 全功能 | 9,548 | 318.2 | 355.1 | 103.8 | 8.20 | 11.91 | 147.34 | 1.21% |
| DX12 · 全功能 | 9,499 | 316.6 | 350.4 | 113.9 | 7.81 | 10.77 | 13.44 | 0.85% |
| Vulkan · 仅HUD | 16,543 | 551.4 | 609.0 | 197.7 | 4.40 | 6.19 | 11.75 | 0.04% |
| Vulkan · 全功能 | 12,977 | 432.6 | 505.1 | 132.4 | 6.67 | 8.75 | 11.69 | 0.23% |
| DX12 · 未标注 | 6,951 | 231.7 | 246.4 | 81.4 | 10.41 | 17.15 | 160.89 | 4.55% |

- **全功能场景**：Vulkan 第一（432.6 FPS）；OpenGL（318.2）与 DX12（316.6）平均帧率基本持平，但 DX12 尾部更稳——1% Low 高 9.7%，P99 帧时间低 4.8%，最长一帧 13.44 ms 对比 147.34 ms。
- **仅HUD 场景**：Vulkan 551.4 对 OpenGL 384.3（+43.5%）。
- **DX12 两次采集不是同一回事**：18:21 的“DX12 全功能”全程平稳（0 帧超过 16.7 ms）；18:45 的采集备注只有“DX12”、场景未标注，在 13.3 s 出现 160.9 ms 长帧后降到约 174 FPS。后者只作单独展示，不参与全功能对比。

## 仓库结构

```
index.html              生成的静态页面（唯一入口）
data/raw/               6 份 CapFrameX 原始 JSON（未改动）
data/csv/               6 份逐帧 CSV：frame,time_s,frame_ms,gpu_active_ms,cpu_active_ms,in_present_api_ms
data/perf-data.json     由 build.mjs 计算出的全部指标（index.html 内联同一份数据）
src/build.mjs           data/raw → data/perf-data.json + data/csv
src/template.html       页面模板（含图表脚本与样式）
src/render.mjs          data/perf-data.json + template → index.html
.github/workflows/pages.yml  推送到 main 时校验并发布 Pages
```

## 本地复现

需要 Node 18+（无 npm 依赖）。

```powershell
node src/build.mjs    # 从 data/raw 重新计算指标与逐帧 CSV
node src/render.mjs   # 重新生成 index.html
```

直接双击打开 `index.html` 即可查看；图表为内联 SVG，不依赖网络或服务器。

## 口径

- 帧时间取自 PresentMon `MsBetweenPresents`（CapFrameX 记录），每段 30 秒。这不是项目文档里 `renderFrame` 探针口径（每场景 2,000 帧），数字不能与那些报告直接比较。
- 1% Low / 0.1% Low：帧率最低的 1% / 0.1% 帧的算术平均。
- P50 / P95 / P99 / P99.9：升序第 ⌈N×p⌉ 项；最大值为最慢一帧；全部帧保留、不剔除异常值。
- 采集顺序 18:18 → 18:19 → 18:21 → 18:37 → 18:40 → 18:45，每段只采一次；CPU 温度传感器多段读到 80–100 °C，不是严格 A/B。
- CapFrameX 的 `ResolutionInfo` 为空，渲染分辨率未随采集记录；同步间隔均为 0、允许撕裂（无垂直同步）。
- 环境：Intel Core i7-10750H · NVIDIA GeForce GTX 1650 · 16 GB RAM · Windows 11 26300 · Minecraft 26.3 Fabric。

## 发布到 GitHub Pages

```powershell
gh repo create muoniumplayer-perf --public --source . --remote origin --push
gh api -X POST repos/<owner>/muoniumplayer-perf/pages -f "source[branch]=main" -f "source[path]=/"
```

或者推送后在仓库 Settings → Pages 里选择 `main` / `/ (root)`。工作流 `.github/workflows/pages.yml` 会在每次推送时重跑 `src/build.mjs` 与 `src/render.mjs`，确认 `index.html` 与数据一致后再发布。

## 许可

页面与数据可自由引用、转载、复核；引用时请连同本仓库链接与采集口径一起给出。
