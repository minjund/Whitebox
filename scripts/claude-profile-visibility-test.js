'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { ClaudeProfileVisibilityStore } = require('../src/claudeProfileVisibilityStore');
const { claudeProfileId } = require('../src/claudeHomes');

module.exports = async function claudeProfileVisibilityTest() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'whitebox-profile-visibility-'));
  try {
    const file = path.join(root, 'data', 'claude-profile-visibility.json');
    const a = claudeProfileId(path.join(root, '.claude-a')), gone = claudeProfileId(path.join(root, '.claude-gone'));
    const errors = [];
    const open = () => new ClaudeProfileVisibilityStore(file, error => errors.push(error));
    const usage = { providers: { claude: { profiles: [{ id: a, name: 'a' }, { id: 'ffffffffffff', name: 'new' }] }, codex: {} } };
    const shown = store => store.decorate(usage).providers.claude.profiles.map(profile => profile.hidden);

    // Nothing saved yet: all shown, and no error.
    assert.deepEqual(open().snapshot(), { hidden: [] });
    assert.deepEqual(shown(open()), [false, false]);
    assert.equal(errors.length, 0);

    // Kept across a restart, the id of a folder that is not there included.
    const store = open();
    store.setHidden(a, true);
    store.setHidden(gone, true);
    assert.deepEqual(open().snapshot(), { hidden: [a, gone] });
    assert.deepEqual(shown(open()), [true, false], 'a new profile is shown');
    assert.equal(usage.providers.claude.profiles[0].hidden, undefined, 'the usage answer itself is not changed');
    open().setHidden(a, false);
    assert.deepEqual(open().snapshot(), { hidden: [gone] });

    for (const [id, value] of [['../../etc', true], ['ABCDEF012345', true], [a, 'yes'], [undefined, true]]) {
      assert.throws(() => open().setHidden(id, value), /Unknown Claude profile/u);
    }

    // A damaged file hides nothing, says so once, and the next choice repairs it.
    for (const text of ['{ not json', '{"hidden":"all"}', 'null', '']) {
      await fs.writeFile(file, text);
      errors.length = 0;
      const damaged = open();
      assert.deepEqual(shown(damaged), [false, false], JSON.stringify(text));
      assert.deepEqual(damaged.snapshot(), { hidden: [] });
      assert.equal(errors.length, 1);
    }
    await fs.writeFile(file, JSON.stringify({ hidden: [7, 'nope', a] }));
    assert.deepEqual(open().snapshot(), { hidden: [a] }, 'only ids are read');
    open().setHidden(a, true);
    assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), { hidden: [a] });

    // A save that fails changes nothing: a folder stands where the file is written first.
    const failing = open();
    failing.read();
    await fs.mkdir(`${file}.tmp`);
    assert.throws(() => failing.setHidden(a, false));
    assert.deepEqual(failing.snapshot(), { hidden: [a] });
    assert.deepEqual(open().snapshot(), { hidden: [a] });
    console.log('PASS Claude profile visibility: saved across restarts, missing or damaged shows all, a failed save changes nothing');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
};

if (require.main === module) module.exports().catch(error => { console.error(error); process.exitCode = 1; });
