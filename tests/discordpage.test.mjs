// Review → Post to Discord as the owner sees it (public/discordreview.js), drawn with stand-ins for app.js's helpers from
// what the real Worker sends, and pressed like the owner would.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {READY, OWNER} from './helpers/worker.mjs';
import {discordSite, address, ROLES, TAGS} from './helpers/discord.mjs';
import {GAPS, PINGS, BIGS} from '../discord.js';
import {gapText, pingText, bigText, STATUS, readRoles, discordPanels} from '../public/discordreview.js';
import {TAG_ROLES, TOPICS} from '../discordtopics.js';

const live = {skip: READY ? false : 'needs Node 22.15 or newer'}, realFetch = globalThis.fetch;
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const NOW = () => Math.floor(Date.now() / 1000), MIN = 60, HOUR = 3600;
test.afterEach(() => { globalThis.fetch = realFetch; });

// Just enough of a page: elements that keep their text, class, children and what happens on a press or a change.
const el = (tag, text, cls) => ({tag, text: text ?? '', cls: cls || '', children: [], attrs: {}, value: '',
  get textContent() { return this.text; }, set textContent(v) { this.text = v; this.children = []; }, set className(v) { this.cls = v; },
  append(...c) { this.children.push(...c); if (this.tag === 'select') for (const o of c) if (o.selected || this.children[0] === o) this.value = o.value; }, replaceChildren(...c) { this.children = c; },
  setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(type, fn) { this['on' + type] = fn; }});
const block = (parent, ...children) => { parent.append(...children.filter(Boolean)); return parent; };
const all = n => [n, ...n.children.flatMap(all)], words = n => all(n).map(x => x.text).filter(Boolean).join(' ');

async function page(options) {
  const s = await discordSite({perch: 0, siren: 0, ...options}), session = s.signIn(OWNER, {admin: true}), said = [], sent = [];
  globalThis.fetch = s.discord.fetchFn;
  let root;
  const api = async (path, body) => {
    sent.push(body);
    const r = await s.ask('/api/' + path, {session, body});
    if (r.status !== 200) throw new Error(r.body.error);
    return r.body;
  };
  const tools = {el, block, api, notify: text => said.push(text), caTime: t => new Date(t * 1000).toISOString(),
    button: (label, press, cls) => Object.assign(el('button', label, cls), {press: async () => { try { await press(); } catch (e) { said.push(e.message); } }}),
    link: (label, href, cls) => Object.assign(el('a', label, cls), {href}), outLink: (label, href, cls) => Object.assign(el('a', label, cls), {href}), render: () => draw()};
  const draw = async () => { const data = (await s.ask('/api/review?area=discord', {session})).body; root = block(el('div'), ...discordPanels(data, tools)); };
  const find = (tag, label) => all(root).find(n => n.tag === tag && n.text.startsWith(label));
  const press = async label => { const b = find('button', label); assert.ok(b, `a "${label}" button`); await b.press(); };
  // The box or list whose label starts with these words.
  const field = label => { const l = all(root).find(n => n.tag === 'label' && words(n).startsWith(label)); return l && all(l).find(n => ['select', 'input', 'textarea'].includes(n.tag)); };
  await draw();
  return {...s, session, said, sent, draw, find, press, field, text: () => words(root), panel: title => words(all(root).find(n => n.tag === 'section' && n.children[0].text.startsWith(title)) || el('p'))};
}
const answer = reply => async fn => { const was = globalThis.confirm; globalThis.confirm = reply; try { return await fn(); } finally { globalThis.confirm = was; } };
const yes = answer(() => true);

test('discord page: loaded only when the owner opens it, next to Post to Bluesky', () => {
  const app = read('public/app.js');
  assert.match(app, /\['bluesky','Post to Bluesky'\],\['discord','Post to Discord'\]/);
  assert.match(app, /const UNCOUNTED_AREAS = \[[^\]]*'discord'/);
  assert.match(app, /import\('\/discordreview\.js'\)/);
  assert.doesNotMatch(app, /^import [^\n]*discordreview/m);
});

test('discord page: every choice and every state has words of its own', () => {
  for (const [list, say] of [[GAPS, gapText], [PINGS, pingText], [BIGS, bigText]]) {
    const texts = list.map(say);
    assert.ok(texts.every(x => typeof x === 'string' && x && !x.includes('undefined')), texts.join());
    assert.equal(new Set(texts).size, list.length);
  }
  const states = /status IN \(([^)]+)\)/.exec(read('migrations/0579_discord_posts.sql'))[1].match(/\w+/g);
  assert.deepEqual(Object.keys(STATUS).sort(), states.sort());
});

