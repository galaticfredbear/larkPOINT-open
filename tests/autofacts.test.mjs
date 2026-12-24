// Key facts LarkPoint fills in itself when a draft comes without them (autofacts.js): no AI, only what the draft's own
// words say. Each test is a mistake a simple search for names, places and dates would make.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {knownNames, siteNames, fillWho, fillWhere, fillWhen, fillWhat, fillFacts, autoFacts, ownerFacts, fillDrafts, forgetNames} from '../autofacts.js';
import {checkFacts, readFacts, whoName} from '../draftrules.js';
import {matchPlace} from '../maps.js';
import {oneName} from '../names.js';

const shard = async prefix => { try { return JSON.parse(readFileSync(new URL(`../public/mapdata/places/${prefix}.json`, import.meta.url), 'utf8')); } catch { return []; } };
// The names and places earlier stories use, as the database lists them.
const told = (who, where = []) => knownNames([...who.map(name => ({kind: 'who', name})), ...where.map(name => ({kind: 'where', name}))]);
const NAMES = told(['Nintendo', 'Jensen Huang (Nintendo CEO)', 'Rob Bonta (California attorney general)', 'Justice Department', 'U.S. Department of Justice',
  'Google', 'Google DeepMind', 'Target', 'Trump administration', 'Donald Trump (president)', 'White House', 'State Department', 'Reuters', 'Michigan', 'China',
  'Netflix', 'Melania Trump', 'U.S. Senate', 'U.S. House', 'Supreme Court', 'FBI', 'Will Howard', 'Amazon', 'Senate Democrats'],
  ['Ann Arbor, Michigan', 'Beijing, China', 'Sacramento, California']);
const story = (title, summary, over = {}) => ({category: 'Tech', date: '2026-12-22', title, summary, ...over});
const who = (title, summary, over) => fillWho(story(title, summary, over), {names: NAMES, shard});

test('who: names LarkPoint already knows, the headline\'s first, then the first sentence\'s', async () => {
  assert.deepEqual(await who('Netflix buys a chip lab from Nintendo', 'The deal closed on Dec. 21, the Justice Department said. Google declined to comment.'), ['Netflix', 'Nintendo', 'Justice Department']);
  assert.deepEqual(await who('A town plants 40 trees', 'Volunteers planted 40 trees on Dec. 21.'), []);
});

test('who: one spelling per name, listed once, five at most', async () => {
  assert.deepEqual(await who('Chipmaker sued by the government', 'The U.S. Department of Justice sued a chipmaker on Dec. 21. The Justice Department wants $2 million.'), ['Justice Department']);
  const all = 'Nintendo, Google, Netflix, Amazon, the FBI, the Justice Department and Target signed a pledge on Dec. 21.';
  assert.equal((await who('Seven sign a pledge', all)).length, 5);
});

test('who: a surname in the headline is the person the story names in full', async () => {
  assert.deepEqual(await who('Bonta asks for the records', 'California Attorney General Rob Bonta asked the Justice Department for the records on Dec. 21.'), ['Rob Bonta', 'Justice Department']);
  assert.deepEqual(await who('Howard county opens a park', 'Howard County opened a park on Dec. 21.'), [], 'a surname alone is nobody LarkPoint knows');
});

test('who: Trump is the president, unless it\'s his administration, his family or his company', async () => {
  assert.deepEqual(await who('Trump signs the bill', 'President Trump signed the bill on Dec. 21.'), ['Donald Trump']);
  assert.deepEqual(await who('Trump administration ends the program', 'The Trump administration ended the program on Dec. 21.'), ['Trump administration']);
  assert.deepEqual(await who('Melania Trump opens the show', 'Melania Trump opened the show on Dec. 21.'), ['Melania Trump']);
  assert.deepEqual(await who('Trump Organization sells a hotel', 'The Trump Organization sold a hotel on Dec. 21.'), []);
});

