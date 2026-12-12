function syncArticleMedia() {
  for (const image of document.querySelectorAll<HTMLImageElement>('.prose [data-article-media] > img')) {
    if (!image.complete) image.parentElement?.setAttribute('aria-busy', 'true');
  }
}

function settleArticleMedia(event: Event) {
  const image = event.target;
  if (image instanceof HTMLImageElement && image.parentElement?.hasAttribute('data-article-media')) {
    image.parentElement.removeAttribute('aria-busy');
  }
}

// Capture image events because they do not bubble through the article.
document.addEventListener('load', settleArticleMedia, true);
document.addEventListener('error', settleArticleMedia, true);
syncArticleMedia();
document.addEventListener('astro:after-swap', syncArticleMedia);