test('discord page: at the start it says what is missing and how to add it', live, async () => {
  const p = await page({roles: {}});
  assert.match(p.panel('Ping Perch'), /Off\./);
  assert.match(p.panel('Ping Perch'), /No role IDs yet/);
  assert.match(p.panel('Correction Siren'), /Off\./);
  const hooks = p.panel('Webhooks');
  for (const word of ['#headlines', 'DISCORD_WEBHOOK_HEADLINES', 'Saved', '#gaming-news', 'DISCORD_WEBHOOK_GAMING', 'Not saved', 'Copy Webhook URL', 'Variables and Secrets']) assert.ok(hooks.includes(word), word);
  assert.match(p.panel('Role IDs'), /Developer Mode/);
  assert.match(p.panel('Role IDs'), /Allow anyone to @mention this role/);
  assert.match(p.panel('Role IDs'), /members can ping that role too/);
  assert.match(p.panel('Role IDs'), /Topics \(0 of 8 filled in\).*U\.S\. & World tags \(0 of 18 filled in\).*California tags \(0 of 8 filled in\)/);
  assert.equal(p.find('button', 'Test role pings'), undefined, 'nothing to test yet');
  assert.match(p.panel('Post log'), /Nothing/);
});

test('discord page: switching each one on and off', live, async () => {
  const p = await page();
  await yes(() => p.press('Switch on Ping Perch'));
  assert.deepEqual(p.sent.at(-1), {action: 'perch', on: true});
  assert.match(p.panel('Ping Perch'), /On since/);
  await yes(() => p.press('Switch on Correction Siren'));
  assert.match(p.panel('Correction Siren'), /On since/);
  await p.press('Switch off Ping Perch');
  assert.deepEqual(p.sent.at(-1), {action: 'perch', on: false});
  assert.match(p.panel('Ping Perch'), /Off\./);
  assert.match(p.panel('Correction Siren'), /On since/);
});

