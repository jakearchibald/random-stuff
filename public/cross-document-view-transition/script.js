// Loaded as a classic script in the <head> of every page, so the pagereveal listener is added
// before the first render.

// In a real site this small script should be inlined.

const root = new URL('./', document.currentScript.src).pathname;
const thumbnailsKey = 'cat-thumbnails';

const isIndex = (url) => new URL(url).pathname === root;

/** The view transition types for a navigation between two pages of this demo. */
function getTypes(activation) {
  const { from, entry, navigationType } = activation;
  if (!from?.url || !entry?.url) return [];

  const fromIndex = isIndex(from.url);
  const toIndex = isIndex(entry.url);

  if (fromIndex && !toIndex) return ['index-to-cat'];
  if (!fromIndex && toIndex) return ['cat-to-index'];
  if (fromIndex && toIndex) return [];

  const backwards = navigationType === 'traverse' && entry.index < from.index;
  return ['cat-to-cat', backwards ? 'backwards' : 'forwards'];
}

addEventListener('pageswap', (event) => {
  const activation = event.activation;
  if (!activation) return;

  // Leaving the index for a cat page: remember which thumbnail images were used, so the cat page
  // can show the right one while its full image loads.
  if (isIndex(location.href) && !isIndex(activation.entry.url)) {
    const thumbnails = {};
    for (const link of document.querySelectorAll('.cat-menu a')) {
      thumbnails[new URL(link.href).pathname] =
        link.querySelector('img').currentSrc;
    }
    sessionStorage.setItem(thumbnailsKey, JSON.stringify(thumbnails));
  }

  if (!event.viewTransition) return;

  for (const type of getTypes(activation)) {
    event.viewTransition.types.add(type);
  }
});

addEventListener('pagereveal', (event) => {
  if (!isIndex(location.href)) showThumbnailPlaceholder();

  const activation = navigation.activation;
  if (!event.viewTransition || !activation) return;

  // Types don't carry over from the old page, so they're set again here.
  for (const type of getTypes(activation)) {
    event.viewTransition.types.add(type);
  }
});

/**
 * If the index recorded the thumbnail it showed for this cat, display it over the full image
 * until that loads, then fade it out.
 */
function showThumbnailPlaceholder() {
  const img = document.getElementById('cat-pic');
  // The page uses <link rel=expect> to ensure this has parsed, but be defensive.
  if (!img || (img.complete && img.naturalWidth)) return;

  const thumbnails = JSON.parse(sessionStorage.getItem(thumbnailsKey) || '{}');
  const thumbnailSrc = thumbnails[location.pathname];
  if (!thumbnailSrc) return;

  const placeholder = new Image();
  placeholder.className = 'cat-pic-placeholder';
  placeholder.alt = '';
  // It's already in the cache, so try to have it ready for the first frame.
  placeholder.decoding = 'sync';
  placeholder.src = thumbnailSrc;
  img.after(placeholder);

  img
    .decode()
    .then(
      () =>
        placeholder.animate(
          { opacity: [1, 0] },
          { duration: 300, easing: 'ease' },
        ).finished,
    )
    .catch(() => {})
    .finally(() => placeholder.remove());
}
