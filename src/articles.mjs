import { posix } from 'node:path';
import GithubSlugger from 'github-slugger';
import MarkdownIt from 'markdown-it';
import { localArticle } from './site.mjs';

const content = import.meta.glob('../content/**/*.md', { query: '?raw', import: 'default' });
const editions = { 'game-1': '一代', 'game-2': '二代', general: '通用' };
const categories = { ranch: '牧场与设施', world: '地图与探索', guides: '攻略' };
const articles = new Map([
  ['game-1/ranch/first-corral.md', '用一座牧栏和一块菜地跑通开局的第一轮收成。'],
  ['game-2/world/first-trip.md', '从温室出发，用一趟短程往返认熟彩虹岛的家门口。'],
  ['general/guides/ranch-checklist.md', '出门前和回家后各走一圈，把喂食、收成和背包整理顺手做完。'],
]);
const markdown = new MarkdownIt({ html: false });

async function readArticle(path, copy) {
  const load = content['../content/' + path];
  if (!load) throw new Error('Missing article ' + path);
  const text = (await load()).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const heading = /^# +(.+)\n/.exec(text);
  if (!heading) throw new Error('Missing H1 in ' + path);

  const [edition, category] = path.split('/');
  return {
    path, edition, category, copy,
    title: heading[1].trim(),
    body: text.slice(heading[0].length).trim(),
  };
}

function renderArticle({ path, title, body }) {
  const env = {};
  const tokens = markdown.parse(body, env);
  const slugger = new GithubSlugger();
  slugger.slug(title);
  const outline = [];

  for (const [i, token] of tokens.entries()) {
    if (token.type === 'heading_open') {
      const title = tokens[i + 1].children.map(child => child.content).join('');
      const id = slugger.slug(title);
      token.attrSet('id', id);
      if (token.tag === 'h2') outline.push({ title, id });
    }

    for (const child of token.children ?? []) {
      if (child.type === 'image') {
        child.attrSet('loading', 'lazy');
        child.attrSet('decoding', 'async');
      }
      if (child.type !== 'link_open') continue;

      const href = child.attrGet('href');
      if (!href || /^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(href)) continue;
      const rawPath = href.split(/[?#]/, 1)[0];
      const target = posix.normalize(posix.join(posix.dirname(path), decodeURI(rawPath)));
      if (articles.has(target)) {
        const relative = posix.relative(posix.dirname(localArticle(path)), localArticle(target));
        child.attrSet('href', relative + href.slice(rawPath.length));
      }
    }
  }

  return { outline, html: markdown.renderer.render(tokens, markdown.options, env) };
}

function loadEntries() {
  return Promise.all([...articles].map(([path, copy]) => readArticle(path, copy)));
}

export async function loadCatalog() {
  const entries = await loadEntries();
  return entries.map(({ title, path, edition, category }) => ({
    title, edition, category, url: localArticle(path),
    editionName: editions[edition], categoryName: categories[category], inHandbook: true,
  }));
}

export async function loadArticles() {
  return (await loadEntries()).map(entry => ({
    path: entry.path,
    slug: entry.path.replace(/\.md$/, ''),
    title: entry.title,
    copy: entry.copy,
    edition: editions[entry.edition],
    category: categories[entry.category],
    ...renderArticle(entry),
  }));
}