test('discord page: a "no" to the question switches nothing on, and a missing webhook says so instead of a button', live, async () => {
  const p = await page({hooks: ['headlines']});
  await answer(() => false)(() => p.press('Switch on Ping Perch'));
  assert.equal(p.sent.length, 0);
  assert.equal(p.find('button', 'Switch on Correction Siren'), undefined);
  assert.match(p.panel('Correction Siren'), /needs a webhook for #corrections/);
});

test('discord page: the three settings save on their own, with the others as they were', live, async () => {
  const p = await page();
  assert.deepEqual(['Time between posts', 'Role pings', 'Big stories'].map(l => p.field(l).value), ['2', '0', '5']);
  const box = p.field('Role pings');
  box.value = '60';
  await box.onchange();
  assert.deepEqual(p.sent.at(-1), {action: 'settings', gap: 2, ping: 60, big: 5});
  assert.deepEqual(p.said, ['Saved.']);
  await p.draw();
  assert.equal(p.field('Role pings').value, '60');
});

test('discord page: role IDs, filled in, changed, and refused with the reason', live, async () => {
  const p = await page();
  assert.equal(p.field('Sports').value, ROLES.sports);
  p.field('Sports').value = '<@&333333333333333333>';
  p.field('Space').value = '';
  await p.press('Save role IDs');
  assert.equal(p.sent.at(-1).action, 'roles');
  assert.equal(p.field('Sports').value, '333333333333333333');
  assert.equal(p.field('Space').value, '');
  assert.equal(p.field('Gaming').value, ROLES.gaming);
  p.field('Gaming').value = 'Gaming';
  await p.press('Save role IDs');
  assert.match(p.said.at(-1), /Gaming: that isn't a role ID/);
});

// ---- A whole list of roles pasted at once.
const EVERY = [...TOPICS.map(({key, role}) => ({key, role})), {key: 'breaking', role: 'Breaking Alerts'}, ...TAG_ROLES];

test('discord page: a pasted list finds each role by its name, however the line is written', () => {
  const id = n => '5555555555555555' + String(n).padStart(2, '0');
  const read = text => readRoles(text, EVERY);
  for (const line of ['Congress: ID', 'Congress ID', 'Congress - ID', 'Congress – `ID`', '- **Congress**: ID', '3. Congress, ID', '| Congress | ID |', '@Congress ID', '🏛️ Congress = ID', 'ID Congress', '"Congress","ID"', 'Congress <@&ID>', 'congress\tID', 'Congress (ID)'])
    assert.deepEqual(read(line.replace('ID', id(1))), {found: {'tag:congress': id(1)}, missed: []}, line);
  for (const text of [`Congress\n${id(1)}`, `**Congress**\n\n\`${id(1)}\``, `Roles:\nCongress:\n  ID ${id(1)}`.replace('ID ', '')])
    assert.deepEqual(read(text), {found: {'tag:congress': id(1)}, missed: []}, `the ID under its name: ${text}`);
  assert.deepEqual(read(`Congress\nLaw ${id(1)}\n${id(2)}`), {found: {'tag:law': id(1)}, missed: [id(2)]}, 'a name is used once, by the line right after it');
  for (const wrong of ['1234567890123456', '123456789012345678901']) assert.deepEqual(read(`Congress ${wrong}`), {found: {}, missed: [`Congress ${wrong}`]}, `${wrong.length} digits isn't an ID`);
  assert.deepEqual(read(`US and World ${id(2)}\nU.S. & World ${id(3)}`), {found: {world: id(2)}, missed: [`U.S. & World ${id(3)}`]}, 'a name twice: the first counts');
  assert.deepEqual(read(`Tech ${id(4)}\nTech & AI ${id(5)}\nWeather ${id(6)}\nWeather & Disasters ${id(7)}\nWorld ${id(8)}`).found, {'tag:tech': id(4), tech: id(5), weather: id(6), 'tag:weather': id(7), 'tag:world': id(8)}, 'near namesakes keep apart');
  // Sports is a topic and a tag for the same stories: one role serves for both, two go to one each.
  assert.deepEqual(read(`Sports ${id(9)}`).found, {sports: id(9), 'tag:sports': id(9)});
  assert.deepEqual(read(`Sports ${id(9)}\nSports ${id(10)}`), {found: {sports: id(9), 'tag:sports': id(10)}, missed: []});
  assert.deepEqual(read(`Here are the roles:\n\nCalifornia tags\nCA Health ${id(11)}\nModerator ${id(12)}\n${id(13)}\nCongress 123`), {found: {'tag:cahealth': id(11)}, missed: [`Moderator ${id(12)}`, id(13), 'Congress 123']}, 'headings are skipped; a line with a number that fits nothing is told');
  const all = EVERY.map((r, i) => `${r.role}: ${id(i)}`).join('\r\n'), {found, missed} = read(all);
  assert.deepEqual([Object.keys(found).length, missed], [34, []], 'the whole list at once');
  for (const [i, r] of EVERY.entries()) assert.equal(found[r.key], id(i), r.role);
  assert.deepEqual(read(''), {found: {}, missed: []});
});

test('discord page: pasting a list fills the boxes in, says what it didn\'t know, and saves only when asked', live, async () => {
  const p = await page({roles: {}});
  p.field('Paste a list').value = `Sports 333333333333333333\nCongress 333333333333333334\nModerator 333333333333333335`;
  await p.press('Fill in the boxes');
  assert.equal(p.sent.length, 0);
  assert.match(p.panel('Role IDs'), /Filled in 3 boxes\. .*Save role IDs.*Not known: Moderator 333333333333333335/);
  assert.match(p.panel('Role IDs'), /Topics \(1 of 8 filled in\).*U\.S\. & World tags \(2 of 18 filled in\)/);
  await p.press('Save role IDs');
  assert.deepEqual((await p.ask('/api/review?area=discord', {session: p.session})).body.set.roles, {sports: '333333333333333333', 'tag:sports': '333333333333333333', 'tag:congress': '333333333333333334'});
  p.field('Paste a list').value = 'nothing here';
  await p.press('Fill in the boxes');
  assert.match(p.panel('Role IDs'), /No line has a role's name and its ID/);
});

test('discord page: Test role pings says that every role works, or which one needs its switch', live, async () => {
  const p = await page({roles: {...ROLES, ...TAGS}});
  await answer(() => false)(() => p.press('Test role pings'));
  assert.equal(p.sent.length, 0);
  let question = '';
  await answer(text => { question = text; return true; })(() => p.press('Test role pings'));
  assert.match(question, /#headlines.*removed.*nobody/is);
  assert.deepEqual(p.sent.at(-1), {action: 'test'});
  assert.match(p.panel('Role IDs'), /All 34 roles can be pinged/);
  p.discord.deaf.add(ROLES.world).add(TAGS['tag:congress']);
  await yes(() => p.press('Test role pings'));
  assert.match(p.panel('Role IDs'), /32 of 34 roles can be pinged\. Discord can't ping US & World and Congress\..*Allow anyone to @mention this role/);
  p.discord.removals.push([500, 'x']);
  await yes(() => p.press('Test role pings'));
  assert.match(p.panel('Role IDs'), /The test post is still there/);
  p.discord.down = true;
  await yes(() => p.press('Test role pings'));
  assert.match(p.panel('Role IDs'), /Discord isn't answering right now/);
  p.discord.down = false;
  await p.draw();
  assert.match(p.panel('Ping Perch'), /Discord can't ping US & World and Congress\./, 'one warning for all of them');
});

test('discord page: Check connections shows each channel\'s answer, with a link to it', live, async () => {
  const p = await page();
  p.discord.gone.add('breaking');
  await p.press('Check connections');
  const text = p.panel('Webhooks');
  assert.match(text, /#headlines works/);
  assert.match(text, /#breaking .*Unknown Webhook/);
  await p.draw();
  assert.match(p.panel('Webhooks'), /Stopped/);
  assert.match(p.panel('Ping Perch'), /#breaking stopped .* wait for up to 6 hours\./);
});

test('discord page: what waits, a pause, a stop and a role nobody may mention', live, async () => {
  const p = await page({perch: NOW() - 3 * HOUR});
  p.discord.deaf.add(ROLES.world);
  p.story(NOW() - 2 * HOUR);
  await p.run(NOW() - HOUR);
  p.discord.queue.push([429, {retry_after: 7200}]);
  p.story(NOW() - 50 * MIN, {title: 'Governor signs the water bill'}); p.story(NOW() - 45 * MIN);
  await p.run(NOW() - 40 * MIN);
  await p.draw();
  const text = p.panel('Ping Perch');
  assert.match(text, /Next up: Governor signs the water bill \(then 1 more\)/);
  assert.match(text, /slow down/);
  assert.match(text, /Discord can't ping US & World\..*Allow anyone to @mention this role/);
});

test('discord page: sending a story to #breaking, then the log with its link and Send again', live, async () => {
  const p = await page({perch: NOW() - 10 * MIN});
  p.story(NOW() - 5 * HOUR, {title: 'Dam breach forces evacuations in Oroville'});
  await p.draw();
  await answer(() => false)(() => p.press('Post to #breaking'));
  assert.equal(p.sent.length, 0, 'answering no sends nothing');
  await yes(() => p.press('Post to #breaking'));
  assert.equal(p.sent.at(-1).action, 'breaking');
  assert.match(p.panel('Post log'), /Waiting.*#breaking.*Dam breach/);
  p.discord.queue.push('cut');
  await p.run(NOW());
  await p.draw();
  assert.match(p.panel('Post log'), /May have gone out.*Dam breach/);
  const sent = p.sent.length;
  let question = '';
  await answer(text => { question = text; return false; })(() => p.press('Send again'));
  assert.match(question, /really not in the channel/);
  assert.equal(p.sent.length, sent, 'answering no sends nothing');
  await yes(() => p.press('Send again'));
  assert.equal(p.sent.at(-1).action, 'again');
  await p.run(NOW() + MIN);
  await p.draw();
  assert.match(p.panel('Post log'), /Posted.*Dam breach.*Pinged Breaking Alerts/);
  assert.match(p.find('a', 'View on Discord').href, /^https:\/\/discord\.com\/channels\//);
  assert.equal(p.find('button', 'Send again'), undefined);
});

test('discord page: several stories sent to #breaking in a row: each is told how many are ahead, and the line shows', live, async () => {
  const p = await page({perch: NOW() - 10 * MIN}), send = () => yes(() => p.press('Post to #breaking'));
  for (const title of ['Lenders pay a fine', 'Tides top the sea wall', 'Storm cuts the power']) p.story(NOW() - 5 * HOUR, {title});
  await p.draw();
  assert.match(p.panel('Post to #breaking'), /One goes out a minute/);
  assert.doesNotMatch(p.panel('Post to #breaking'), /In line/);
  for (const words of [/^It goes to #breaking within a minute\.$/, /: 1 ahead, one a minute\. It goes out in about 2 minutes\.$/, /: 2 ahead, one a minute\. It goes out in about 3 minutes\.$/]) { await send(); assert.match(p.said.at(-1), words); }
  // All three are in line and none is left to pick: the line stays on the page, in the order they go out.
  assert.match(p.panel('Post to #breaking'), /In line.*Storm cuts the power.*Tides top the sea wall.*Lenders pay a fine/);
  assert.equal(p.find('button', 'Post to #breaking'), undefined);
  await p.run(NOW()); await p.draw();
  assert.match(p.panel('Post to #breaking'), /In line.*Tides top the sea wall.*Lenders pay a fine/);
  assert.doesNotMatch(p.panel('Post to #breaking'), /Storm cuts/);
  await p.run(NOW() + MIN); await p.run(NOW() + 2 * MIN); await p.draw();
  assert.equal(p.panel('Post to #breaking'), '', 'nothing in line and nothing to pick');
});

test('discord page: a story sent to #breaking while posts wait is told when it goes out, not "within a minute"', live, async () => {
  const p = await page({perch: NOW() - 3 * HOUR}), send = () => yes(() => p.press('Post to #breaking')), until = NOW() + 2 * HOUR;
  for (const title of ['Lenders pay a fine', 'Tides top the sea wall', 'Storm cuts the power']) p.story(NOW() - 5 * HOUR, {title});
  p.put('discord:state', JSON.stringify({pause: {until, why: 'Discord asked LarkPoint to slow down.'}}));
  await p.draw(); await send();
  assert.equal(p.said.at(-1), `It's in line, and goes out after ${new Date(until * 1000).toISOString()}.`);
  p.put('discord:state', JSON.stringify({stopped: {breaking: {at: NOW(), why: 'Discord says this webhook doesn\'t work.'}}}));
  await p.draw(); await send();
  assert.equal(p.said.at(-1), 'It\'s in line, and goes out once #breaking works again.');
});

test('discord page: #breaking says that stories in a row share one ping, and the log says which ones did', live, async () => {
  const p = await page({perch: NOW() - 10 * MIN}), send = () => yes(() => p.press('Post to #breaking'));
  for (const title of ['Tides top the sea wall', 'Storm cuts the power']) p.story(NOW() - 5 * HOUR, {title});
  await p.draw();
  assert.match(p.panel('Post to #breaking'), /within 10 minutes of each other share one ping: the first one rings, the rest arrive quietly/);
  await send(); await send();
  await p.run(NOW()); await p.run(NOW() + MIN); await p.draw();
  assert.match(p.panel('Post log'), /Tides top the sea wall Shared the ping of the one before it.*Storm cuts the power Pinged Breaking Alerts/);
});

test('discord page: Take back asks first, deletes the post, and the log says so', live, async () => {
  const p = await page({perch: NOW() - HOUR});
  p.story(NOW() - 30 * MIN, {title: 'Senate passes the farm bill'});
  await p.run(NOW() - 20 * MIN); await p.draw();
  let question = '';
  await answer(text => { question = text; return false; })(() => p.press('Take back'));
  assert.match(question, /#headlines/);
  assert.match(question, /got the notification/);
  assert.equal(p.sent.length, 0, 'answering no deletes nothing');
  await yes(() => p.press('Take back'));
  assert.equal(p.sent.at(-1).action, 'takeback');
  assert.equal(p.said.at(-1), 'Taken back: it\'s gone from #headlines.');
  assert.match(p.panel('Post log'), /Taken back #headlines.*farm bill/);
  assert.doesNotMatch(p.panel('Post log'), /Didn't go out/);
  assert.equal(p.find('button', 'Take back'), undefined);
  assert.ok(p.find('button', 'Send again'));
});

test('discord page: the log names every role a post pinged, a shared name once', live, async () => {
  const p = await page({perch: NOW() - HOUR, roles: {...ROLES, ...TAGS}});
  p.story(NOW() - 30 * MIN, {title: 'Senate passes the farm bill'}); p.story(NOW() - 29 * MIN, {category: 'Sports', title: 'Lakers win the NBA Cup'});
  await p.run(NOW() - 20 * MIN); await p.run(NOW() - 10 * MIN);
  await p.draw();
  assert.match(p.panel('Post log'), /Lakers win the NBA Cup Pinged Sports .*farm bill Pinged US & World and Congress/);
});
