import { posix } from 'node:path';
import GithubSlugger from 'github-slugger';
import MarkdownIt from 'markdown-it';
import { iconStackLayout } from './article-icon-layout.mjs';
import { articleHeadingId, localArticle, sitePath } from './site.mjs';

const content = import.meta.glob('../content/**/*.md', { query: '?raw', import: 'default' });
const contentRoot = '../content/';
const editions = { 'game-1': '一代', 'game-2': '二代', general: '通用' };
const categories = { slimes: '史莱姆', ranch: '牧场与设施', world: '地图与探索', guides: '攻略' };
const descriptions = {
  'game-1/slimes.md': '弹嘟嘟！',
  'game-2/world/first-trip.md': '从温室出发，用一趟短程往返认熟彩虹岛的家门口。',
};
const articlePaths = new Set(Object.keys(content).sort().map(path => path.slice(contentRoot.length)).filter(path => {
  const [edition] = path.split('/');
  return Object.hasOwn(editions, edition);
}));
const markdown = new MarkdownIt({ html: false });
markdown.renderer.rules.heading_open = (tokens, index, options, _env, renderer) => {
  const token = tokens[index];
  const fragment = markdown.utils.escapeHtml(token.meta.fragment);
  const heading = renderer.renderToken(tokens, index, options);
  // With scripting disabled, the real fragment target lets the browser follow the same link.
  return `${heading}<noscript><span id="${fragment}"></span></noscript>`;
};
const renderImage = markdown.renderer.rules.image;
const mediaSpinner = '<span class="loading-spinner article-media-spinner" aria-hidden="true"></span>';
markdown.renderer.rules.image = (tokens, index, options, env, renderer) => {
  const token = tokens[index];
  const src = token.attrGet('src');
  const kind = /^#placeholder-(cover|icon)$/.exec(src)?.[1];
  if (src?.includes('/game-1/icons/') && token.content) {
    const label = markdown.utils.escapeHtml(token.content);
    token.attrSet('alt', '');
    const icon = renderer.renderToken(tokens, index, options);
    const position = token.meta?.stackPosition;
    const style = position ? ` style="grid-row-start:${position.row};grid-column-start:${position.column}"` : '';
    return `<button class="article-table-icon" data-article-media type="button" aria-label="${label}"${style}>${icon}${mediaSpinner}</button>`;
  }
  if (!kind) {
    const image = renderImage(tokens, index, options, env, renderer);
    if (!token.meta?.preview) return `<span class="article-media" data-article-media>${image}${mediaSpinner}</span>`;

    env.hasImagePreview = true;
    const label = markdown.utils.escapeHtml(token.attrGet('alt') || '图标');
    return `<button class="article-image-zoom" data-article-media type="button" aria-haspopup="dialog" aria-label="放大${label}">${image}${mediaSpinner}</button>`;
  }

  const label = markdown.utils.escapeHtml(token.content);
  const caption = kind === 'cover' ? '封面待补' : '图标';
  return `<span class="image-placeholder image-placeholder-${kind}" role="img" aria-label="${label}待补">${caption}</span>`;
};

function groupTableIcons(token, firstBodyRow) {
  const isIcon = child => child.type === 'image' && child.content && child.attrGet('src')?.includes('/game-1/icons/');
  const firstIcon = token.children.findIndex(isIcon);
  if (firstIcon < 0) return;

  const tail = token.children.slice(firstIcon);
  if (!tail.every(child => isIcon(child) || (child.type === 'text' && !child.content.trim()))) return;

  const icons = tail.filter(isIcon);
  const zones = icons.every(icon => icon.attrGet('src').includes('/game-1/icons/zones/'));
  if (firstBodyRow && !zones) return;

  const { columns, positions } = iconStackLayout(icons.length);
  const open = new token.constructor('span_open', 'span', 1);
  open.attrSet('class', zones ? 'article-icon-stack article-zone-icons' : 'article-icon-stack');
  open.attrSet('style', `--stack-tracks:${2 * columns}`);
  icons.forEach((icon, index) => {
    icon.meta = { ...icon.meta, stackPosition: positions[index] };
  });
  const close = new token.constructor('span_close', 'span', -1);
  token.children.splice(firstIcon, tail.length, open, ...icons, close);
}