test('who: part of a longer name is somebody else', async () => {
  assert.deepEqual(await who('Google DeepMind maps a protein', 'Google DeepMind mapped a protein on Dec. 21.'), ['Google DeepMind']);
  assert.deepEqual(await who('State farm agency checks an orchard', 'The Washington State Department of Agriculture checked an orchard on Dec. 21.'), []);
  assert.deepEqual(await who('Studio dates a film', 'Amazon MGM Studios dated a film on Dec. 21.'), []);
  assert.deepEqual(await who('Nintendo CEO speaks', 'Nintendo CEO Jensen Huang spoke on Dec. 21.'), ['Nintendo', 'Jensen Huang'], 'a job title isn\'t part of the name');
});

test('who: the U.S. Senate, House and Supreme Court, never another country\'s or a state\'s', async () => {
  assert.deepEqual(await who('Senate passes the bill', 'The Senate passed the bill 98-0 on Dec. 21.'), ['U.S. Senate']);
  assert.deepEqual(await who('House passes the bill', 'The House passed the bill 415-3 on Dec. 21.'), ['U.S. House']);
  assert.deepEqual(await who('Senate convicts the vice president', 'The Philippine Senate convicted the vice president on Dec. 21. The Senate vote was 20-3.'), []);
  assert.deepEqual(await who('Supreme Court chief challenges a suspension', 'The chief justice of the Arkansas Supreme Court challenged a suspension on Dec. 21. The Supreme Court hasn\'t ruled.'), []);
  assert.deepEqual(await who('White House names a chef', 'The White House named a chef on Dec. 21.'), ['White House']);
  assert.deepEqual(await who('Peers debate the House of Lords', 'Members debated the House of Lords on Dec. 21.'), []);
  assert.deepEqual(await who('Senate Democrats block a vote', 'Senate Democrats blocked a vote on Dec. 21.'), ['Senate Democrats']);
});

test('who: everyday words, places and the outlets reporting the story aren\'t who', async () => {
  assert.deepEqual(await who('Target of the raid is found', 'The target of the raid was found on Dec. 21.'), []);
  assert.deepEqual(await who('Store recalls a lamp', 'Lamps sold at Target were recalled on Dec. 21.'), ['Target']);
  assert.deepEqual(await who('Storm hits Michigan', 'A storm hit Michigan on Dec. 21, Reuters reported.'), []);
  assert.deepEqual(await who('Reuters names an editor', 'Reuters named an editor on Dec. 21.'), ['Reuters'], 'a story about the outlet names it in the headline');
});

test('who: an everyday word that starts its sentence is the company once it does something', async () => {
  const names = told(['Apple', 'Target', 'Meta', 'Visa', 'Square', 'Treasury Department (Treasury)', 'Congress', 'Shell']), named = (title, summary) => fillWho(story(title, summary), {names, shard});
  assert.deepEqual(await named('Apple shows a new phone', 'Apple showed a new phone on Dec. 21. It costs $799.'), ['Apple']);
  assert.deepEqual(await named('Meta now requires a label', 'Meta has expanded its rules for ads.'), ['Meta']);
  assert.deepEqual(await named('Target hasn\'t said why', 'Target hasn\'t said why the store closed.'), ['Target']);
  assert.deepEqual(await named('Square now takes coins', 'Square also added a coin reader.'), ['Square']);
  // The word itself, or part of another name.
  assert.deepEqual(await named('Visa officers get new rules', 'Visa officers now check posts. Visa rules changed on Dec. 21.'), []);
  assert.deepEqual(await named('Apple pie sales jump', 'Apple pies sold out on Dec. 21. Apple growers cheered.'), []);
  assert.deepEqual(await named('Target practice ends', 'Target dates moved to Dec. 21. Shell casings were found.'), []);
  assert.deepEqual(await named('Congress has until Friday', 'Congress has until Dec. 25 to act.'), [], 'the House and the Senate have their own names');
});

