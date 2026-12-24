// The Flight Crew (#crew): the page everyone can open, with the vote, the wall and what past votes decided, and the
// editor's part of Review → Supporters. crew.js in the Worker has the rules and the data; this only draws them. app.js
// loads it when one of the two is opened, and hands over its own helpers as "tools". Review is in English, like the
// rest of Review.
const SKY_MOST = 60;   // stars in the picture: the newest ones. The list under it has everyone.
const STAR = 'M0-10Q1.7-1.7 10 0Q1.7 1.7 0 10Q-1.7 1.7-10 0Q-1.7-1.7 0-10Z';
const STAR_COLORS = {eagle: '#ff9fd8', macaw: 'url(#crew-rainbow)', phoenix: '#c9a7ff'};
const RAINBOW = ['#ff6b6b', '#ffb35c', '#ffe45c', '#6be37a', '#5cc8ff', '#b48cff'];
const LIMITS = {name: 16, star: 24, line: 50, choice: 80}, CHOICES = 5, DAYS = [3, 7, 14, 21, 28];   // crew.js in the Worker checks them

// The picture: one star for each crew member, joined in the order they came aboard, over a faint eagle. The same stars
// always land in the same places. Only decoration, because the list says it all.
export function crewSky(stars, {svgEl, birdShapes, width}) {
  const shown = stars.slice(-SKY_MOST), W = width < 700 ? 400 : 780, H = 230, edge = 40, step = (W - 2 * edge) / Math.max(1, shown.length);
  const seed = text => [...text].reduce((n, c) => (n * 31 + c.codePointAt(0)) % 9973, 7);
  const spots = shown.map((s, i) => {
    const n = seed(`${s.star}${s.name}${i}`);
    return [Math.round(edge + step * (i + .5) + (n % 100 - 50) / 100 * step * .5), 40 + n % (H - 95)];
  });
  const svg = svgEl('svg', {viewBox: `0 0 ${W} ${H}`, class: 'crewsky', 'aria-hidden': 'true', focusable: 'false'}), defs = svgEl('defs'), rainbow = svgEl('linearGradient', {id: 'crew-rainbow'});
  rainbow.append(...RAINBOW.map((color, i) => svgEl('stop', {offset: i / (RAINBOW.length - 1), 'stop-color': color})));
  defs.append(rainbow);
  const art = svgEl('g', {transform: `translate(${W / 2 - 108} ${H / 2 - 108}) scale(9)`, opacity: .1});
  art.append(...birdShapes('eagle', '#fff'));
  svg.append(defs, svgEl('rect', {width: W, height: H, fill: '#0d0c1f'}), art,
    // Small stars behind, spread evenly (the steps are the usual ones for that, from the plastic number).
    ...Array.from({length: Math.round(W / 10)}, (_, i) => svgEl('circle', {cx: Math.round((i + 1) * .7549 % 1 * W), cy: Math.round((i + 1) * .5698 % 1 * H), r: .6 + i % 3 * .3, fill: '#fff', opacity: .22 + i % 4 * .11})));
  if (spots.length > 1) svg.append(svgEl('polyline', {points: spots.map(p => p.join(',')).join(' '), class: 'skyline', fill: 'none', stroke: '#a99cff', 'stroke-width': 1.6, opacity: .55}));
  shown.forEach((s, i) => {
    const [x, y] = spots[i], star = svgEl('g', {class: `skystar twinkle${i % 4}${s.mine ? ' mine' : ''}`, transform: `translate(${x} ${y})`}), big = (.95 + Math.min(8, s.feathers || 0) * .08) * (step < 30 ? .7 : 1);
    if (s.mine) star.append(svgEl('circle', {r: 15 * big, fill: 'none', stroke: '#ffe08a', 'stroke-width': 1.6}));
    star.append(svgEl('path', {d: STAR, fill: STAR_COLORS[s.bird] || '#fff', transform: `scale(${big.toFixed(2)})`}));
    svg.append(star);
    if (step < 100) return;
    const half = [...s.star].length * 3.9 + 8, name = svgEl('text', {x: Math.round(Math.min(Math.max(x, half), W - half)), y: y + 28, 'text-anchor': 'middle', 'font-size': 13, fill: '#e7dfff'});
    name.textContent = s.star;
    svg.append(name);
  });
  return svg;
}
// People's own words: never machine-translated, and drawn right to left when they are.
const own = node => Object.assign(node, {dir: 'auto', translate: false});

