# 牧场笔记 · 中文手册

《史莱姆牧场》一代、二代的非官方中文资料手册。

- [手册网站](https://latimerhl.github.io/ranching-handbook/)

首页和站内文章由 Astro 构建，共用 `BaseLayout` 的页面转场、字体和主题。站点自动读取 `content/game-1/`、`content/game-2/` 和 `content/general/` 下的 Markdown。直接放在这些目录下的文章在侧栏平铺，子目录下的文章归入默认收起的抽屉。用一级标题写文章名，用二级标题划分本页目录。需要导语时，可以在 `src/articles.mjs` 中添加。文章之间可以用相对路径链接到对应的 `.md` 文件。

表格注释写在相关的表头或单元格里，使用 `[单元格文字](#table-note "注释内容")`。注释可包含行内图标，显示为支持悬停和轻触的气泡。

行内新币图标用 `{{Newbuck}}`，例如 `11 {{Newbuck}}`。

通用动效在 `src/styles/motion.css` 中定义。`motion-rise` 用于内容淡入上移，`motion-feedback` 用于按钮和链接的按压反馈。

## 媒体格式

全站媒体按三类统一格式：**图像 WebP/SVG**、**音频 M4A**、**视频暂无**。实在统一不了的资源单独列出。新增或替换素材按本节处理，格式不一致的文件不要直接放进 `assets/`。

### 图像（非矢量）

统一 WebP：有损 VP8、quality 95、method 6，保留 alpha。场景层、点击零件、站点图标共用这一份配方，从 PNG 转出后删掉源文件：

```python
im = Image.open(src)
im = im.convert("RGBA") if has_alpha else im.convert("RGB")
im.save(dst, "WEBP", quality=95, method=6)
```

- 选 q95 有损而不是无损/PNG：无损 WebP 通常是两三倍体积，而 1:1 下看不出差别。
- 只转码，不缩放、不裁剪、不锐化；透明边缘不铺 matte。
- 场景坐标写在 `src/data/home-scene.json`（横屏）和 `home-scene-portrait.json`（竖屏）；零件名要与 `src/data/slime-parts.ts` 的登记一致，`HomeKeyArt.astro` 按 `parts/${item}/${layer}.webp` 拼路径。
- 命名全小写、连字符分词；替换素材保持同名，避免改引用。
- 不做 AVIF/JXL 多格式分支：WebP 已覆盖全部目标浏览器；将来要上 AVIF 就用 `<picture>` 以 WebP 兜底。
- `assets/` 目前还留着两张无引用的 keyart PNG（约 3.3 MB）和 `ranch.webp`（319 KB）；[build.mjs](build.mjs) 会整目录拷进 `dist/`，放进 `assets/` 就等于进部署产物，别放草稿。

### 音频

首页的史莱姆、鸡、结晶和水果被点击时会随机播放对应音效。音频放在 `assets/home-scene/voice/`，统一采用单声道 AAC-LC（`.m4a`，44.1 kHz，目标码率 48 kbps）。共用片段放在 `voice/shared/`，由各自的列表指向同一个文件。

响度以各段最响的 50 毫秒的 K 加权测量值为参考，结晶和水果略轻于角色叫声。转码后的真峰值控制在 −6 dBTP 以下，为叠播留出余量。新增叫声时，从原始 WAV 去掉首尾的数字静音并应用按片段测得的增益。阈值 −100 dB 低于一个 16-bit LSB，可保留混响尾音。峰值较高的片段还需在编码前限峰，下面是只需调整增益时的命令示例。

```sh
gain_db=-5
ffmpeg -i clip.wav -ac 1 -ar 44100 \
  -af "silenceremove=start_periods=1:start_threshold=-100dB:start_silence=0.01:detection=peak,areverse,silenceremove=start_periods=1:start_threshold=-100dB:start_silence=0.01:detection=peak,areverse,volume=${gain_db}dB" \
  -c:a aac -profile:a aac_low -b:a 48k -movflags +faststart -map_metadata -1 clip.m4a
```

再把文件名加进 `src/data/slime-voice.ts` 中对应元素或类别的列表，路径相对 `assets/home-scene/voice/`。首页先显示文字和按钮，76 条音效与图像同时预载。图像就绪后，加载遮罩最多再等音频 8 秒。尚未完成的片段会继续在后台加载，点击时也可直接取用。

不同元素的音效可以叠播。同一元素会等音效和点击动画都结束后再响应下一次点击。

### 视频

站内暂无视频。将来统一 WebM/AV1，并在 `<video>` 里给 MP4（H.264）兜底。

## 本地预览

```sh
npm ci
npm run build
python -m http.server 8000 --directory dist
```

打开 `http://localhost:8000/`。

## 字体与语言

默认语种为 `zh-Hans`，中文使用 Noto Sans SC，拉丁字符使用 Mona Sans。繁中 Astro 页面可向 `BaseLayout` 传入 `locale="zh-Hant"`，字体会切换为 Noto Sans TC。页面文案与文章由对应语种的内容提供。

字体及其 SIL Open Font License 1.1 文件随构建输出放在 `dist/assets/fonts/`，网页从自身站点加载字体。

## 发布

本仓库的 `main` 更新时，GitHub Actions 构建并部署到 GitHub Pages。也可在 Actions 中手动运行 **Deploy handbook**。 [部署工作流](https://github.com/LatimerHL/ranching-handbook/actions/workflows/pages.yml)

站点为非商业粉丝内容，本站所使用的《史莱姆牧场》系列游戏相关素材权利归 Monomi Park, LLC 所有。[粉丝内容政策](https://www.slimerancher.com/fan-content-policy/)
