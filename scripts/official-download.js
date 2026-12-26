'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// Downloads one published file with curl. A slow or broken transfer goes on
// from the bytes it already has, and a failed connection is tried again after a
// pause, until the total time is used up. Bytes of two different files never
// come together: without ranges, or with another ETag, it starts over. A
// missing file or another refusal fails at once. This only fetches: the caller
// checks size and SHA-256 of the whole file.
const TOTAL_MS = 15 * 60_000;
const PAUSES_MS = Object.freeze([2_000, 5_000, 15_000, 30_000, 60_000]);
// Name lookup, connection, cut or stalled transfer, TLS and network errors.
const TRANSIENT_EXITS = new Set([5, 6, 7, 16, 18, 28, 35, 52, 55, 56, 92]);
const TRANSIENT_STATUS = new Set([408, 429, 500, 502, 503, 504]);
const RANGE_REFUSED_EXIT = 33;

function runCurl(args, timeout) {
  return spawnSync('/usr/bin/curl', args, { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', timeout });
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function downloadOfficialFile(url, file, options = {}) {
  const run = options.run || runCurl;
  const sleep = options.sleep || sleepSync;
  const now = options.now || Date.now;
  const log = options.log || (line => process.stderr.write(`${line}\n`));
  const deadline = now() + (options.totalMs || TOTAL_MS);
  let etag = '';
  for (let attempt = 0; ; attempt += 1) {
    const seconds = Math.max(1, Math.floor((deadline - now()) / 1000));
    const result = run([
      '--fail', '--location', '--silent', '--show-error', '--continue-at', '-',
      '--connect-timeout', '15', '--speed-limit', '10240', '--speed-time', '30',
      '--max-time', String(seconds), '--write-out', '%{http_code} %header{etag}', '--output', file, url,
    ], (seconds + 10) * 1000);
    if (result.error) throw result.error;
    const answer = String(result.stdout || '').trim().match(/^(\d{3})\s*(.*)$/) || [];
    const code = Number(answer[1]) || 0;
    const sent = code === 200 || code === 206;
    const changed = Boolean(sent && etag && answer[2] !== etag);
    if (result.status === 0 && !changed) return;
    const reason = `curl exit ${result.status}, HTTP ${code}${changed ? ', another file than before' : ''}`;
    // The answer decides first: over HTTP/2 curl reports a 404 as exit 56 too.
    const retry = changed || (code >= 400 ? TRANSIENT_STATUS.has(code)
      : TRANSIENT_EXITS.has(result.status) || result.status === RANGE_REFUSED_EXIT);
    if (!retry) throw new Error(`Official download failed (${reason}): ${url}`);
    if (changed || result.status === RANGE_REFUSED_EXIT) {
      fs.rmSync(file, { force: true });
      etag = '';
    } else if (sent && !etag) etag = answer[2];
    const pause = PAUSES_MS[Math.min(attempt, PAUSES_MS.length - 1)];
    if (now() + pause >= deadline) throw new Error(`Official download did not finish in time (${reason}): ${url}`);
    const kept = fs.existsSync(file) ? fs.statSync(file).size : 0;
    log(`Download interrupted (${reason}); ${kept} bytes kept, next try in ${pause / 1000} s: ${url}`);
    sleep(pause);
  }
}

// Copies one item out of a DMG and detaches it again. Something else on the Mac
// can still hold the disk for a moment; only that answer (EBUSY) is tried again,
// a fixed number of times and never by force. The disk is named by its device,
// because a volume that is already unmounted has no mount point left to name.
const BUSY_EXIT = 16;
const DETACH_PAUSES_MS = Object.freeze([1_000, 2_000, 4_000, 8_000]);

function runTool(file, args) {
  return spawnSync(file, args, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
}

function copyFromDmg(dmg, mount, item, target, options = {}) {
  const run = options.run || runTool;
  const sleep = options.sleep || sleepSync;
  const log = options.log || (line => process.stderr.write(`${line}\n`));
  const failure = (what, result) => result.error
    || (result.status === 0 ? null : new Error(`${what} failed (exit ${result.status}): ${String(result.stderr || '').trim()}`));
  const attached = run('/usr/bin/hdiutil', ['attach', dmg, '-nobrowse', '-readonly', '-mountpoint', mount]);
  const attachError = failure('DMG attach', attached);
  if (attachError) throw attachError;
  const device = (String(attached.stdout || '').match(/^\/dev\/disk\d+/m) || [mount])[0];
  const copyError = failure('Copy from DMG', run('/usr/bin/ditto', [path.join(mount, item), target]));
  let detachError;
  for (let attempt = 0; ; attempt += 1) {
    const result = run('/usr/bin/hdiutil', ['detach', device]);
    detachError = failure('DMG detach', result);
    const busy = result.status === BUSY_EXIT || /- Resource busy\s*$/.test(String(result.stderr || ''));
    if (!detachError || !busy || attempt >= DETACH_PAUSES_MS.length) break;
    log(`${detachError.message}; next try in ${DETACH_PAUSES_MS[attempt] / 1000} s`);
    sleep(DETACH_PAUSES_MS[attempt]);
  }
  // The copy failed first, so its error is the one to report.
  if (copyError && detachError) log(detachError.message);
  if (copyError || detachError) throw copyError || detachError;
}

module.exports = { DETACH_PAUSES_MS, copyFromDmg, downloadOfficialFile };
