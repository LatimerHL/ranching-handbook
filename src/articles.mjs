import { posix } from 'node:path';
import GithubSlugger from 'github-slugger';
import MarkdownIt from 'markdown-it';
import { iconStackLayout } from './article-icon-layout.mjs';
import { articleHeadingId, localArticle, sitePath } from './site.mjs';

const content = import.meta.glob('../content/**/*.md', { query: '?raw', import: 'default' });
const contentRoot = '../content/';
const editions = { 'game-1': '一代', 'game-2': '二代', general: '通用' };
const categories = { slimes: '史莱姆', resources: '资源', ranch: '牧场与设施', world: '地图与探索', guides: '攻略' };
const firstGameChapters = ['game-1/slimes.md', 'game-1/resources.md'];
const descriptions = {
  'game-1/slimes.md': '圆滚滚、弹嘟嘟！',
  'game-1/resources.md': '吃穿用度可离不开这些。',
  'game-2/world/first-trip.md': '从温室出发，用一趟短程往返认熟彩虹岛的家门口。',
};
const discoveredPaths = Object.keys(content).sort()
  .map(path => path.slice(contentRoot.length))
  .filter(path => Object.hasOwn(editions, path.split('/')[0]));
const articlePaths = new Set([
  ...firstGameChapters.filter(path => discoveredPaths.includes(path)),
  ...discoveredPaths,
]);
const markdown = new MarkdownIt({ html: false });
const newbucksTemplate = '{{Newbuck}}';
const newbucksIcon = sitePath(import.meta.env.BASE_URL, 'assets/game-1/currency/newbuck.webp');
markdown.inline.ruler.before('text', 'newbucks', (state, silent) => {
  const end = state.pos + newbucksTemplate.length;
  if (end > state.posMax || !state.src.startsWith(newbucksTemplate, state.pos)) return false;
  if (!silent) state.push('newbucks', 'img', 0).content = '新币';
  state.pos = end;
  return true;
});
markdown.renderer.rules.newbucks = () =>
  `<img class="article-newbucks" src="${newbucksIcon}" alt="新币" width="20" height="20" decoding="async">`;
markdown.renderer.rules.table_note_open = (tokens, index) => {
  const note = markdown.utils.escapeHtml(tokens[index].meta.noteText);
  return `<button class="article-table-note" type="button" data-table-note="${note}" aria-description="${note}">`;
};
markdown.renderer.rules.table_note_close = (tokens, index) => {
  const html = tokens[index].meta?.noteHtml;
  return html ? `<template>${html}</template></button>` : '</button>';
};
markdown.renderer.rules.heading_open = (tokens, index, options, _env, renderer) => {
  const token = tokens[index];
  const fragment = markdown.utils.escapeHtml(token.meta.fragment);
  const heading = renderer.renderToken(tokens, index, options);
  // With scripting disabled, the real fragment target lets the browser follow the same link.
  return `${heading}<noscript><span id="${fragment}"></span></noscript>`;
};
const renderImage = markdown.renderer.rules.image;
const mediaSpinner = '<span class="loading-spinner article-media-spinner" aria-hidden="true"></span>';
const isInlineIcon = token => token.type === 'image' && token.content &&
  (token.meta?.inlineTableIcon || token.attrGet('src')?.includes('/game-1/icons/'));
markdown.renderer.rules.image = (tokens, index, options, env, renderer) => {
  const token = tokens[index];
  const src = token.attrGet('src');
  const kind = /^#placeholder-(cover|icon)$/.exec(src)?.[1];
  if (isInlineIcon(token) && !token.meta?.preview) {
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

function resolveArticleImage(token, articleDirectory) {
  const src = token.attrGet('src');
  if (!src || /^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(src)) return;
  const pathname = src.split(/[?#]/, 1)[0];
  const asset = posix.normalize(posix.join(articleDirectory, pathname));
  // ClientRouter can insert the article before the browser updates the page URL.
  if (asset.startsWith('assets/')) token.attrSet('src', sitePath(import.meta.env.BASE_URL, asset + src.slice(pathname.length)));
}

function formatTableNote(token, articleDirectory) {
  const [open, label, close] = token.children;
  if (token.children.length !== 3 || open.type !== 'link_open' || label.type !== 'text' ||
      close.type !== 'link_close' || open.attrGet('href') !== '#table-note') return;

  const title = open.attrGet('title');
  if (!title) return;
  open.type = 'table_note_open';
  close.type = 'table_note_close';
  open.meta = { noteText: title };

  const env = {};
  const [inline] = markdown.parseInline(title, env);
  const parts = inline.children;
  if (parts.every(part => part.type === 'text') ||
      !parts.every(part => ['text', 'image', 'newbucks'].includes(part.type))) return;

  open.meta.noteText = parts.map(part => part.content).join('');
  close.meta = { noteHtml: parts.map((part, index) => {
    if (part.type === 'image') {
      resolveArticleImage(part, articleDirectory);
      return renderImage(parts, index, markdown.options, env, markdown.renderer);
    }
    return markdown.renderer.renderInline([part], markdown.options, env);
  }).join('') };
}

function groupTableIcons(token, firstBodyRow) {
  const firstIcon = token.children.findIndex(isInlineIcon);
  if (firstIcon < 0) return;

  const tail = token.children.slice(firstIcon);
  if (!tail.every(child => isInlineIcon(child) || (child.type === 'text' && !child.content.trim()))) return;

  const icons = tail.filter(isInlineIcon);
  const zones = icons.every(icon => icon.attrGet('src').includes('/game-1/icons/zones/'));
  if (firstBodyRow && !zones) return;

  const { columns, positions } = iconStackLayout(icons.length);
  const open = new token.constructor('span_open', 'span', 1);
  open.attrSet('class', zones ? 'article-icon-stack article-zone-icons' : 'article-icon-stack');
  open.attrSet('style', `--stack-preferred-columns:${columns};--stack-tracks:${2 * columns}`);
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

    const isTableHeading = token.type === 'inline' && tokens[i - 1]?.type === 'th_open';
    const isTableCell = token.type === 'inline' && tokens[i - 1]?.type === 'td_open';
    const isFirstTableCell = isTableCell && tokens[i - 2]?.type === 'tr_open';
    if (isTableHeading && token.content.trim() === '危险性') dangerColumn = column;
    if (isTableHeading || isTableCell) formatTableNote(token, articleDirectory);
    if (isTableCell && column === dangerColumn) formatDanger(token);

    for (const child of token.children ?? []) {
      if (child.type === 'image') {
        resolveArticleImage(child, articleDirectory);
        child.attrSet('loading', 'lazy');
        child.attrSet('decoding', 'async');
        const src = child.attrGet('src');
        if ((isFirstTableCell && token.children.length === 1) || src?.includes('/resources/collectibles/')) {
          child.meta = { ...child.meta, preview: true };
        }
        if (isTableCell && !isFirstTableCell && src?.includes('/game-1/slimes/')) {
          child.meta = { ...child.meta, inlineTableIcon: true };
        }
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
    if (isTableCell && !isFirstTableCell) groupTableIcons(token, firstBodyRow);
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
