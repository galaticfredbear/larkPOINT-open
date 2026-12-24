// The page for addresses that don't exist (404.html): swaps the "latest stories" link for the 5 newest stories.
// Built with plain DOM calls (no HTML strings), as the site's security policy requires. If anything fails, the link stays.
(async () => {
  const list = document.getElementById('latest');
  if (!list) return;
  try {
    const response = await fetch('/api/feed?sort=newest', {cache: 'no-store'});
    if (!response.ok) return;
    const {stories} = await response.json();
    const items = (Array.isArray(stories) ? stories : []).slice(0, 5).map(story => {
      const item = document.createElement('li'), a = document.createElement('a');
      a.href = '/story/' + encodeURIComponent(story.id);
      a.textContent = story.title;
      item.append(a);
      return item;
    });
    if (items.length) list.replaceChildren(...items);
  } catch { /* keep the link to the news desk */ }
})();
