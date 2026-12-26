'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict');
const { httpProblem } = require('../electron/http-problem.cjs');
test('a refused request names the reason and the next step, never its status code', () => {
  for (const [status, words] of [[401, /refused the key/], [403, /refused the key/], [402, /no credit left/], [404, /model or address/], [429, /limiting requests/], [500, /Try again later/], [503, /Try again later/], [418, /refused the request/]]) {
    const text = httpProblem('The provider', status);
    assert.match(text, words); assert.doesNotMatch(text, /\d{3}|HTTP/);
  }
});
