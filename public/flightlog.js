// The Flight Log (#log): the page, which shows readers without the tier only what the entries are called; the question
// box; and the editor's writing desk in Review → Supporters. flightlog.js in the Worker has the rules and the data;
// this only draws them. app.js loads it when one of the two is opened, and hands over its own helpers as "tools".
// Entries are the editor's own words, in English, and Review is in English, like the rest of Review.
const LIMITS = {title: 100, text: 8000, question: 280};   // flightlog.js in the Worker checks them
const KINDS = ['note', 'opinion', 'blackbox', 'captain'], DESK_KEY = 'lark-log-desk';
const kindNames = t => ({note: t('Behind the scenes'), opinion: t('Opinion'), blackbox: t('Black Box'), captain: t('Ask the Captain')});
const BLACK_BOX = '## How it was checked\n\n\n## What was left out\n\n';

// The editor's text as the page shows it: paragraphs, "## " headings, "- " lists, "Q: " and "A: ", and https addresses as
// links. It's put together from pieces of plain text, so nothing typed there can turn into anything else.
export function logText(text, {el, outLink}) {
  const nodes = [];
  const fill = (node, line) => {
    let at = 0;
    for (const m of line.matchAll(/https:\/\/[^\s<>"']*[^\s<>"'.,;:!?)\]]/g)) {
      const short = m[0].replace(/^https:\/\/(?:www\.)?/, '').replace(/\/$/, '');
      if (m.index > at) node.append(line.slice(at, m.index));
      node.append(outLink(short.length > 60 ? short.slice(0, 59) + '…' : short, m[0]));
      at = m.index + m[0].length;
    }
    if (at < line.length) node.append(line.slice(at));
    return node;
  };
  let paragraph = null, list = null;
  for (const line of text.split('\n')) {
    const [, mark = '', rest] = /^(## |- |Q: |A: )?(.*)$/.exec(line);
    if (mark !== '- ') list = null;
    if (mark === '- ') {
      if (!list) nodes.push(list = el('ul'));
      list.append(fill(el('li'), rest));
      paragraph = null;
    } else if (mark === '## ' || mark === 'Q: ') {
      nodes.push(fill(el('h3', null, mark === 'Q: ' ? 'logq' : ''), rest));
      paragraph = null;
    } else if (!rest.trim() || /^A:\s*$/.test(line)) paragraph = null;
    else if (paragraph && mark !== 'A: ') { paragraph.append(el('br')); fill(paragraph, rest); }
    else nodes.push(paragraph = fill(el('p'), rest));
  }
  return nodes;
}

export function logPage(data, tools) {
  const {el, block, button, link, outLink, newPanel, t, tf, api, notify, day, when, storyHref, storyLang, preview, entry, seen} = tools, names = kindNames(t);
  const page = el('section', null, 'article flightlog');
  let only = '';   // the kind picked with a chip
  async function act(body, said) {
    try {
      draw(await api('flight-log', body));
      notify(said);
      page.querySelector('[data-focus="ask"]')?.focus();
    } catch (error) { notify(error.message); }
  }
  // While the editor looks at the site as a supporter, nothing is sent.
  const sender = (label, focus, action, cls) => {
    const b = button(label, action, cls);
    if (focus) b.setAttribute('data-focus', focus);
    if (preview) b.disabled = true;
    return b;
  };
  // A Black Box's story: the record LarkPoint kept when the entry was published.
  function record(s) {
    const list = el('dl', null, 'logrecord'), row = (name, ...what) => list.append(el('dt', name), block(el('dd'), ...what));
    row(t('The story'), storyLang(s.live ? link(s.title, storyHref(s.id)) : el('span', s.title)), !s.live && el('span', ' ' + t('This story has left the site: stories stay for 30 days.'), 'muted small-print'));
    row(t('Drafted'), el('span', when(s.drafted)));
    if (s.approved) row(t('Approved by the editor'), el('span', when(s.approved)));
    if (s.corrected) row(t('Corrected'), el('span', when(s.corrected)));
    if (s.sources?.length) row(t('Sources'), block(el('ul'), ...s.sources.map(x => block(el('li'), outLink(x.name, x.url)))));
    return list;
  }
  function item(e, open) {
    const box = el('details', null, 'panel logentry');
    box.setAttribute('id', 'log-' + e.id);
    box.open = open;
    return block(box, block(el('summary'), el('span', names[e.kind], 'tag'), storyLang(el('h2', e.title)), el('span', day(e.at), 'meta')),
      e.kind === 'opinion' && el('p', t('The editor\'s own view. It isn\'t LarkPoint\'s reporting.'), 'logview small-print'),
      e.story && record(e.story), storyLang(block(el('div', null, 'logbody'), ...logText(e.text, tools))),
      e.changed && day(e.changed) !== day(e.at) && el('p', tf('Changed {date}', {date: day(e.changed)}), 'muted small-print'));
  }
  function askPanel({open, you}) {
    if (you?.captain) return block(newPanel(names.captain, 'You\'re the captain, so the questions come to you: they wait in Review.'), block(el('div', null, 'actions'), link('Open the questions', '#review/supporters', 'btn sm')));
    const asked = you?.question, back = asked && sender(t('Take it back'), open ? '' : 'ask', () => act({action: 'unask'}, t('Your question is taken back.')), 'textbtn sm');
    if (!open) return asked ? block(newPanel(names.captain, t('Your question is waiting for the captain.')), Object.assign(el('p', asked.text), {dir: 'auto', translate: false}), block(el('div', null, 'actions'), back)) : null;
    const box = Object.assign(el('textarea'), {rows: 3, maxLength: LIMITS.question, value: asked?.text || '', dir: 'auto', translate: false});
    box.setAttribute('data-field', 'question');
    return block(newPanel(names.captain, asked ? t('Your question is waiting for the captain.') : ''),
      block(el('div', null, 'form'), block(el('label'), el('span', t('Your question')), box)),
      el('p', t('One question at a time. The captain answers some of them here each month, without your name.'), 'muted small-print'),
      block(el('div', null, 'actions'), sender(asked ? t('Change my question') : t('Send my question'), 'ask', () => act({action: 'ask', question: box.value}, t('Sent to the captain.')), asked ? 'btn' : 'primary'), back));
  }
  function draw(now) {
    const {open, entries, you} = now, kinds = KINDS.filter(k => entries.some(e => e.kind === k)), shown = only ? entries.filter(e => e.kind === only) : entries;
    const first = shown.some(e => e.id === entry) ? entry : shown[0]?.id;
    const chips = open && kinds.length > 1 && block(el('div', null, 'chips'), ...['', ...kinds].map(k => {
      const chip = button(k ? names[k] : t('All'), () => { only = k; draw(now); page.querySelector(`[data-focus="kind-${k}"]`)?.focus(); }, 'chip');
      chip.setAttribute('aria-pressed', String(k === only));
      chip.setAttribute('data-focus', 'kind-' + k);
      return chip;
    }));
    page.replaceChildren(...[link(t('← News desk'), '#feed', 'crumb'), el('div', t('Falcon-15 and up'), 'eyebrow'), el('h1', t('Flight Log'), 'storytitle'),
      el('p', t('What was built, what broke, how a story was checked, and what supporters asked. The news itself is the same for everyone.'), 'deck'),
      preview && el('p', 'Preview: this is what that tier sees. Nothing you press here is sent.', 'muted small-print'), chips,
      !entries.length && el('p', t('The first entry is on the runway. Come back soon.'), 'muted'),
      ...(open ? shown.map(e => item(e, e.id === first)) : [entries.length > 0 && block(el('ul', null, 'loglocked'), ...entries.map(e => block(el('li'), el('span', names[e.kind], 'tag'), storyLang(el('strong', e.title)), el('span', day(e.at), 'meta'))))]),
      !open && block(el('p', null, 'crewjoin'), el('span', t('The Flight Log comes with the Falcon-15, Eagle-20 and Macaw-50 tiers.') + ' '), link(t('Tiers and perks'), '#support')),
      askPanel(now)].filter(Boolean));
  }
  draw(data);
  if (data.open && data.entries.length) seen(data.entries[0].id);
  return page;
}

// ---- Review → Supporters: write an entry, answer the questions, and change or take down what's there.
export function logPanels(data, tools) {
  const {el, block, button, link, newPanel, api, notify, render, when, confirm, storage, month} = tools, names = kindNames(s => s);
  const desk = {id: null, published: false, questions: []}, status = el('p', null, 'muted small-print'), actions = el('div', null, 'actions'), preview = el('div'), asked = el('div');
  status.setAttribute('role', 'status');
  const field = (name, node, more) => { Object.assign(node, more).setAttribute('data-field', name); node.addEventListener('input', () => keep()); return node; };
  const kind = field('kind', block(el('select'), ...KINDS.map(k => Object.assign(el('option', names[k]), {value: k}))), {value: 'note'});
  const title = field('title', el('input'), {type: 'text', maxLength: LIMITS.title, autocomplete: 'off'}), story = field('story', el('input'), {type: 'text', maxLength: 200, autocomplete: 'off'});
  const text = field('text', el('textarea'), {rows: 14, maxLength: LIMITS.text}), storyLabel = block(el('label'), el('span', 'The story it\'s about (its number or address)'), story);
  // What's typed stays in this browser until it's saved, so a reload loses nothing.
  function keep() {
    const now = {...desk, kind: kind.value, title: title.value, story: story.value, text: text.value};
    try { if (now.title.trim() || now.text.trim()) storage.setItem(DESK_KEY, JSON.stringify(now)); else storage.removeItem(DESK_KEY); } catch { /* nothing kept */ }
  }
  const forget = () => { try { storage.removeItem(DESK_KEY); } catch { /* nothing kept */ } };
  function put(on = {}) {
    Object.assign(desk, {id: on.id ?? null, published: Boolean(on.published), questions: on.questions || []});
    kind.value = on.kind || 'note'; title.value = on.title || ''; story.value = on.story || ''; text.value = on.text || '';
    preview.replaceChildren();
    show();
  }
  function show() {
    storyLabel.hidden = kind.value !== 'blackbox';
    actions.replaceChildren(...[button(desk.published ? 'Publish the changes' : 'Publish', () => save(true), 'primary'), !desk.published && button('Save as a draft', () => save(false)),
      button('Preview', () => preview.replaceChildren(block(el('div', null, 'logbody'), ...logText(text.value, tools)))), button('Start over', () => {
        if ((title.value.trim() || text.value.trim()) && !confirm('Empty the writing desk? What isn\'t saved is gone.')) return;
        forget(); status.textContent = ''; put(); questions();
      }, 'textbtn')].filter(Boolean));
  }
  async function save(publish) {
    const typed = kind.value === 'blackbox' ? story.value.trim() : '', number = typed ? Number(/(?:\/story\/|^)(\d{1,12})(?=\D|$)/.exec(typed)?.[1] || 0) : null;
    if (number === 0) return notify('Type the story\'s number, or paste its address.');
    if (publish && !confirm(desk.published ? 'Publish the changes? Supporters see them right away.' : 'Publish this entry? Falcon-15 supporters and up see it right away, with a line on their news desk.')) return;
    await api('review', {action: 'logsave', id: desk.id, kind: kind.value, title: title.value, text: text.value, story: number, questions: kind.value === 'captain' ? desk.questions : [], publish});
    forget();
    notify(publish ? 'It\'s up in the Flight Log.' : 'Saved as a draft.');
    await render();
  }
  kind.addEventListener('change', () => { if (kind.value === 'blackbox' && !text.value.trim()) text.value = BLACK_BOX; show(); });
  function questions() {
    asked.replaceChildren(...data.questions.map(q => {
      const used = desk.questions.includes(q.id), add = button(used ? 'In the answers' : 'Put it in the answers', () => {
        if (kind.value !== 'captain' && text.value.trim() && !confirm('There\'s something else on the writing desk. Add this question to it anyway?')) return;
        kind.value = 'captain';
        if (!title.value.trim()) title.value = `Ask the Captain, ${month}`;
        text.value = `${text.value.trim() ? text.value.replace(/\n+$/, '') + '\n\n' : ''}Q: ${q.text}\nA: `;
        desk.questions.push(q.id);
        show(); keep(); questions();
        text.focus();
      }, 'btn sm');
      add.disabled = used;
      return block(el('div', null, 'crewsettle'), Object.assign(el('p', q.text), {dir: 'auto'}), el('p', `${q.username} · ${when(q.asked)}`, 'meta'), block(el('div', null, 'actions'), add, button('Set aside', async () => {
        if (!confirm('Set this question aside? It\'s deleted, and they can ask another one.')) return;
        await api('review', {action: 'logskip', question: q.id});
        await render();
      }, 'textbtn sm')));
    }));
  }
  const ask = (question, body) => async () => { if (confirm(question)) { await api('review', body); await render(); } };
  const rows = data.entries.map(e => block(el('div', null, 'crewsettle'), el('h3', e.title), block(el('p'), el('span', names[e.kind], 'tag'), el('span', e.published ? ` Published ${when(e.published)}` : ` Draft, saved ${when(e.changed)}`, 'meta')),
    block(el('div', null, 'actions'), button('Change', () => {
      if ((title.value.trim() || text.value.trim()) && !confirm('Replace what\'s on the writing desk? What isn\'t saved there is gone.')) return;
      put({...e, story: e.story ? String(e.story.id) : ''});
      questions();
      title.focus();
    }, 'btn sm'), e.published && link('See it', '#log/' + e.id, 'btn sm'),
    e.published ? button('Take down', ask(`Take "${e.title}" down? It goes back to being a draft.`, {action: 'logdown', id: e.id}), 'textbtn sm')
      : button('Delete', ask(`Delete the draft "${e.title}" for good?`, {action: 'logdelete', id: e.id}), 'textbtn sm'))));
  let left = null;
  try { left = JSON.parse(storage.getItem(DESK_KEY)); } catch { /* nothing kept */ }
  put(left || {});
  if (left) status.textContent = 'This is from last time, kept in this browser. It isn\'t saved yet.';
  questions();
  const n = data.questions.length;
  return [block(newPanel('Write in the Flight Log', 'For Falcon-15 supporters and up. Everyone else only sees the title. An opinion piece is labeled Opinion by itself.'), status,
    block(el('div', null, 'form'), block(el('label', null, 'sortlabel'), el('span', 'What it is'), kind), storyLabel, block(el('label'), el('span', 'Title'), title), block(el('label'), el('span', 'Text'), text),
      el('p', 'An empty line starts a new paragraph. Start a line with ## for a heading, - for a list, or Q: and A: for a question and its answer. Web addresses become links.', 'muted small-print'), actions), preview),
  block(newPanel(`Ask the Captain (${n} ${n === 1 ? 'question' : 'questions'})`, n ? 'Pick the ones to answer, write the answers above, then publish them together. Names are never printed.' : 'No questions waiting.'), asked),
  rows.length > 0 && block(newPanel('Drafts and entries'), ...rows)].filter(Boolean);
}
