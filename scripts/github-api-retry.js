'use strict';

// The unauthenticated GitHub API counts requests per network address, and
// hosted runners share theirs: such a 403 says nothing about the release that
// is being checked. When GitHub says until when it refuses, this waits for that
// moment; a 403 without one (no permission, for example) is asked again twice
// within about a minute. Tries and total wait are bounded. Every other answer
// goes back at once, and so does the last 403: the caller still fails on it.
const SHORT_WAITS_MS = Object.freeze([15_000, 45_000]);
const MAX_LIMIT_WAITS = 3;
const MAX_TOTAL_WAIT_MS = 62 * 60_000; // The limit starts over every hour.

function headerNumber(response, name) {
  const value = response.headers && response.headers.get(name);
  return value && /^\d+$/.test(value) ? Number(value) : null;
}

// https://docs.github.com/rest/using-the-rest-api/best-practices-for-using-the-rest-api#handle-rate-limit-errors-appropriately
function limitWaitMs(response, now) {
  const retryAfter = headerNumber(response, 'retry-after');
  if (retryAfter !== null) return Math.max(1, retryAfter) * 1000;
  const reset = headerNumber(response, 'x-ratelimit-reset');
  if (headerNumber(response, 'x-ratelimit-remaining') !== 0 || reset === null) return null;
  return Math.max(1000, reset * 1000 - now + 2000);
}

async function fetchRetryingForbidden(request, options = {}) {
  const wait = options.wait || (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const now = options.now || Date.now;
  const log = options.log || (line => process.stderr.write(`${line}\n`));
  let waited = 0, limitWaits = 0, shortWaits = 0;
  for (;;) {
    const response = await request();
    if (response.status !== 403) return response;
    const limited = limitWaitMs(response, now());
    const delay = limited !== null
      ? (limitWaits++ < MAX_LIMIT_WAITS ? limited : null)
      : SHORT_WAITS_MS[shortWaits++] ?? null;
    const giveUp = delay === null || waited + delay > MAX_TOTAL_WAIT_MS;
    const why = limited === null ? 'no end of a rate limit given'
      : `rate limit, over at ${new Date(now() + limited).toISOString()}`;
    log(`GitHub API answered 403 (${why}): ${giveUp ? 'giving up' : `asking again in ${Math.ceil(delay / 1000)} s`}`);
    if (giveUp) return response;
    if (response.body) await response.body.cancel().catch(() => {});
    waited += delay;
    await wait(delay);
  }
}

module.exports = { MAX_LIMIT_WAITS, MAX_TOTAL_WAIT_MS, SHORT_WAITS_MS, fetchRetryingForbidden };