export function crewPage(data, tools) {
  const {el, block, button, link, svgEl, newPanel, t, tf, api, notify, day, birdBadge, storyHref, storyLang, confirm, preview, username} = tools;
  const page = el('section', null, 'article crew'), question = poll => (poll.kind === 'tool' ? t('What should LarkPoint build next?') : t('What should LarkPoint dig into next?'));
  // The answer to a vote or a star is the page's new data. Focus goes back to the button that was pressed.
  async function act(body, said, focus) {
    try {
      const next = await api('crew', body);
      if (body.action === 'vote') tools.voted?.();
      draw(next);
      notify(said);
      page.querySelector(`[data-focus="${focus}"]`)?.focus();
    } catch (error) { notify(error.message); }
  }
  // While the editor looks at the site as a supporter, nothing is sent.
  const sender = (label, focus, action, cls) => {
    const b = button(label, action, cls);
    b.setAttribute('data-focus', focus);
    if (preview) b.disabled = true;
    return b;
  };
  function votePanel({poll, you}) {
    const box = newPanel(t('The vote'));
    if (!poll) return block(box, el('p', t('No vote is open right now. The next one will perch here.'), 'muted'));
    const date = day(poll.closes), rule = poll.kind === 'topic' && el('p', t('Whatever wins still needs two independent sources, like any story.'), 'muted small-print');
    if (!you?.crew || you.owner) return block(box, el('h3', question(poll)), block(el('ul', null, 'crewchoices'), ...poll.choices.map(c => storyLang(el('li', c)))),
      el('p', you?.owner ? `You opened this one, captain. Your say comes if it's a tie. It closes on ${date}.` : tf('The crew is voting until {date}. The result lands here.', {date}), 'muted'), rule);
    const ballot = block(el('fieldset', null, 'choices'), el('legend', question(poll)));
    const picks = poll.choices.map((text, i) => {
      const pick = Object.assign(el('input'), {type: 'radio', name: 'crew-vote', value: String(i), checked: poll.mine === i});
      ballot.append(block(el('label', null, 'check'), pick, storyLang(el('span', text))));
      return pick;
    });
    const voted = poll.mine !== undefined;
    return block(box, block(el('div', null, 'form'), ballot), block(el('div', null, 'actions'), sender(voted ? t('Change my vote') : t('Cast my vote'), 'vote', () => {
      const choice = picks.findIndex(p => p.checked);
      return choice < 0 ? notify(t('Pick one first.')) : act({action: 'vote', poll: poll.id, choice}, t('Your vote is in.'), 'vote');
    }, voted ? 'btn' : 'primary')),
    el('p', voted ? tf('Your vote is in. You can change it until {date}. The count stays sealed until then.', {date})
      : tf('One vote each, until {date}. The count stays sealed until then.', {date}), 'muted small-print'), rule);
  }
  // The ballot seat: one topic for a later vote, which only the editor sees.
  function ideaPanel({you}) {
    const idea = you?.idea, back = idea && sender(t('Take it back'), 'idea-back', () => act({action: 'unidea'}, t('Your topic is taken back.'), 'idea'), 'textbtn sm');
    if (!you?.crew || you.owner) return back ? block(newPanel(t('Your topic')), own(el('p', idea)), back) : null;
    const topic = own(Object.assign(el('input'), {type: 'text', value: idea || '', maxLength: LIMITS.choice, autocomplete: 'off'}));
    topic.setAttribute('data-field', 'topic');
    return block(newPanel(t('Suggest a topic'), idea ? t('Your topic is with the editor, for a later vote.') : t('Something LarkPoint should dig into? The editor can put it in a later vote.')),
      block(el('div', null, 'form'), block(el('label'), el('span', t('Your topic')), topic)),
      block(el('div', null, 'actions'), sender(idea ? t('Change my topic') : t('Send my topic'), 'idea', () => act({action: 'idea', topic: topic.value}, t('Sent to the editor.'), 'idea'), idea ? 'btn' : 'primary'), back));
  }
  function starPanel({you}) {
    const star = you?.star, up = star?.shown || star?.waiting;
    const down = up && sender(t('Take my star down'), 'star', () => confirm(t('Take your star down? You can hang a new one any time.')) && act({action: 'unstar'}, t('Your star is down.'), 'star'), 'textbtn sm');
    if (!you?.crew) return up ? block(newPanel(t('Your star'), t('Your star is resting. It comes back with your membership.')), down) : null;
    const now = star?.waiting || star?.shown || {name: [...username].slice(0, LIMITS.name).join(''), star: '', line: ''}, boxes = {}, fields = el('div', null, 'form');
    const box = newPanel(t('Your star'), you.owner ? 'Nobody checks the captain, so your star goes up right away.'
      : star?.waiting ? star.shown ? t('Your change is waiting for a quick look by the editor. Until then the old star stays up.') : t('Your star is waiting for a quick look by the editor.')
        : star?.declined ? t('The editor passed on that one. Try other words.') : '');
    for (const [key, label] of [['name', t('Your name on the wall')], ['star', t('Your star\'s name')], ['line', t('A short line, if you like')]]) {
      boxes[key] = own(Object.assign(el('input'), {type: 'text', value: now[key], maxLength: LIMITS[key], autocomplete: 'off'}));
      fields.append(block(el('label'), el('span', label), boxes[key]));
    }
    return block(box, fields, el('p', t('Everyone can see it once it\'s up. Plain words, no links.'), 'muted small-print'),
      block(el('div', null, 'actions'), sender(up ? t('Send the change') : t('Hang my star'), 'star', () => act({action: 'star', name: boxes.name.value, star: boxes.star.value, line: boxes.line.value},
        you.owner ? 'Your star is up.' : t('Sent. It goes up once the editor has seen it.'), 'star'), up ? 'btn' : 'primary'), down));
  }
  function wallPanel(stars) {
    const box = block(el('section', null, 'crewpart'), el('h2', t('The wall')), el('p', t('One star for each crew member who wants one, joined in the order they came aboard.'), 'muted'));
    if (!stars.length) return block(box, el('p', t('No stars yet. The first one gets the whole sky.')));
    const list = el('ul', null, 'crewwall');
    for (const s of stars) {
      const icon = svgEl('svg', {viewBox: '-10 -10 20 20', class: 'crewicon', 'aria-hidden': 'true', focusable: 'false'});
      icon.append(svgEl('path', {d: STAR}));
      list.append(block(el('li', null, 'crewstar' + (s.mine ? ' crewmine' : '')), icon, block(el('div'), own(el('strong', s.star)),
        block(el('p', null, 'crewname'), own(el('span', s.name)), birdBadge(s.bird, {feathers: s.feathers || 0}), s.mine && el('span', t('You'), 'tag')), s.line && own(el('p', s.line, 'crewline')))));
    }
    return block(box, list);
  }
  function pastPanel(past) {
    if (!past.length) return null;
    const list = el('ol', null, 'crewpast');
    for (const poll of past) {
      const top = Math.max(...poll.totals), tie = poll.totals.filter(n => n === top).length > 1, counts = el('ul', null, 'crewcounts');
      poll.choices.forEach((text, i) => {
        const n = poll.totals[i], bars = svgEl('svg', {viewBox: '0 0 100 4', preserveAspectRatio: 'none', class: 'crewbars', 'aria-hidden': 'true', focusable: 'false'});
        bars.append(svgEl('rect', {width: 100, height: 4, class: 'crewtrack'}), svgEl('rect', {width: top ? Math.round(100 * n / top) : 0, height: 4, class: 'crewbar'}));
        counts.append(block(el('li', null, i === poll.pick ? 'won' : ''), storyLang(el('span', text)), ' ', el('span', tf(n === 1 ? '{n} vote' : '{n} votes', {n}), 'muted'), ' ',
          i === poll.pick && el('span', tie ? t('The captain\'s pick') : t('The crew\'s pick'), 'tag'), bars));
      });
      list.append(block(el('li', null, 'crewresult'), el('h3', question(poll)), el('p', tf('Closed {date}', {date: day(poll.closed)}), 'muted small-print'), counts,
        poll.pick === null && el('p', top ? t('It\'s a tie, so the captain picks.') : t('Nobody voted, so the captain picks.')),
        poll.story && block(el('p'), el('span', t('The story that came of it:') + ' '), storyLang(link(poll.story.title, storyHref(poll.story.id))))));
    }
    return block(el('section', null, 'crewpart'), el('h2', t('Past votes')), list);
  }
  function draw(next) {
    page.replaceChildren(...[link(t('← News desk'), '#feed', 'crumb'), el('div', t('Eagle-20 and up'), 'eyebrow'), el('h1', t('Flight Crew'), 'storytitle'), crewSky(next.stars, tools),
      el('p', t('The supporters who help steer LarkPoint. They vote on what it looks into next, and each of them can hang a star up here.'), 'deck'),
      preview && el('p', 'Preview: this is what that tier sees. Nothing you press here is sent.', 'muted small-print'),
      votePanel(next), ideaPanel(next), starPanel(next), wallPanel(next.stars), pastPanel(next.past),
      !next.you?.crew && block(el('p', null, 'crewjoin'), el('span', t('A vote and a star come with the Eagle-20 and Macaw-50 tiers.') + ' '), link(t('Tiers and perks'), '#support'))].filter(Boolean));
  }
  draw(data);
  return page;
}