test('who: a Headline Written Like This is checked against the story\'s own sentences', async () => {
  assert.deepEqual(await who('Steelers Turn To Will Howard As Target Date Nears', 'Will Howard starts on Dec. 21. The target date is near.'), ['Will Howard']);
});

test('who: job titles after a name are fine, but a court, a committee or a party isn\'t the body it belongs to', async () => {
  assert.deepEqual(await who('Court annuls a review', 'The EU General Court annulled a review on Dec. 21.'), []);
  assert.deepEqual(await who('Panel votes', 'The Senate Banking Committee voted on Dec. 21.'), []);
  assert.deepEqual(await who('Republicans object', 'A group of Senate Republicans objected on Dec. 21.'), []);
  assert.deepEqual(await who('FBI director speaks', 'FBI Director Pat Doe spoke on Dec. 21.'), ['FBI']);
});

test('who: a state or country, a local TV station and where a game runs aren\'t who', async () => {
  const names = told(['Alaska', 'CBS Los Angeles', 'Xbox', 'Social Security']);
  const more = (title, summary) => fillWho(story(title, summary), {names, shard});
  assert.deepEqual(await more('Judge confirmed', 'A judge in Alaska was confirmed on Dec. 21.'), []);
  assert.deepEqual(await more('Quakes strike', 'Three quakes struck on Dec. 21, CBS Los Angeles reported.'), []);
  assert.deepEqual(await more('A farming game is out', 'The game came out on PC, PS5 and Xbox on Dec. 21.'), []);
  assert.deepEqual(await more('A breach', 'A breach exposed Social Security numbers on Dec. 21.'), []);
  assert.deepEqual(await more('Xbox raises prices', 'Xbox raised its prices on Dec. 21.'), ['Xbox']);
});

const where = (title, summary, over = {}, list = []) => fillWhere(story(title, summary, over), list, {names: NAMES, shard});
test('where: the most exact place the story names, written the way the map reads it', async () => {
  assert.deepEqual(await where('A plant closes', 'The plant in Doral, Florida, closed on Dec. 21.'), ['Doral, Florida']);
  assert.deepEqual(await where('A bridge closes', 'A bridge in Sacramento closed on Dec. 21.'), ['Sacramento, California'], 'a city earlier stories have placed');
  assert.deepEqual(await where('A museum opens in Lyon', 'The museum in Lyon, France, opened on Dec. 21.'), ['Lyon, France']);
  assert.deepEqual(await where('Ohio bans the drink', 'Ohio banned the drink on Dec. 21.'), ['Ohio']);
  assert.deepEqual(await where('Japan launches a probe', 'Japan launched a probe on Dec. 21.'), ['Japan']);
  assert.deepEqual(await where('Fire near a school', 'A fire burned near a school in Los Angeles County on Dec. 21.', {category: 'CA Fire & Disasters'}), ['Los Angeles County, California']);
});

test('where: Washington for the federal government, California for its desk, and nothing when the story doesn\'t say', async () => {
  assert.deepEqual(await where('Senate passes the bill', 'The Senate passed the bill on Dec. 21.', {}, ['U.S. Senate']), ['Washington, D.C.']);
  assert.deepEqual(await where('State raises a fee', 'The state raised a fee on Dec. 21.', {category: 'CA Governor & Agencies'}), ['California']);
  assert.deepEqual(await where('Judge restores grants', 'The Justice Department lost a case over the state\'s grants on Dec. 21.', {category: 'CA Governor & Agencies'}, ['Justice Department']), ['California']);
  assert.deepEqual(await where('A studio dates a film', 'The studio dated the film on Dec. 21.'), []);
  assert.deepEqual(await where('Lamps recalled', 'About 9,000 lamps sold nationwide were recalled on Dec. 21.'), ['Nationwide (US)']);
  assert.deepEqual(await where('Dozens Arrested During Protests', 'Protests nationwide ended with dozens of arrests on Dec. 21.', {category: 'World'}), [], 'another nation');
});

