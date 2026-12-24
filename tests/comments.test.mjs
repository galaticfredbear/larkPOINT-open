import test from 'node:test';
import assert from 'node:assert/strict';
import {checkWords, contactKind, cleanComment, threatPhrase, BUILT_IN, WORD_RULE} from '../comments.js';

test('swear words are starred out, keeping the first letter', () => {
  assert.deepEqual(checkWords('What the fuck is this shit'), {text: 'What the f*** is this s***', hold: []});
  assert.equal(checkWords('fuuuuck that, sh1t happens').text, 'f*** that, s*** happens');
  assert.equal(checkWords('That bastard 🐶 is pissed off').text, 'That b****** 🐶 is p***ed off');
});

test('everyday words, places and names are left alone', () => {
  for (const text of ['Scunthorpe United beat Essex', 'the class assessed the assassin in Massachusetts', 'fire retardant was dropped on the ridge',
    'flame retardants', 'she graduated summa cum laude', 'a cocktail party in Hancock', 'Dick Durbin and Dick Cheney spoke', 'Dick Van Dyke turns 101',
    'shiitake mushrooms', 'the analysis shows', 'same-sex marriage', 'a rape trial began', 'the hooker scored a try', 'Japan and Pakistan', 'Titan rocket',
    'Arsenal won', 'cucumber salad', 'raccoons in Coon Rapids', 'the Negro Leagues museum']) {
    assert.deepEqual(checkWords(text), {text, hold: []}, text);
  }
});

test('slurs hold the comment for the admin instead of starring it', () => {
  assert.deepEqual(checkWords('you are a retard'), {text: 'you are a retard', hold: ['retard']});
  assert.deepEqual(checkWords('a wetback and a shit'), {text: 'a wetback and a s***', hold: ['wetback']});
  assert.deepEqual(checkWords('those spics').hold, ['spic']);
});

test('more slurs, including plurals with double letters, hold the comment', () => {
  for (const [text, word] of [['zipperheads', 'zipperhead'], ['jungle bunnies', 'jungle bunnies'], ['pickaninny', 'pickaninny'], ['trannies', 'trannie'],
    ['libtards', 'libtard'], ['spazz', 'spaz'], ['greaseballs', 'greaseball'], ['camel jockeys', 'camel jockey']]) {
    assert.deepEqual(checkWords(text).hold, [word], text);
  }
  for (const text of ['bunny rabbits at Easter', 'custard and sauerkraut', 'krautrock records', 'migrants on Lesbos', 'a Chinatown parade']) {
    assert.deepEqual(checkWords(text), {text, hold: []}, text);
  }
  assert.ok(BUILT_IN.star > 30 && BUILT_IN.hold > 40, JSON.stringify(BUILT_IN));
});

test('threats and telling someone to hurt themselves hold the comment', () => {
  for (const text of ['kill yourself', 'just kys', 'go hang yourself', 'I will kill you', 'I’ll kill you', 'im gonna stab u', 'we are going to hurt you',
    'i hope you die', 'you deserve to die', 'neck yourself', 'kill urself']) {
    assert.ok(threatPhrase(text), text);
  }
  for (const text of ['the cold will kill you', 'shoot yourself in the foot', 'take the pressure off yourself', 'that vote killed you in the polls',
    'I would kill for that pizza', 'you should diet', 'I hope you did', 'will it hurt you?', 'the Kyshtym disaster']) {
    assert.equal(threatPhrase(text), null, text);
  }
});

test('admin words: star out or hold, and the list can change', () => {
  const words = [{word: 'blorp', action: 'star'}, {word: 'zorg', action: 'hold'}];
  assert.deepEqual(checkWords('a blorp and a zorg', words), {text: 'a b**** and a zorg', hold: ['zorg']});
  assert.deepEqual(checkWords('a blorp and a zorg', []), {text: 'a blorp and a zorg', hold: []});
  assert.equal(checkWords('blorpy is a whole other word', words).text, 'blorpy is a whole other word');
  // Words with double letters match too, and the whole word is starred.
  assert.equal(checkWords('a muppet and a buzz', [{word: 'muppet', action: 'star'}, {word: 'buzz', action: 'star'}]).text, 'a m**** and a b***');
  assert.deepEqual(checkWords('a puppy', [{word: 'puppy', action: 'hold'}]).hold, ['puppy']);
  assert.ok(WORD_RULE.test('two words') && WORD_RULE.test('it\'s') && !WORD_RULE.test('a') && !WORD_RULE.test('bad|pattern') && !WORD_RULE.test('[x]'));
});

test('links, emails, phone numbers and street addresses are refused', () => {
  const cases = {
    'see https://example.com/page': 'link', 'go to www.example.org': 'link', 'buy at cheap-pills.ru now': 'link', 'visit Example.COM today': 'link',
    'mail me at someone@example.com': 'email', 'write to jane at gmail': 'email', 'jane (at) yahoo': 'email',
    'call 555-123-4567': 'phone', 'call (555) 123 4567': 'phone', 'text +1 555 123 4567': 'phone', 'ring 555-1234': 'phone', 'call 5551234567': 'phone',
    'I live at 12 Oak Hill Rd': 'address', 'come to 1600 Pennsylvania Avenue': 'address', 'meet at 42 elm street': 'address',
    'john [at] example [dot] com': 'email', 'jane (at) site': 'email', 'example (dot) com': 'link', 'PO Box 123': 'address',
    'P.O. Box 77, Austin': 'address', 'call 555 1234': 'phone', 'text me at 5551234': 'phone'
  };
  for (const [text, kind] of Object.entries(cases)) assert.equal(contactKind(text), kind, text);
});

test('ordinary comments with numbers, dates and periods are fine', () => {
  for (const text of ['I agree 100 percent the way they did it', 'won 3 games in St Louis', 'The U.S. economy grew 2.5% in 2024-2025.',
    'I agree.Me too.', 'The vote.In the end it passed', 'Section 230 was passed in 1996', 'Scores: 3-1, 21-14 and 110-102', 'Jan. 5, 2026 at 3:30 p.m.',
    'They spent $1,500,000 on it', 'look at the dot com bubble', 'The 49ers beat the Rams 24-17', 'He drove 5 miles down the road',
    '@sam I think you are right', 'e.g. the plan, i.e. the budget', 'Prices rose at most stores', 'the text of the 2024 1099 rules',
    'call 911 now', 'Box 5 in the PO']) {
    assert.equal(contactKind(text), null, text);
  }
});

test('cleanComment removes invisible characters that can split a word', () => {
  assert.equal(checkWords(cleanComment('f​uck this')).text, 'f*** this');
  assert.equal(cleanComment('ｗｗｗ．example．com'), 'www.example.com');
  assert.equal(cleanComment('family 👨‍👩‍👧 photo'), 'family 👨‍👩‍👧 photo');
});
