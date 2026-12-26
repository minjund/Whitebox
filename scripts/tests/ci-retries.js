'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { MAX_LIMIT_WAITS, MAX_TOTAL_WAIT_MS, SHORT_WAITS_MS, fetchRetryingForbidden } = require('../github-api-retry');
const { checkUpdateCompatibilityCohorts, readCohortManifest } = require('../check-update-compatibility-cohorts');
const { fetchRelease } = require('../check-legacy-update-channel');
const { DETACH_PAUSES_MS, copyFromDmg, downloadOfficialFile } = require('../official-download');
const { classifyNameStatus } = require('../updater-review-scope');

// Answers with each status in turn (the last one repeats) and records the waits.
function api(statuses, { headers = {}, body = '{}', now = 1_000_000 } = {}) {
  const seen = { calls: 0, waits: [], authorization: [], logs: [] };
  return { seen,
    fetch: async (_url, init) => {
      const status = statuses[Math.min(seen.calls, statuses.length - 1)];
      seen.calls += 1;
      if (init) seen.authorization.push(Object.hasOwn(init.headers, 'Authorization'));
      return new Response(status === 200 ? body : 'refused', { status, headers: status === 403 ? headers : {} });
    },
    retry: { wait: async ms => { seen.waits.push(ms); }, now: () => now, log: line => seen.logs.push(line) } };
}