test('where: somewhere the story only talks about isn\'t where it happened', async () => {
  assert.deepEqual(await where('Senate rejects an ambassador', 'The Senate rejected the ambassador to Colombia on Dec. 21.', {category: 'Congress'}, ['U.S. Senate']), ['Washington, D.C.']);
  assert.deepEqual(await where('Jet diverts', 'A flight from Paris to Miami diverted to Keflavik, Iceland, on Dec. 21.'), ['Keflavik, Iceland']);
  assert.deepEqual(await where('Chipmaker cuts jobs', 'The chipmaker cut 90 jobs on Dec. 21. Its rival in Austin, Texas, did the same last year.'), []);
  assert.deepEqual(await where('Tariffs proposed', 'The plan would raise tariffs on China and Japan.'), []);
  assert.deepEqual(await where('Georgia beats Utah', 'Georgia beat Utah 30-20 on Dec. 21.', {category: 'Sports'}), [], 'teams, not states');
});

test('where: a landmark the map knows, under its own name', async () => {
  const names = told([], ['Strait of Hormuz, near Khasab, Oman']);
  assert.deepEqual(await fillWhere(story('Tankers hit mines', 'Three tankers hit mines near the Strait of Hormuz on Dec. 21.', {category: 'World'}), [], {names, shard}), ['Strait of Hormuz']);
});

test('where: "In" and "ID" aren\'t Indiana and Idaho', async () => {
  assert.deepEqual(await where('A studio dates a film', 'In a filing on Dec. 21, the studio dated the film.'), []);
  assert.deepEqual(await where('An ID leak', 'The ID numbers of 90 people leaked on Dec. 21, OK?'), []);
});

test('where: a name with a place in it isn\'t the place', async () => {
  assert.deepEqual(await where('Paper names an editor', 'The New York Times named an editor on Dec. 21.'), []);
  assert.deepEqual(await where('Chipmaker hires', 'Texas Instruments hired a chief on Dec. 21.'), []);
  assert.deepEqual(await where('Team wins', 'The Miami Dolphins won on Dec. 21.'), []);
});

test('when: the date in the story, with its year; the story\'s own date when it gives none', () => {
  assert.equal(fillWhen(story('T', 'It closed on Monday, Dec. 21.')), 'Dec. 21, 2026');
  assert.equal(fillWhen(story('T', 'It closed on December 21, 2026, after a vote on Dec. 2.')), 'Dec. 21, 2026');
  assert.equal(fillWhen(story('T', 'It closed after a long wait.')), 'Dec. 22, 2026');
  assert.equal(fillWhen(story('T', 'Sales start May 5 at $20.')), 'Dec. 22, 2026', 'a date that\'s far from the news is about something else');
  assert.equal(fillWhen(story('T', 'It closed on Dec. 31.', {date: '2027-01-01'})), 'Dec. 31, 2026');
  assert.equal(fillWhen(story('T', 'The House voted on Dec. 14, and the Senate agreed on Dec. 21.')), 'Dec. 21, 2026', 'the date closest to the story\'s own');
  assert.equal(fillWhen(story('T', 'The House voted on Dec. 14.')), 'Dec. 22, 2026', 'a week-old date is background');
  assert.equal(fillWhen(story('T', 'The strike starts on Dec. 24.')), 'Dec. 22, 2026', 'what comes later isn\'t when the news happened');
});

test('what: the story\'s first sentence, when it can stand alone', () => {
  assert.equal(fillWhat(story('Plant closes', 'The U.S. plant in Doral, Fla., closed on Dec. 21. About 90 people worked there.')), 'The U.S. plant in Doral, Fla., closed on Dec. 21.');
  assert.equal(fillWhat(story('T', 'The mayor called it “a hard day” for the town. The plant closed on Dec. 21.')), '', 'no quotes in key facts');
  assert.equal(fillWhat(story('T', `The plant closed after ${'a very long wait and '.repeat(12)}a vote.`)), '', 'too long for one plain line');
  assert.equal(fillWhat(story('The plant in Doral closed', 'The plant in Doral closed. It had 90 workers.')), '', 'the headline again says nothing new');
});

