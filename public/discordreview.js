// Review → Post to Discord: the owner's page for Ping Perch and Correction Siren. discord.js (in the Worker) has the
// rules and the data; this only draws it. app.js loads it when the tab is opened, so readers never download it, and hands
// over its own helpers as "tools". Owner only, so it's in English like the rest of Review.
export const gapText = n => (n === 1 ? '1 minute' : `${n} minutes`);
export const pingText = n => (n < 0 ? 'Never' : n === 0 ? 'Every story' : `Once every ${n === 60 ? 'hour' : n > 60 ? `${n / 60} hours` : `${n} minutes`} per role`);
export const bigText = n => (n ? `${n} or more newsrooms carry it` : 'Only the ones I send myself');
export const STATUS = {waiting: 'Waiting', sending: 'Sending', posted: 'Posted', failed: 'Didn\'t go out', unsure: 'May have gone out'};
const BADGE = {posted: 'posted', failed: 'failed', unsure: 'failed', waiting: 'skipped', sending: 'skipped'};
const HOOK = {saved: ['Saved', 'posted'], wrong: ['Not a webhook address', 'failed'], missing: ['Not saved', 'skipped']};
// What pressing "Post to #breaking" promises: one goes out a minute, so several in a row take a while. held: until when
// nothing goes out, or null.
const lineText = (ahead, held) => (held ? `It's in line, and goes out ${held}.` : !ahead ? 'It goes to #breaking within a minute.'
  : `It's in line: ${ahead} ahead, one a minute. It goes out in about ${ahead + 1} minutes.`);
const MENTION = 'Allow anyone to @mention this role';
const WAITS = {breaking: '6 hours', corrections: 'a week'};   // how long a post may wait for a fixed webhook (discord.js); others: a day
const GROUPS = [['topic', 'Topics'], ['us', 'U.S. & World tags'], ['ca', 'California tags']];
const list = names => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]);
const silentRoles = names => `Discord can't ping ${list(names)}. In Discord: Server Settings → Roles → open ${names.length > 1 ? 'each one' : 'it'} → turn on "${MENTION}". If that's on already, check that the ID here is that role's own.`;

// A pasted list of roles: {found: {key: ID}, missed: [the lines it didn't know]}. One role per line, its name and its ID in
// any order and with any marks around them, or the ID on the line under its name. Lines without a number are headings. A
// topic and a tag can share a name (Sports, the same stories): one line fills both, two lines one each.
const bare = text => text.toLowerCase().replace(/^\s*\d{1,3}[.)]\s/, '').replace(/\bu\.s\./g, 'us').replace(/[^a-z0-9]+/g, ' ').replace(/\b(?:and|roles?|ids?|tags?)\b/g, ' ').replace(/\s+/g, ' ').trim();
export function readRoles(text, roles) {
  const boxes = {}, ids = {}, missed = [], found = {};
  for (const {key, role} of roles) (boxes[bare(role)] ||= []).push(key);
  let above = '';
  for (const line of text.split(/\r?\n/).map(l => l.trim()).filter(Boolean)) {
    const id = /(?:^|\D)(\d{17,20})(?!\d)/.exec(line)?.[1], own = bare(id ? line.replace(id, ' ') : line), name = id && !own ? above : own;
    if (id && boxes[name] && (ids[name] ||= []).length < boxes[name].length) ids[name].push(id);
    else if (/\d/.test(line)) missed.push(line);
    above = id ? '' : own;
  }
  for (const [name, given] of Object.entries(ids)) boxes[name].forEach((key, i) => { if (given.length) found[key] = given[Math.min(i, given.length - 1)]; });
  return {found, missed};
}