function formatDanger(token) {
  const [first, ...rest] = token.children;
  const match = first?.type === 'text' && /^(有害|敌对)(?:[，：,:]\s*|(?=\s|$))/.exec(first.content);
  if (!match) return;

  const label = new token.constructor('strong_open', 'strong', 1);
  label.attrSet('class', 'article-danger-label');
  label.attrSet('data-danger', match[1] === '有害' ? 'harmful' : 'hostile');
  const status = new token.constructor('text', '', 0);
  status.content = match[1];
  token.children = [label, status, new token.constructor('strong_close', 'strong', -1)];

  first.content = first.content.slice(match[0].length).trimStart();
  if (first.content || rest.length) {
    const detail = new token.constructor('small_open', 'small', 1);
    detail.attrSet('class', 'article-danger-detail');
    token.children.push(detail, first, ...rest, new token.constructor('small_close', 'small', -1));
  }
}

async function readArticle(path) {
  const load = content[contentRoot + path];
  const text = (await load()).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const heading = /^# +(.+)(?:\n|$)/.exec(text);
  if (!heading) throw new Error('Missing H1 in ' + path);

  const [edition, group, ...children] = path.split('/');
  const folder = children.length ? group : undefined;
  const category = folder ?? group.replace(/\.md$/, '');
  const categoryName = Object.hasOwn(categories, category) ? categories[category] : folder;
  return {
    path, edition, folder, category, categoryName,
    copy: descriptions[path],
    title: heading[1].trim(),
    body: text.slice(heading[0].length).trim(),
  };
}

function renderArticle({ path, title, body }) {
  const articleDirectory = posix.dirname(localArticle(path));
  const env = {};
  const tokens = markdown.parse(body, env);
  const slugger = new GithubSlugger();
  slugger.slug(title);
  const outline = [];
  let firstBodyRow = false;
  let column = -1;
  let dangerColumn = -1;

  for (const [i, token] of tokens.entries()) {
    if (token.type === 'table_open') dangerColumn = -1;
    if (token.type === 'tr_open') column = -1;
    if (token.type === 'th_open' || token.type === 'td_open') column++;
    if (token.type === 'tbody_open') firstBodyRow = true;
    if (token.type === 'tr_close') firstBodyRow = false;
    if (token.type === 'heading_open') {
      const title = tokens[i + 1].children.map(child => child.content).join('');
      const id = slugger.slug(title);
      token.attrSet('id', articleHeadingId(id));
      token.meta = { ...token.meta, fragment: id };
      if (token.tag === 'h2') outline.push({ title, id });
    }

    const isTableCell = token.type === 'inline' && tokens[i - 1]?.type === 'td_open';
    const isFirstTableCell = isTableCell && tokens[i - 2]?.type === 'tr_open';
    if (token.type === 'inline' && tokens[i - 1]?.type === 'th_open' && token.content.trim() === '危险性') dangerColumn = column;
    if (isTableCell && column === dangerColumn) formatDanger(token);
    if (isTableCell && !isFirstTableCell) groupTableIcons(token, firstBodyRow);

    for (const child of token.children ?? []) {
      if (child.type === 'image') {
        const src = child.attrGet('src');
        if (src && !/^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(src)) {
          const pathname = src.split(/[?#]/, 1)[0];
          const asset = posix.normalize(posix.join(articleDirectory, pathname));
          // ClientRouter can insert the article before the browser has updated the page URL.
          if (asset.startsWith('assets/')) child.attrSet('src', sitePath(import.meta.env.BASE_URL, asset + src.slice(pathname.length)));
        }
        child.attrSet('loading', 'lazy');
        child.attrSet('decoding', 'async');
        if (isFirstTableCell && token.children.length === 1) child.meta = { ...child.meta, preview: true };
      }
      if (child.type !== 'link_open') continue;

      const href = child.attrGet('href');
      if (!href || /^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(href)) continue;
      const rawPath = href.split(/[?#]/, 1)[0];
      const target = posix.normalize(posix.join(posix.dirname(path), decodeURI(rawPath)));
      if (articlePaths.has(target)) {
        const relative = posix.relative(articleDirectory, localArticle(target));
        child.attrSet('href', relative + href.slice(rawPath.length));
      }
    }
  }

  const html = markdown.renderer.render(tokens, markdown.options, env);
  return { outline, html, hasImagePreview: env.hasImagePreview };
}

function loadEntries() {
  return Promise.all([...articlePaths].map(readArticle));
}

export async function loadCatalog() {
  const entries = await loadEntries();
  return entries.map(({ title, path, edition, folder, category, categoryName }) => ({
    title, edition, folder, category, categoryName, url: localArticle(path),
    editionName: editions[edition], inHandbook: true,
  }));
}

export async function loadArticles() {
  return (await loadEntries()).map(entry => ({
    path: entry.path,
    slug: entry.path.replace(/\.md$/, ''),
    title: entry.title,
    copy: entry.copy,
    edition: editions[entry.edition],
    category: entry.categoryName,
    ...renderArticle(entry),
  }));
}