test('all of it: facts that pass the site\'s own rules, and nothing made up for what the story doesn\'t say', async () => {
  const s = story('Nintendo opens a lab in Doral', 'Nintendo opened a chip lab in Doral, Florida, on Monday, Dec. 21. It has 90 workers.', {unclear: 'What it will make.', sources: []});
  const facts = await fillFacts(s, {names: NAMES, shard});
  assert.deepEqual(facts, {who: ['Nintendo'], what: 'Nintendo opened a chip lab in Doral, Florida, on Monday, Dec. 21.', when: 'Dec. 21, 2026', where: ['Doral, Florida']});
  const p = {errors: [], warnings: []};
  checkFacts(facts, s, p, {required: true});
  assert.deepEqual(p, {errors: [], warnings: []});
  assert.deepEqual(await fillFacts(story('A town plants trees', 'Volunteers planted 40 trees.'), {names: NAMES, shard}), {what: 'Volunteers planted 40 trees.', when: 'Dec. 22, 2026'});
});

// ---- In the Worker ------------------------------------------------------------------------------------------------
// The real database (every migration applied), as the Worker sees it.
function setup() {
  const db = new DatabaseSync(':memory:'), dir = new URL('../migrations/', import.meta.url), asked = [];
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  const stmt = (sql, args = []) => ({bind: (...v) => stmt(sql, v), first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => { asked.push(sql); return {results: db.prepare(sql).all(...args).map(r => ({...r}))}; }, run: async () => ({meta: {changes: Number(db.prepare(sql).run(...args).changes)}})});
  const ASSETS = {fetch: async req => { try { return new Response(readFileSync(new URL('../public' + new URL(req.url).pathname, import.meta.url))); } catch { return new Response('', {status: 404}); } }};
  const add = (title, summary, facts = null, over = {}) => Number(db.prepare(`INSERT INTO stories(category,title,date,summary,unclear,sources,status,batch,created_at,dedupe_key,facts,facts_auto,removed)
    VALUES(?,?,'2026-12-22',?,'x','[]',?,'bot:writer',unixepoch(),?,?,?,?) RETURNING id`)
    .get(over.category || 'Tech', title, summary, over.status || 'pending', title, facts && JSON.stringify(facts), over.auto || 0, over.removed || 0).id);
  forgetNames();
  return {db, asked, add, env: {DB: {prepare: sql => stmt(sql), batch: async list => Promise.all(list.map(s => s.run()))}, ASSETS}, row: id => ({...db.prepare('SELECT facts,facts_auto FROM stories WHERE id=?').get(id)})};
}

test('the names come from the site\'s own stories, once every 10 minutes, never from facts LarkPoint filled in itself', async () => {
  const {env, asked, add} = setup();
  add('One', 'x', {who: ['Zorblax Labs (chipmaker)'], what: 'x', where: ['Zedville, Ohio']});
  add('Two', 'x', {who: ['Glimmerco'], what: 'x'}, {auto: 1});
  for (const [title, place] of [['Three', 'Portland, Oregon'], ['Four', 'Portland, Oregon'], ['Five', 'Portland, Maine']]) add(title, 'x', {who: ['Zorblax Labs'], what: 'x', where: [place]});
  const names = await siteNames(env, 1000);
  assert.equal(names.who.get('Zorblax Labs'), 'Zorblax Labs');
  assert.equal(names.where.get('Zedville'), 'Zedville, Ohio');
  assert.equal(names.who.has('Glimmerco'), false);
  assert.equal(names.where.get('Portland'), 'Portland, Oregon', 'the one stories use most');
  assert.equal(await siteNames(env, 1599), names);
  assert.equal(asked.length, 1);
  assert.notEqual(await siteNames(env, 1601), names);
});