export function discordPanels(d, {el, block, button, link, outLink, api, notify, render, caTime}) {
  const say = (text, cls) => el('p', text, cls), hook = key => d.channels.find(c => c.key === key), roleNames = keys => [...new Set(keys.map(key => d.roles.find(r => r.key === key)?.role).filter(Boolean))];
  const press = async (body, done) => { const r = await api('discord', body); notify(typeof done === 'function' ? done(r) : done); await render(); };
  const panel = (title, ...parts) => block(el('section', null, 'panel bsky'), el('h2', title), ...parts);
  const steps = (title, ...lines) => block(el('details'), el('summary', title), block(el('ol'), ...lines.map(line => el('li', line))));
  const choice = (label, list, words, now, save) => {
    const box = el('select');
    for (const n of list) box.append(Object.assign(el('option', words(n)), {value: String(n), selected: n === now}));
    box.addEventListener('change', () => save(box));
    return [block(el('label', null, 'sortlabel'), el('span', label), box), box];
  };
  // One of the two switches: a button, or what to save in Cloudflare first.
  const toggle = (name, action, key, question) => {
    const on = d[action] > 0, {state, channel, secret} = hook(key);
    if (!on && state !== 'saved') return say(`${name} needs a webhook for #${channel} first: save it in Cloudflare as ${secret} (see Webhooks below).`, 'warn');
    return button(`Switch ${on ? 'off' : 'on'} ${name}`, async () => {
      if (on || confirm(question)) await press({action, on: !on}, `${name} is ${on ? 'off' : 'on'}.`);
    }, on ? '' : 'primary');
  };
  const stopped = keys => keys.map(hook).filter(c => c.stopped).map(c => say(`#${c.channel} stopped ${caTime(c.stopped.at)}: ${c.stopped.why} Its posts wait for up to ${WAITS[c.key] || 'a day'}. Fix the webhook, then press Check connections.`, 'warn'));
  const wait = d.pause && say(`${d.pause.why} Posts wait until ${caTime(d.pause.until)}, then go on by themselves.`, 'warn');

  // ---- Ping Perch.
  const saveSettings = () => api('discord', {action: 'settings', gap: Number(gap.value), ping: Number(ping.value), big: Number(big.value)}).then(() => notify('Saved.'), e => notify(e.message));
  const [gapLabel, gap] = choice('Time between posts', d.gaps, gapText, d.set.gap, saveSettings), [pingLabel, ping] = choice('Role pings', d.pings, pingText, d.set.ping, saveSettings);
  const [bigLabel, big] = choice('Big stories', d.bigs, bigText, d.set.big, saveSettings);
  const perch = panel('Ping Perch 🐦',
    say(d.perch ? `On since ${caTime(d.perch)}. Each story published since then goes to #headlines by itself, oldest first, at least ${gapText(d.set.gap)} apart, and pings only the roles of its topic and its tag. Big stories also go to #breaking.`
      : 'Off. When it\'s on, each story you publish from then on goes to #headlines by itself and pings only the roles of its topic and its tag. Big stories also go to #breaking. Stories published before that never go out by themselves.'),
    d.perch > 0 && say(d.next ? `Next up: ${d.next.title}${d.waiting > 1 ? ` (then ${d.waiting - 1} more)` : ''}` : 'Nothing is waiting. The next story you publish goes out within a minute or two.', 'muted'),
    wait, ...stopped(d.channels.map(c => c.key).filter(key => key !== 'corrections')),
    !Object.keys(d.set.roles).length && say('No role IDs yet, so posts go out without a ping. Add them under Role IDs below.', 'warn'),
    d.quiet.length > 0 && say(silentRoles(roleNames(d.quiet)), 'warn'),
    block(el('div', null, 'actions'), toggle('Ping Perch', 'perch', 'headlines', 'Switch on Ping Perch? Stories you publish from now on will go out on Discord by themselves and ping the roles of their topic and tag.')),
    block(el('div', null, 'actions'), gapLabel, pingLabel, bigLabel),
    say('A story is big when that many newsrooms carry it in Popular now. At most 3 a day go to #breaking by themselves, one per event.', 'muted small-print'));

  // ---- Post to #breaking: any story of the last day, by hand, and the ones in line for it.
  const pick = el('select'), line = d.log.filter(row => row.channel === 'breaking' && row.status === 'waiting').reverse();
  const held = d.pause ? `after ${caTime(d.pause.until)}` : hook('breaking').stopped ? 'once #breaking works again' : null;
  for (const s of d.stories) pick.append(Object.assign(el('option', s.title), {value: String(s.id)}));
  const breaking = d.perch > 0 && hook('breaking').state === 'saved' && d.stories.length + line.length > 0 && panel('Post to #breaking',
    say('Sends a story of the last day to #breaking and pings Breaking Alerts. One goes out a minute. Stories that go out within 10 minutes of each other share one ping: the first one rings, the rest arrive quietly.'),
    line.length > 0 && say(held ? `In line, going out ${held}:` : 'In line, one a minute:'), line.length > 0 && block(el('ol'), ...line.map(row => el('li', row.title))),
    d.stories.length > 0 && block(el('div', null, 'form'), block(el('label', null, 'sortlabel'), el('span', 'Story'), pick),
      block(el('div', null, 'actions'), button('Post to #breaking', async () => {
        if (confirm('Post this story to #breaking? Breaking Alerts is pinged once for stories sent in a row.')) await press({action: 'breaking', story: Number(pick.value)}, r => lineText(r.ahead, held));
      }, 'primary'))));

  // ---- Correction Siren.
  const siren = panel('Correction Siren 🚨',
    say(d.siren ? `On since ${caTime(d.siren)}. When a story is marked corrected, #corrections gets the headline, the correction and the link about 2 minutes later. It pings nobody.`
      : 'Off. When it\'s on, #corrections gets a post whenever a story is marked corrected, with the headline, the correction and the link. It pings nobody.'),
    ...stopped(['corrections']), block(el('div', null, 'actions'), toggle('Correction Siren', 'siren', 'corrections', 'Switch on Correction Siren? Corrections from now on will go out in #corrections by themselves.')));

  // ---- Webhooks: whether each is saved, never its address. Check connections asks Discord and posts nothing.
  const answers = el('div');
  answers.setAttribute('role', 'status');
  const check = button('Check connections', async () => {
    answers.replaceChildren(say('Asking Discord…', 'muted'));
    try {
      const r = await api('discord', {action: 'check'});
      answers.replaceChildren(...r.results.map(x => block(say(x.ok ? `#${x.channel} works${x.name ? ` ("${x.name}")` : ''}. ` : `#${x.channel} doesn't work: ${x.why}`, x.ok ? 'muted' : 'warn'), x.ok && x.link && outLink('Open the channel ↗', x.link, 'read'))),
        ...r.warnings.map(w => say(w, 'warn')));
    } catch (e) { answers.replaceChildren(say(e.message, 'warn')); }
  });
  const use = {headlines: 'every story', breaking: 'big stories', corrections: 'corrections'};
  const hooks = panel('Webhooks',
    say('Each channel has a webhook of its own, saved in Cloudflare. #headlines, #breaking and #corrections are the main ones. A topic channel with a webhook gets a silent copy of its stories; without one, nothing goes there.'),
    block(el('ul', null, 'bskylog'), ...d.channels.map(c => {
      const [text, badge] = c.stopped ? ['Stopped', 'failed'] : HOOK[c.state];
      return block(el('li', null, 'bskyrow'), block(el('div', null, 'rowhead'), block(el('span', null, 'bskychips'), el('b', '#' + c.channel), el('span', text, 'badge bskystatus ' + badge)), el('span', use[c.key] || 'silent copies', 'meta')),
        el('p', c.secret, 'meta'));
    })),
    d.channels.some(c => c.state === 'saved') && block(el('div', null, 'actions'), check), answers,
    steps('How to add a webhook',
      'In Discord, hover over the channel and open Edit Channel (the gear) → Integrations → Webhooks → New Webhook. Name it, then press Copy Webhook URL.',
      'In Cloudflare: Workers & Pages → larkpoint → Settings → Variables and Secrets → Add. Type Secret, the name shown above, and the address as its value. Then Deploy.',
      'Come back here and press Check connections.'),
    say('Whoever has a webhook\'s address can post in that channel, so never paste one into a chat. If one gets out, delete that webhook in Discord and make a new one.', 'muted small-print'));

  // ---- Role IDs.
  const boxes = d.roles.map(({key, role, group}) => {
    const box = Object.assign(el('input'), {type: 'text', inputMode: 'numeric', autocomplete: 'off', spellcheck: false, value: d.set.roles[key] || '', placeholder: 'Role ID'});
    box.addEventListener('input', () => count());
    return {key, group, box, label: block(el('label'), el('span', role), box)};
  });
  const folds = GROUPS.map(([group, title]) => ({title, mine: boxes.filter(b => b.group === group), head: el('summary')}));
  const count = () => { for (const {title, mine, head} of folds) head.textContent = `${title} (${mine.filter(b => b.box.value.trim()).length} of ${mine.length} filled in)`; };
  count();
  const paste = Object.assign(el('textarea'), {rows: 4, autocomplete: 'off', spellcheck: false, placeholder: 'Congress: 123456789012345678'}), read = el('div'), tested = el('div');
  for (const status of [read, tested]) status.setAttribute('role', 'status');
  const fill = button('Fill in the boxes', () => {
    const {found, missed} = readRoles(paste.value, d.roles), n = Object.keys(found).length;
    for (const {key, box} of boxes) if (found[key]) box.value = found[key];
    count();
    read.replaceChildren(say(n ? `Filled in ${n} ${n === 1 ? 'box' : 'boxes'}. Check them below, then press Save role IDs.` : 'No line has a role\'s name and its ID.', n ? 'muted' : 'warn'),
      ...missed.map(line => say(`Not known: ${line.slice(0, 120)}`, 'warn')));
  });
  // Asks Discord which of the saved roles count in a post, without ringing anybody (testRoles in discord.js).
  const test = Object.keys(d.set.roles).length > 0 && hook('headlines').state === 'saved' && button('Test role pings', async () => {
    if (!confirm('Test the role pings? A silent post shows up in #headlines for a second or two, then it\'s removed. It notifies nobody.')) return;
    tested.replaceChildren(say('Asking Discord…', 'muted'));
    try {
      const r = await api('discord', {action: 'test'});
      tested.replaceChildren(r.quiet.length ? say(`${r.pinged} of ${r.total} roles can be pinged. ${silentRoles(r.quiet)}`, 'warn') : say(r.total === 1 ? 'The role can be pinged.' : `All ${r.total} roles can be pinged.`, 'muted'));
      if (r.left) block(tested, say('The test post is still there, because Discord didn\'t remove it. Delete it in #headlines.', 'warn'), r.left.startsWith('https:') && outLink('View on Discord ↗', r.left, 'read'));
    } catch (e) { tested.replaceChildren(say(e.message, 'warn')); }
  });
  const roles = panel('Role IDs', say('Each story pings two roles in one post: its topic\'s and its own tag\'s. Discord knows a role by its ID, a number of 17 to 20 digits. IDs aren\'t secret. A role without one here isn\'t pinged.'),
    steps('How to get them',
      'In Discord: User Settings → Advanced → turn on Developer Mode.',
      'Server Settings → Roles: right-click a role → Copy Role ID, and paste it in its box. Or paste a whole list at once.',
      'Press Save role IDs, then Test role pings.',
      `If the test names a role, open it on that same page and turn on "${MENTION}". With it on, members can ping that role too, so turn it off again if someone misuses it.`),
    block(el('div', null, 'form'), block(el('label'), el('span', 'Paste a list (one role per line: its name and its ID)'), paste), block(el('div', null, 'actions'), fill), read),
    ...folds.map(({head, mine}) => block(el('details'), head, block(el('div', null, 'form discordroles'), ...mine.map(b => b.label)))),
    block(el('div', null, 'actions'), button('Save role IDs', () => press({action: 'roles', roles: Object.fromEntries(boxes.map(({key, box}) => [key, box.value]))}, 'Role IDs saved.'), 'primary'), test), tested);

  // ---- The log.
  const again = row => block(el('div', null, 'actions'), button('Send again', async () => {
    if (row.status === 'unsure' && !confirm('Is it really not in the channel? Sending it again would post it twice.')) return;
    await press({action: 'again', id: row.id}, 'It goes out at the next run.');
  }));
  const channelOf = row => '#' + hook(row.channel).channel, taken = row => row.status === 'failed' && /^Taken back/.test(row.error || '');
  const takeBack = row => block(el('div', null, 'actions'), button('Take back', async () => {
    if (!confirm(`Take this post back? It disappears from ${channelOf(row)}. Phones that already got the notification keep it.`)) return;
    await press({action: 'takeback', id: row.id}, r => (r.gone ? `Taken back: it's gone from ${channelOf(row)}.` : `Discord couldn't find that post. Look in ${channelOf(row)}, and delete it there if it's still up.`));
  }, 'textbtn sm'));
  const log = panel('Post log', say('The newest 60 posts, in California time. Kept for 90 days.', 'muted'),
    d.log.length ? block(el('ul', null, 'bskylog'), ...d.log.map(row => block(el('li', null, 'bskyrow'),
      block(el('div', null, 'rowhead'), block(el('span', null, 'bskychips'), el('span', taken(row) ? 'Taken back' : STATUS[row.status], 'badge bskystatus ' + (taken(row) ? 'skipped' : BADGE[row.status])), el('span', channelOf(row), 'badge')),
        el('span', caTime(row.posted_at || row.created_at) + (row.how === 'tap' ? ' · sent by you' : ''), 'meta')),
      block(el('p', null, 'bskytitle'), link(row.title || 'Story ' + row.story_id, '/story/' + row.story_id)), row.pinged && say(row.pinged === 'shared' ? 'Shared the ping of the one before it' : 'Pinged ' + list(roleNames(row.pinged.split(','))), 'meta'),
      row.error && row.error !== 'Taken back.' && say(row.error, 'error'), row.link && outLink('View on Discord ↗', row.link, 'read'), row.status === 'posted' && row.link && takeBack(row), ['failed', 'unsure'].includes(row.status) && again(row)))) : say('Nothing posted yet.', 'muted'));

  return [perch, breaking, siren, hooks, roles, log].filter(Boolean);
}
