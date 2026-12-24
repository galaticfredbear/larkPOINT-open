import test from 'node:test';
import assert from 'node:assert/strict';
import {logError, keepOutOfLogs, tokenInAddress} from '../logs.js';

test('requests with search words or anything like a token write no log line', () => {
  const quiet = path => keepOutOfLogs(new URL('https://larkpoint.test' + path));
  for (const path of ['/api/feed?q=flu', '/api/feed?sort=newest&q=x', '/api/feed?q=', '/api/bot/me?token=1', '/api/bot/me?apiKey=1', '/api/bot/me?Authorization=1',
    '/api/bot/me?bearer', '/api/bot/me?x=lpk_abc', '/api/bot/me?LPK_abc', '/api/story?id=1&x=%6Cpk_abc', '/anything?a=b&lpk_x=1'])
    assert.equal(quiet(path), true, path);
  for (const path of ['/api/feed', '/api/feed?sort=newest', '/api/story?id=289', '/api/review?area=bots', '/api/bot/stories?tag=tech&limit=5&before=9',
    '/api/bot/comments?status=held&story=3', '/story/289', '/feed.xml'])
    assert.equal(quiet(path), false, path);
  assert.equal(tokenInAddress(new URL('https://larkpoint.test/api/feed?q=flu')), false);
});

test('log lines never keep emails, addresses, IDs or quoted input', () => {
  const line = logError(new Error('Bad value "someone typed this" from a.reader@example.com at https://push.example.net/abc?x=1 for 3f2a9c1e-0b7d-4c1a-9e2f-1234567890ab and 0123456789abcdef0123456789abcdef'));
  assert.equal(line, 'Bad value "…" from [email] at [address] for [id] and [id]');
  assert.equal(logError('D1_ERROR: no such column: foo'), 'D1_ERROR: no such column: foo');
  assert.ok(logError('x'.repeat(500)).length <= 300);
});