test('autoFacts: a story\'s facts from its own words, and never an error that would lose a draft', async () => {
  const {env} = setup();
  const s = story('Nintendo opens a lab in Fresno', 'Nintendo opened a chip lab in Fresno, California, on Dec. 21. It will employ 90 people.');
  assert.deepEqual(await autoFacts(env, s), {who: ['Nintendo'], what: 'Nintendo opened a chip lab in Fresno, California, on Dec. 21.', when: 'Dec. 21, 2026', where: ['Fresno, California']});
  const log = console.error, said = [];
  console.error = m => said.push(m);
  try {
    forgetNames();
    assert.equal(await autoFacts({DB: {prepare: () => { throw new Error('D1 is down'); }}}, s), null);
  } finally { console.error = log; }
  assert.match(said.join(), /D1 is down/);
});

test('ownerFacts: the owner can leave any fact out, clear them all, and is told in plain words what to fix', () => {
  const s = story('Nintendo opens a lab', 'Nintendo opened a chip lab on Dec. 21.');
  assert.deepEqual(ownerFacts({who: ['Nintendo'], what: '', when: '', where: []}, s), {facts: {who: ['Nintendo']}});
  assert.deepEqual(ownerFacts({where: [' Fresno,  California '], who: ['Nintendo (chipmaker)']}, s), {facts: {who: ['Nintendo (chipmaker)'], where: ['Fresno, California']}});
  for (const none of [null, {}, {who: [], what: ' ', when: '', where: ['']}]) assert.deepEqual(ownerFacts(none, s), {facts: null}, JSON.stringify(none));
  assert.match(ownerFacts({when: 'last night'}, s).error, /^Key facts: When: give the exact date/);
  assert.match(ownerFacts({who: ['Nintendo', 'nintendo']}, s).error, /^Key facts: Who: "nintendo" is listed twice/);
  assert.match(ownerFacts({who: ['A1', 'B1', 'C1', 'D1', 'E1', 'F1']}, s).error, /Who: 6 entries; give 1–5/);
  for (const bad of ['Nintendo', ['Nintendo'], {who: 'Nintendo'}, {who: [5]}, {mood: 'calm'}]) assert.ok(ownerFacts(bad, s).error, JSON.stringify(bad));
});

test('fillDrafts: fills in and marks the drafts waiting without key facts, a few at a time, and touches nothing else', async () => {
  const {db, env, add, row} = setup();
  db.exec("UPDATE stories SET status='rejected' WHERE status='pending'");
  const text = 'Nintendo opened a chip lab in Fresno, California, on Dec. 21.', own = {who: ['Nintendo'], what: 'Written by hand.'};
  const first = add('First', text), second = add('Second', text), written = add('Written', text, own);
  const live = add('Live', text, null, {status: 'published'}), gone = add('Gone', text, null, {removed: 1});
  assert.deepEqual(await fillDrafts(env, {sql: ' AND 1=?', args: [0]}), {changed: 0, more: false}, 'the admin check is part of the change itself');
  assert.deepEqual(await fillDrafts(env, undefined, 1), {changed: 1, more: true});
  assert.deepEqual(await fillDrafts(env), {changed: 1, more: false});
  assert.deepEqual(await fillDrafts(env), {changed: 0, more: false});
  for (const id of [first, second]) { assert.deepEqual(JSON.parse(row(id).facts).where, ['Fresno, California']); assert.equal(row(id).facts_auto, 1); }
  assert.deepEqual(row(written), {facts: JSON.stringify(own), facts_auto: 0});
  for (const id of [live, gone]) assert.deepEqual(row(id), {facts: null, facts_auto: 0});
});