function registerCiRetryTests({ test, temp, root }) {
  test('DMG는 바쁠 때만 정해진 횟수까지 장치 이름으로 다시 분리하고, 강제로 떼지 않으며, 복사 오류를 가리지 않는다', () => {
    const busy = { status: 16, stderr: 'hdiutil: couldn\'t eject "disk2" - Resource busy' };
    const attached = { status: 0, stdout: '/dev/disk2          \tGUID_partition_scheme\n/dev/disk3s1        \tApple_APFS\t/m\n' };
    const copy = ({ attach = attached, ditto = { status: 0 }, detach = [{ status: 0 }] } = {}) => {
      const seen = { calls: [], waits: [], logs: [], error: null };
      let detaches = 0;
      try {
        copyFromDmg('/a.dmg', '/m', 'Whitebox.app', '/t', { sleep: ms => seen.waits.push(ms), log: line => seen.logs.push(line), run: (file, args) => {
          seen.calls.push([path.posix.basename(file), ...args]);
          if (args[0] === 'attach') return attach;
          if (args[0] !== 'detach') return ditto;
          detaches += 1;
          return detach[Math.min(detaches, detach.length) - 1];
        } });
      } catch (error) { seen.error = error; }
      const detached = seen.calls.filter(call => call[1] === 'detach');
      assert(detached.every(call => call.length === 3 && call[2] === '/dev/disk2'), 'the disk is named by its device, without -force');
      return { ...seen, detaches: detached.length };
    };

    const fine = copy();
    assert.equal(fine.error, null);
    assert.deepEqual(fine.calls, [['hdiutil', 'attach', '/a.dmg', '-nobrowse', '-readonly', '-mountpoint', '/m'],
      ['ditto', path.join('/m', 'Whitebox.app'), '/t'], ['hdiutil', 'detach', '/dev/disk2']]);

    const later = copy({ detach: [busy, busy, { status: 0 }] });
    assert.equal(later.error, null);
    assert.equal(later.detaches, 3);
    assert.deepEqual(later.waits, DETACH_PAUSES_MS.slice(0, 2));

    const worded = copy({ detach: [{ ...busy, status: 1 }, { status: 0 }] });
    assert.equal(worded.error, null, 'the message counts as well as the exit code');
    assert.equal(worded.detaches, 2);

    const never = copy({ detach: [busy] });
    assert.match(never.error.message, /DMG detach failed \(exit 16\).*Resource busy/, 'busy to the end is a failure');
    assert.equal(never.detaches, DETACH_PAUSES_MS.length + 1);

    const other = copy({ detach: [{ status: 1, stderr: 'hdiutil: detach failed - No such file or directory' }, { status: 0 }] });
    assert.match(other.error.message, /DMG detach failed \(exit 1\)/);
    assert.equal(other.detaches, 1, 'another error is not tried again');
    const stopped = copy({ detach: [{ status: null, error: new Error('spawn failed') }, { status: 0 }] });
    assert.equal(stopped.error.message, 'spawn failed');
    assert.equal(stopped.detaches, 1);

    const noCopy = copy({ ditto: { status: 1, stderr: 'ditto: No space left' }, detach: [busy] });
    assert.match(noCopy.error.message, /Copy from DMG failed.*No space left/, 'the first error is the one reported');
    assert.equal(noCopy.detaches, DETACH_PAUSES_MS.length + 1, 'a failed copy still detaches the disk');
    assert.match(noCopy.logs.at(-1), /DMG detach failed/);

    const noAttach = copy({ attach: { status: 1, stderr: 'hdiutil: attach failed' } });
    assert.match(noAttach.error.message, /DMG attach failed/);
    assert.equal(noAttach.calls.length, 1);
  });

  test('공개 latest 조회는 성공하면 한 번만 부르고, 403일 때만 인증 없이 정해진 횟수까지 다시 부른다', async () => {
    const manifest = readCohortManifest();
    const fixed = manifest.previousFixed;
    const body = JSON.stringify({ tag_name: `v${fixed.version}`, draft: false, prerelease: false, assets: [{
      name: `Whitebox-Setup-${fixed.version}.exe`, state: 'uploaded', browser_download_url: fixed.url,
      size: fixed.size, digest: `sha256:${fixed.sha256}` }] });
    const check = mock => checkUpdateCompatibilityCohorts({ manifest, fetch: mock.fetch, retry: mock.retry });

    const fine = api([200], { body });
    assert.equal((await check(fine)).version, fixed.version);
    assert.equal(fine.seen.calls, 1);

    const limited = api([403, 403, 200], { body });
    assert.equal((await check(limited)).version, fixed.version);
    assert.equal(limited.seen.calls, 3);
    assert.deepEqual(limited.seen.waits, SHORT_WAITS_MS);
    assert.deepEqual(limited.seen.authorization, [false, false, false], 'a retry stays unauthenticated');

    const refused = api([403]);
    await assert.rejects(check(refused), /latest stable release API failed \(403\)/, 'a 403 to the end is a failure');
    assert.equal(refused.seen.calls, SHORT_WAITS_MS.length + 1);

    for (const status of [401, 404, 429, 500, 503]) {
      const other = api([status, 200], { body });
      await assert.rejects(check(other), new RegExp(`API failed \\(${status}\\)`));
      assert.equal(other.seen.calls, 1, `${status} is not asked again`);
    }

    const wrong = api([403, 200], { body: body.replace(`v${fixed.version}`, 'v0.0.1') });
    await assert.rejects(check(wrong), /does not match public latest stable/, 'the answer after a retry is still checked');
  });

  test('403은 GitHub가 알린 해제 시각까지만 기다리고, 시각이 없으면 1분 안에, 한도를 넘으면 바로 실패한다', async () => {
    const now = 1_000_000, ask = mock => fetchRetryingForbidden(() => mock.fetch(), mock.retry);
    const limit = seconds => ({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(now / 1000 + seconds) });
    const reset = api([403, 200], { now, headers: limit(600) });
    assert.equal((await ask(reset)).status, 200);
    assert.deepEqual(reset.seen.waits, [602_000]);
    assert.match(reset.seen.logs[0], /rate limit, over at 1970-01-01T00:26:42\.000Z.*asking again in 602 s/, 'the log says why and until when');
    const after = api([403, 200], { headers: { 'retry-after': '30' } });
    assert.equal((await ask(after)).status, 200);
    assert.deepEqual(after.seen.waits, [30_000]);

    for (const headers of [{}, { 'x-ratelimit-remaining': '41', 'x-ratelimit-reset': String(now / 1000 + 3000) }]) {
      const denied = api([403], { now, headers });
      assert.equal((await ask(denied)).status, 403);
      assert.deepEqual(denied.seen.waits, SHORT_WAITS_MS, 'a refusal that is no rate limit is not waited for');
      assert(SHORT_WAITS_MS.reduce((sum, ms) => sum + ms, 0) <= 60_000);
    }
    const forever = api([403], { now, headers: limit(60) });
    assert.equal((await ask(forever)).status, 403);
    assert.equal(forever.seen.calls, MAX_LIMIT_WAITS + 1);
    assert.match(forever.seen.logs.at(-1), /giving up/);
    const far = api([403, 200], { now, headers: limit(MAX_TOTAL_WAIT_MS / 1000) });
    assert.equal((await ask(far)).status, 403);
    assert.deepEqual(far.seen.waits, []);
    const often = api([403], { headers: { 'retry-after': '1500' } });
    assert.equal((await ask(often)).status, 403);
    assert(often.seen.waits.reduce((sum, ms) => sum + ms, 0) <= MAX_TOTAL_WAIT_MS, 'the total wait is bounded');
  });

  test('옛 채널 확인도 403만 다시 묻고, 끝까지 403이면 실패한다', async () => {
    const limited = api([403, 200], { body: '{"tag_name":"v1.6.23"}' });
    assert.equal((await fetchRelease(limited.fetch, 'https://legacy.test/', '', limited.retry)).tag_name, 'v1.6.23');
    assert.deepEqual(limited.seen.authorization, [false, false]);
    const refused = api([403]);
    await assert.rejects(fetchRelease(refused.fetch, 'https://legacy.test/', '', refused.retry), /failed \(403\)/);
    assert.equal(refused.seen.calls, SHORT_WAITS_MS.length + 1);
    const missing = api([404, 200]);
    await assert.rejects(fetchRelease(missing.fetch, 'https://legacy.test/', '', missing.retry), /failed \(404\)/);
    assert.equal(missing.seen.calls, 1);
  });

  test('공식 파일 다운로드는 끊기면 받은 곳부터 잇고, 없는 파일은 바로, 끝내 못 받으면 시간 안에 실패한다', () => {
    const file = path.join(temp, 'official-download.bin');
    const download = (steps, totalMs) => {
      let clock = 0;
      const seen = { runs: [], sleeps: [] };
      fs.rmSync(file, { force: true });
      const run = args => {
        const step = steps[Math.min(seen.runs.length, steps.length - 1)];
        seen.runs.push({ args, had: fs.existsSync(file) ? fs.statSync(file).size : 0 });
        clock += step.ms || 0;
        if (step.bytes) fs.appendFileSync(file, 'x'.repeat(step.bytes));
        return { status: step.exit, stdout: `${step.http || '000'} ${step.etag || ''}` };
      };
      const go = () => downloadOfficialFile('https://official.test/Whitebox.dmg', file,
        { run, sleep: ms => { seen.sleeps.push(ms); clock += ms; }, now: () => clock, log() {}, totalMs });
      return { seen, go };
    };

    const once = download([{ exit: 0, bytes: 10, http: 200 }]);
    once.go();
    assert.equal(once.seen.runs.length, 1);

    const resumed = download([{ exit: 28, bytes: 4, http: 200 }, { exit: 7 }, { exit: 22, http: 503 }, { exit: 0, bytes: 6, http: 206 }]);
    resumed.go();
    assert.deepEqual(resumed.seen.runs.map(item => item.had), [0, 4, 4, 4], 'the received part is kept');
    assert(resumed.seen.runs.every(({ args }) => args[args.indexOf('--continue-at') + 1] === '-'));
    assert.equal(fs.statSync(file).size, 10);

    const restarted = download([{ exit: 28, bytes: 4, http: 200 }, { exit: 33, http: 200 }, { exit: 0, bytes: 10, http: 200 }]);
    restarted.go();
    assert.deepEqual(restarted.seen.runs.map(item => item.had), [0, 4, 0], 'a server without ranges starts over');

    const changed = download([{ exit: 28, bytes: 4, http: 200, etag: '"a"' }, { exit: 0, bytes: 6, http: 206, etag: '"b"' }, { exit: 0, bytes: 9, http: 200, etag: '"b"' }]);
    changed.go();
    assert.deepEqual(changed.seen.runs.map(item => item.had), [0, 4, 0], 'another file is never joined to the first part');
    assert.equal(fs.statSync(file).size, 9);
    const same = download([{ exit: 28, bytes: 4, http: 200, etag: '"a"' }, { exit: 7 }, { exit: 0, bytes: 6, http: 206, etag: '"a"' }]);
    same.go();
    assert.deepEqual(same.seen.runs.map(item => item.had), [0, 4, 4]);

    for (const step of [{ exit: 22, http: 404 }, { exit: 56, http: 404 }, { exit: 22, http: 403 }, { exit: 60 }, { exit: null }]) {
      const refused = download([step, { exit: 0, bytes: 10 }]);
      assert.throws(refused.go, /Official download failed/);
      assert.equal(refused.seen.runs.length, 1);
    }

    const offline = download([{ exit: 28, ms: 15_000 }], 300_000);
    assert.throws(offline.go, /did not finish in time/);
    assert(offline.seen.runs.length > 3);
    assert(offline.seen.runs.length * 15_000 + offline.seen.sleeps.reduce((sum, ms) => sum + ms, 0) <= 300_000 + 15_000);
  });

  for (const name of ['desktop-ci', 'release']) test(`${name}의 Mac 패키징은 디스크 이미지가 사용 중일 때만 빈 폴더에서 다시 만들고, 다른 실패와 반복 실패는 실패로 남긴다`, () => {
    if (process.platform === 'win32') return; // The step runs in bash on a Mac.
    const workflow = fs.readFileSync(path.join(root, `.github/workflows/${name}.yml`), 'utf8').replace(/\r\n/g, '\n');
    const step = workflow.match(/- name: Package macOS \(repackage only after a busy DMG eject\)\n[\s\S]*?run: \|\n((?: {10}.*\n)+)/);
    assert(step, 'the Mac build has its packaging step');
    const script = step[1].replace(/^ {10}/gm, '').replace('${{ matrix.command }}', 'npm run dist:mac');
    const busy = 'dmgbuild.core.DMGError: Unable to detach device cleanly: hdiutil: couldn\'t eject "disk2" - Resource busy';
    // Use functions in the test shell so the runner never has to execute files from its temp directory.
    const build = results => {
      const directory = fs.mkdtempSync(path.join(temp, 'package-mac-'));
      results.forEach(([code, text], index) => fs.writeFileSync(path.join(directory, `result-${index + 1}`), `${code}\n${text}\n`));
      const fixture = `
        sudo() { return 0; }
        hdiutil() { return 0; }
        sleep() { return 0; }
        npm() {
          n=$(( $(cat ../count 2>/dev/null || echo 0) + 1 ))
          echo "$n" > ../count
          mkdir -p release
          touch "release/build-$n"
          f=../result-$n
          [ -f "$f" ] || f=../result-${results.length}
          tail -n +2 "$f"
          return "$(head -1 "$f")"
        }
      `;
      const work = path.join(directory, 'work');
      fs.mkdirSync(work);
      // The same options as the runner's "shell: bash": -e ends the step at the first unchecked failure.
      const result = spawnSync('/bin/bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', fixture + script], {
        cwd: work, encoding: 'utf8', env: { PATH: '/usr/bin:/bin', RUNNER_TEMP: directory },
      });
      assert.ifError(result.error);
      const countFile = path.join(directory, 'count');
      assert(fs.existsSync(countFile), `Packaging fixture never ran (status ${result.status}): ${result.stderr || result.stdout}`);
      return { code: result.status, builds: Number(fs.readFileSync(countFile, 'utf8')), files: fs.readdirSync(path.join(work, 'release')) };
    };
    assert.deepEqual(build([[0, 'done']]), { code: 0, builds: 1, files: ['build-1'] });
    assert.deepEqual(build([[1, busy], [0, 'done']]), { code: 0, builds: 2, files: ['build-2'] }, 'nothing of the failed build is left');
    assert.deepEqual(build([[1, busy]]), { code: 1, builds: 3, files: ['build-3'] }, 'busy to the end is a failure');
    const others = ['Error: notarization failed', 'hdiutil: create failed - Resource busy'];
    // The release repackages after any failed detach of the image it just built.
    if (name === 'desktop-ci') others.push('DMGError: Unable to detach device cleanly: no such device');
    for (const text of others) {
      assert.deepEqual(build([[7, text], [0, 'done']]), { code: 7, builds: 1, files: ['build-1'] }, text);
    }
  });

  test('재시도 스크립트를 바꾸면 업데이트 호환성 검사가 돈다', () => {
    for (const name of ['github-api-retry', 'official-download']) {
      assert.equal(classifyNameStatus(`M\tscripts/${name}.js`).sensitive, true, name);
    }
  });
}

module.exports = { registerCiRetryTests };