// Review → Supporters: open, close and settle votes, with the crew's own topics at hand, add the story that came of one, and
// check stars.
export function crewPanels(data, tools) {
  const {el, block, button, newPanel, api, notify, confirm, render, day} = tools;
  const send = async body => { await api('review', body); await render(); }, sure = (question, body) => async () => { if (confirm(question)) await send(body); };
  const pick = (options, chosen) => { const s = el('select'); s.append(...options.map(([value, label]) => Object.assign(el('option', label), {value, selected: value === chosen}))); s.value = String(chosen); return s; };
  const labeled = (label, control) => block(el('label'), el('span', label), control);
  const text = (max, value = '') => Object.assign(el('input'), {type: 'text', maxLength: max, value, autocomplete: 'off'});
  const about = kind => (kind === 'tool' ? 'What should LarkPoint build next?' : 'What should LarkPoint dig into next?');
  // The topics the crew suggested. While the form for a vote is there, one tap puts a topic in its next empty choice.
  function ideas(boxes) {
    if (!data.ideas?.length) return null;
    return block(el('div', null, 'crewideas'), el('h3', 'From the crew'), ...data.ideas.map(i => block(el('div', null, 'crewsettle'), own(el('p', i.topic)), el('p', i.username, 'meta'), block(el('div', null, 'actions'),
      boxes && button('Use it', () => {
        if (boxes.some(b => b.value.trim().toLowerCase() === i.topic.toLowerCase())) return;
        const free = boxes.find(b => !b.value.trim());
        if (free) free.value = i.topic; else notify('All five choices are taken. Empty one first.');
      }, 'btn sm'), button('Set aside', () => send({action: 'crewidea', idea: i.id}), 'textbtn sm')))));
  }
  function vote() {
    const {poll} = data;
    if (poll) return block(newPanel('Flight Crew vote', `${about(poll.kind)} ${poll.voted} ${poll.voted === 1 ? 'vote' : 'votes'} so far, sealed until it closes: it closes ${day(poll.closes)}.`),
      block(el('ul', null, 'crewchoices'), ...poll.choices.map(c => el('li', c))),
      block(el('div', null, 'actions'), button('Close it now and count', sure('Close this vote now? The count shows to everyone right away.', {action: 'crewclose', poll: poll.id}), 'btn sm'),
        button('Take it down', sure('Take this vote down? Its votes are deleted, and nothing about it stays on the page.', {action: 'crewdrop', poll: poll.id}), 'textbtn sm')), ideas());
    const kind = pick([['topic', 'What to dig into next'], ['tool', 'What to build next']], 'topic'), days = pick(DAYS.map(d => [d, `${d} days`]), 14), choices = Array.from({length: CHOICES}, () => text(LIMITS.choice));
    return block(newPanel('Open a Flight Crew vote', 'Eagle-20 and Macaw-50 supporters get one vote each, and see a line on their news desk until they vote. Only offer choices you\'d really do. A topic still needs two independent sources, like any story. You see how many voted, and for what only once it closes.'),
      block(el('div', null, 'form'), labeled('The question', kind), ...choices.map((box, i) => labeled(`Choice ${i + 1}${i > 1 ? ' (optional)' : ''}`, box)), labeled('Open for', days),
        block(el('div', null, 'actions'), button('Open the vote', () => send({action: 'crewopen', kind: kind.value, choices: choices.map(c => c.value), days: Number(days.value)}), 'primary'))), ideas(choices));
  }
  function closed() {
    if (!data.past.length) return null;
    const box = newPanel('Past votes');
    for (const poll of data.past) {
      const story = text(200, poll.storyId ? String(poll.storyId) : '');
      story.setAttribute('data-story', poll.id);
      box.append(block(el('div', null, 'crewsettle'), el('h3', `${about(poll.kind)} Closed ${day(poll.closed)}`),
        block(el('ul', null, 'crewchoices'), ...poll.choices.map((c, i) => el('li', `${c}: ${poll.totals[i]}${i === poll.pick ? ' (picked)' : ''}`))),
        poll.tied.length > 0 && el('p', Math.max(...poll.totals) ? 'It\'s a tie, so it\'s yours to settle:' : 'Nobody voted, so it\'s yours to settle:'),
        poll.tied.length > 0 && block(el('div', null, 'actions'), ...poll.tied.map(i => button(`Pick “${poll.choices[i]}”`, () => send({action: 'crewpick', poll: poll.id, choice: i}), 'btn sm'))),
        block(el('div', null, 'form'), labeled('The story that came of it (its number or address; empty for none)', story)),
        block(el('div', null, 'actions'), button('Save the story', () => {
          const typed = story.value.trim(), id = /(?:\/story\/|^)(\d{1,12})(?=\D|$)/.exec(typed)?.[1];
          return typed && !id ? notify('Type the story\'s number, or paste its address.') : send({action: 'crewstory', poll: poll.id, story: id ? Number(id) : null});
        }, 'btn sm'))));
    }
    return box;
  }
  const words = s => block(el('p', null, 'crewwords'), own(el('strong', s.star)), ' · ', own(el('span', s.name)), s.line && ' · ', s.line && own(el('span', s.line)));
  function stars() {
    const box = newPanel(`Stars to check (${data.waiting.length})`, 'Stars for the Flight Crew wall, which everyone can see. Nothing goes up until you approve it.');
    if (!data.waiting.length) box.append(el('p', 'No stars waiting.', 'muted'));
    for (const s of data.waiting) box.append(block(el('div', null, 'crewsettle'), el('p', s.username, 'meta'), words(s.text), s.shown && block(el('div', null, 'muted small-print'), el('span', 'On the wall now:'), words(s.shown)),
      block(el('div', null, 'actions'), button('Approve', () => send({action: 'crewstar', username: s.username, approve: true, text: s.text}), 'primary'), button('Decline', () => send({action: 'crewstar', username: s.username, approve: false, text: s.text}), 'btn'))));
    return box;
  }
  function wall() {
    if (!data.up.length) return null;
    const box = block(el('details', null, 'panel'), el('summary', `On the wall (${data.up.length})`));
    for (const s of data.up) box.append(block(el('div', null, 'crewsettle'), el('p', s.username, 'meta'), words(s.shown), button('Take down', sure(`Take ${s.username}'s star down?`, {action: 'crewstardown', username: s.username}), 'textbtn sm')));
    return box;
  }
  // What needs the editor comes first.
  return (data.waiting.length ? [stars(), vote(), closed(), wall()] : [vote(), closed(), stars(), wall()]).filter(Boolean);
}
