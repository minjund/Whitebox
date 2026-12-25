# Releasing

The current `package.json` distribution channel is `internal`, so tag builds
may publish unsigned desktop artifacts for controlled testing. Windows and
macOS in-app updates still require an exact trusted GitHub Release URL,
filename, size, and SHA-256 digest before the internal unsigned exception is
used.

Before changing the channel to production, configure these GitHub Actions
secrets and restore fail-closed credential and post-build signature gates:

- `WINDOWS_CSC_LINK` and `WINDOWS_CSC_KEY_PASSWORD`: Windows code-signing
  certificate and password accepted by electron-builder.
- `MAC_CSC_LINK` and `MAC_CSC_KEY_PASSWORD`: Developer ID Application
  certificate and password.
- `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, and `APPLE_TEAM_ID`: Apple
  notarization credentials.

Set repository variable `PUBLISH_NPM=true` only after npm Trusted Publishing is
configured for this repository and workflow.

The tag must exactly match `package.json`, for example `v1.4.0`. The workflow
performs source checks, regression and accuracy tests, production dependency
audit, and desktop integration tests. Artifacts are first attached to a draft
GitHub release. npm is then published and verified when enabled; the GitHub
release becomes public only after those gates succeed. The draft must contain
exactly the expected platform artifacts; every downloaded draft asset must be
byte-identical to its verified build artifact, and the canonical Windows Setup
and frozen-client manual alias must be byte-identical before npm publication.

## Version numbers

Pick the next version from what the release changes, compared with the latest
published release:

- Fixes only (a bug fix, a wording or layout correction, a test or release
  script change): raise the last number, for example `2.6.0` -> `2.6.1`.
- Anything new a user can do or see (a new button, screen, command or setting,
  or a changed behaviour that is not only a fix): raise the middle number and
  reset the last, for example `2.6.0` -> `2.7.0`.
- A release that mixes fixes and new features counts as new features.
- The first number changes only when the user asks for it.

Updates only compare versions, so either choice installs the same way. A
published tag is never renumbered.

Recovery may overlay the reviewed workspace E2E driver from the validation
commit while exercising the immutable tag's application sources. It must
restore that test file and prove a clean tracked tree before packaging. The
driver waits for rendered review states and retries only an explicit stale-frame
rejection that occurs before any PTY write; unknown or accepted deliveries are
never replayed. Product, dependencies, package metadata and updater checks keep
the immutable tag's bytes and all compatibility gates still run in full.
The separate pane-hide test may also be overlaid and restored by recovery.
It requires positive live PTY process IDs before capturing identity baselines,
so asynchronous pane startup is not mistaken for process replacement by X.

Windows compatibility CI and Release build the candidate once and distribute
the same three verified Windows installers to six independent GitHub-hosted
Windows cohort jobs and one separate legacy job. The complete `cohortList()` is
partitioned evenly; versions within a VM still run serially because NSIS registry
and native profile state are machine-wide. The legacy VM is separate for that
reason. Each cohort batch retains its 150-minute upper bound and the legacy path
retains 30 minutes; individual installer, ACK, renderer-ready, relaunch and cleanup
deadlines are unchanged. Queue time and hosted-runner concurrency still affect
wall time; no fixed speedup is promised before measuring real CI.

`scripts/windows-update-shards.js` binds the plan to the exact source SHA,
workflow run/attempt, full immutable input list, target version and installer
sizes/SHA-256. Every VM verifies those same candidate bytes. An always-run
collector rejects missing, duplicate, foreign, partial, failed, skipped or
cancelled attempts and requires all source versions plus the official legacy
path exactly once. Only its `verified=true` output can satisfy the stable
`Updater compatibility gate` or unblock the Release draft. Raw per-attempt logs
and receipts are retained as Actions artifacts and full coverage is shown in
the job summary. Use a fresh complete workflow run after failure; receipts and
plans from separate run attempts cannot be combined. See
[UPDATE-SHARDING.md](UPDATE-SHARDING.md) for the current matrix.

Recovery may also overlay the reviewed core updater regression fixture before
tests, then restore its immutable tag bytes before packaging. Its Windows log
contention test owns an in-process PowerShell runspace instead of an external
background job. It still requires an actual exclusive file lock, successful
transient-lock retry, permanent-lock rejection and exact log bytes. The original
40-second fixture deadline remains fatal; no helper or relaunch deadline changes.

## Updater compatibility review contract

This section is normative for release reviewers and review agents. Apply it to
changes in update discovery, asset selection, download verification, installer
launch, process/helper readiness, relaunch, packaging/version metadata, or
release workflows.

Published clients must be reviewed as immutable binaries. Build a matrix of all
supported installed cohorts and the proposed target. The current known cohorts
are published LoadToAgent 1.6.3-1.6.14 and 1.6.16-1.6.22 through the immutable
1.6.23 bridge, frozen Whitebox 1.7.3/1.7.4 through the manual installer alias,
and fixed Whitebox 1.7.5+ through the canonical automatic installer. Version
1.6.15 was never published and therefore is not an installed cohort. If two
versions are treated as equivalent, compare the updater files extracted from
each official packaged `app.asar` byte for byte and retain that evidence.

The `Windows Frozen-Client Update Compatibility` workflow creates the stable
`Updater compatibility gate` check on every pull request and push to `main`.
Its Ubuntu classification job first validates `previousFixed` against the
unauthenticated public `latest` API and exports the complete validated cohort
manifest as a job attestation. The candidate build must byte-for-byte match its
selected SHA's validated manifest to that attestation instead of making a
second rate-limit-sensitive public API call. That one call stays unauthenticated;
after a 403 it waits until the moment GitHub gives for the end of the rate limit
(about an hour at most) and still fails if it is refused then.
`previousFixed` attests the public
channel; the full `cohortList()` retains every older supported source even when
the latest advances. The classification job examines the complete event diff
before path filtering. A non-sensitive diff records an explicit N/A success;
a sensitive diff builds the exact event SHA once. Independent Windows shards
download only their assigned pinned official installers, verify each filename,
size and SHA-256, and run the unchanged packaged scenario once from every source
with fresh state. The separate legacy VM also verifies and executes
the official v1.6.3 installer and immutable official v1.6.23 bridge as the representative
full legacy path; all 19 published LoadToAgent packages were separately proven
to contain byte-identical channel, trust, selector, and automatic-name logic.
For the exact pinned macOS 2.0.1 and 2.0.6 sources, establish an authenticated
terminal-host baseline before clicking update. Their immutable workspace init
does not resume after its first cold-host connection failure, so the fixture may
reload that source renderer only after the real host is authenticated. The
installed source app.asar digest must remain unchanged. No updater action has
started at that point; download, install, parent shutdown, helper acknowledgement,
candidate renderer readiness, relaunch and cleanup still use their strict checks.
The candidate's independent cold-profile check must pass without that preparation.
The pinned official 2.0.1, 2.0.3, 2.0.4, 2.0.5 and 2.0.6 sources use the authenticated production
terminal host for the idle-parent scenario. The fixture closes only its fresh
startup workspace shells before requesting a normal window close; app exit,
helper acknowledgement, relaunch and cleanup deadlines remain strict. The
separate packaged-button scenario still proves preservation of a live PTY.
For an otherwise unmatched release change, dispatch it manually with the
complete 40-character candidate SHA. Repository rules must require the stable
final check, and all four packaged attempts must run again in the tag release
workflow before a draft can be published.

The packaged scenario must prove all parts of the contract:

1. Each official frozen client selects the verified compatibility alias without
   entering its racy automatic bootstrap. CI stubs the OS installer-open call
   to prove the packaged updater chose that exact alias, closes the old client,
   then silently invokes the same verified bytes and checks the installed EXE
   and `app.asar` version.
2. The updater extracted from official fixed v1.7.5 selects canonical Setup and
   completes the authenticated automatic helper/bootstrap path to the candidate.
3. The updater extracted from the installed candidate selects canonical Setup,
   acknowledges its bootstrap before shutdown, reinstalls the same candidate,
   and restores a renderer-ready window exactly once. The helper must remove
   its helper, bootstrap, PID-sidecar, and ready-signal files; the harness must
   prove no tracked process remains and remove its isolated download, log, and
   profile state.
4. The immutable v1.6.3 launcher starts the installed v1.6.23 bridge without a
   profile argument, so Chromium resolves that one relaunch through the native
   Windows roaming `Whitebox` directory. This historical exception is valid
   only on a disposable GitHub-hosted runner after `Whitebox`, `loadtoagent`,
   and `LoadToAgent` are all proven absent. The harness must re-pin both
   official installers, create the exact `Whitebox` child with a fresh
   `.whitebox-integration-owner-<48 lowercase hex>` marker, require an exact
   canonical `--user-data-dir` reference plus non-marker app data, and then
   prove the installed process tree and every profile-referencing process have
   exited before deleting that owned child. The native roaming root and any
   unowned profile must never be deleted, and all three candidate paths must be
   absent at the end of the same run.
5. The immutable v1.6.3 first hop has one exact bootstrap-ack grammar and one
   finite historical ready-race state machine. On normal bootstrap
   acknowledgement, require the exact eight-line raw log in official helper
   order: `helperStarted`, `exitCode=0`, the exact v1.6.23 `candidate` and
   `relaunchPath`, then attempt-one `relaunchStarted`, `windowRestored`,
   `rendererReady`, and `relaunchReady` records bound to the same authenticated
   PID and a positive window handle. The official helper cannot emit the newer
   `allAppProcessesStopped=true` marker, so only this fully scoped first hop may
   omit it. Re-pin both official installers, require the stable v1.6.23 EXE and
   `app.asar`, prove the parent and downloaded installer exited, prove the
   exact relaunched process and native profile, and require every helper,
   bootstrap, and ready artifact to self-delete. No fallback residue deletion
   is allowed on this normal path.

   The app and bootstrap race to consume the same unauthenticated helper-ready
   file. If the app consumes it first, the bootstrap can terminate the helper at
   any complete boundary of that eight-line sequence. Only for this exact
   official first hop, the raw race grammar is the BOM plus an exact non-empty
   prefix of those helper lines followed by the literal 10-second
   `bootstrapError`, with CRLF after every line. A naturally exited helper is
   accepted only as the complete eight-line sequence followed by the exact
   `bootstrapError` ending in `코드: 0`. Nonzero, duplicate, reordered, retry,
   recovery, timeout, stopping, or any other extra helper line must fail.

   Classify the final raw log only after the tracked helper, bootstrap, and
   downloaded official v1.6.23 installer reach stable absence and the installed
   EXE and `app.asar` stabilize at v1.6.23. The official helper calls
   `Start-Process` after writing `relaunchPath` and before writing
   `relaunchStarted`, so a four-line helper prefix can already have launched the
   app. For prefixes through `relaunchPath`, manual fallback is allowed only
   when no installed process, final or temporary renderer signal exists and the
   owned native `Whitebox` profile still contains only its exact owner marker.
   At the four-line `Start-Process` gap those four absence conditions must remain
   stable for at least five seconds after helper/bootstrap/installer exit. If
   any evidence appears, that unlogged start must instead be authenticated by
   the same-run renderer capability file; disappearing evidence is fatal.

   A partial relaunch from `relaunchStarted` through `rendererReady` requires
   the exact renderer-ready file. Its path must be the canonical real non-link
   direct child named by the launch's 48-lowercase-hex token, and its raw bytes
   must be the compact four-key JSON object in official key order with the same
   token, safe positive PID, version 1.6.23, and canonical same-run ISO time.
   The JSON PID must match the logged PID when one exists. The exact executable,
   fresh process creation times, the relaunched main PID's direct parent must
   equal the exact captured helper PID, transitive installed-process lineage,
   the positive live main-window handle must equal any helper-recorded handle,
   and the owned native profile must all agree. A complete
   `relaunchReady` prefix still requires that process/profile/window evidence,
   and its 48-hex capability token and exact direct-child path remain mandatory,
   but its renderer file may already have been removed by the helper.

   A partial forced termination must leave the exact owned
   `first-hop-downloads/install-update.ps1`; verify its real direct-child path,
   no process reference, size, and SHA-256 against `BOM + official packaged
   v1.6.3 helper source` before unlinking that file alone. A remaining renderer
   file may be unlinked only after the exact authentication above. Bootstrap,
   helper-ready, and temporary renderer files must be absent; the renderer path
   must remain absent for a bounded stability window after cleanup. Downloaded
   installer and log files are not fallback cleanup targets, and the exact log
   bytes must remain unchanged through cleanup and whichever authenticated
   relaunch continues. A timeout by itself, missing signal, PID or lineage
   mismatch, used-but-unattributed native profile, mismatched residue, cleanup
   timeout, or any other ambiguity is a release failure.

Do not approve on a source-only simulation, a target-only clean install, or an
allowed timeout. Missing official artifacts, an untested supported cohort,
ambiguous process cleanup, a missing/skipped stable merge check, or any
failed/retried packaged attempt blocks the release. Any exception for an
immutable historical client must name the exact accepted marker and still
require installer success, installed-version, relaunch, and cleanup evidence
from the same fresh run.

After the release becomes public, run:

```powershell
$env:EXPECTED_CURRENT_TAG = 'vX.Y.Z'
npm run check:update:legacy
```

Also confirm that the release is `latest`, not draft or prerelease, and that the
public canonical Setup and manual alias have the same size and SHA-256 digest.
The release review record must include the exact commit SHA, compatibility
matrix, Actions run URLs, and live-channel output. See `AGENTS.md` for the
review-agent verdict rules.

If a job fails, fix the cause and rerun the same workflow. Do not replace a
version already published to npm or overwrite an existing tag's artifacts.

When a test-driver defect blocks an existing, unpublished tag, fix and review
the driver on `main` first. The Release workflow can then be dispatched from
`main` with `release_tag` set to that immutable tag. Recovery rejects every
tag-to-workflow change outside its explicit verification-file allowlist.
Every checkout and build uses the original tag SHA. Only after the unchanged
candidate has been built may the reviewed
`scripts/packaged-update-button.js` replace its test-side counterpart; this
driver also drives both macOS checks. Windows recovery additionally replaces
`scripts/windows-v173-update-integration.js`,
`scripts/windows-legacy-update-bridge-integration.js`, and
`scripts/windows-process-exit-check.js`. The CI-only shard verifier is overlaid
after packaging in the build and in planning/execution/collection jobs when
needed. These verification files are excluded from the product package. Record
both source SHAs and every driver hash; candidate artifacts still come only from
the immutable tag's clean product tree.

After terminating processes authenticated by their installed executable paths,
the Windows test drivers require two successful CIM queries reporting that all
captured PIDs are absent before repeating the strict executable-path scan.
An exiting process with a temporarily unavailable path is never treated as
absent. Query errors, malformed results, timeouts, and an unknown or ambiguous
process in the subsequent path scan remain failures. All packaged source attempts, candidate self-reinstallation,
cleanup, macOS checks, draft byte validation and public-channel checks still
run on fresh state. A failed original run remains failed and is not evidence
of success; publication requires a complete successful run after the fix.

For automatic source upgrades and candidate self-reinstallation, the packaged
Windows driver waits for the authenticated helper PID to be absent in two
successful process queries before reading its final relaunch log. This avoids
competing with immutable helpers whose `Add-Content` logger silently drops write
errors. Helper exit and log inspection share the original 120-second deadline.
Process-query failure, missing or duplicate markers, incomplete renderer/window
evidence, or cleanup failure remain fatal. A previous run with missing records
remains failed; this observation change does not reconstruct or waive evidence.


### Immutable official 1.8.28 helper-start observation

Official `minjund/Whitebox` v1.8.28, `Whitebox-Setup-1.8.28.exe`, 95,397,289 bytes,
SHA-256 `7fc94cd9a60db6481873d49435dcd2801bdeca7a1ff78568e1fbb855cad46442`,
contains `src/updateInstaller.js` SHA-256
`99ed9e50ed30b72e8df3334763de2801680dd43cf229039f2bbf42d2f00dd793`.
Its helper uses an append stream with `FileShare.ReadWrite`; its bootstrap uses
`Add-Content`. Their concurrent append offsets can overwrite the helper-start
record even when installation, renderer-ready relaunch and cleanup succeed.
The official installer and extracted source were independently verified; no
installed or extracted source bytes are patched.

Only this pinned source's first automatic hop may use an independent start
receipt. Capture it before parent shutdown, after exactly one successful real
bootstrap acknowledgement: official helper/bootstrap script hashes, a single
owned helper roster, two identical CIM PID/parent/image/command/start-time
snapshots, the full exact helper arguments, and matching fresh helper-ready/PID
sidecars with the same nonce. The identity assertions run even when the text
start record is intact. The BOM-prefixed helper script hash must be
`576db0c440f16f0eb9bbf546d1543a7bda522026e1a1489981c57bfafd2576b4` and bootstrap
hash `ec57a934bda98f3dcdab6a065511f7d81569427177cb0e7382d090627e7e76d9`.

If the helper-start text is missing, only the observed exact eleven-record
sequence with the `=<expected version>` truncation is accepted alongside that
receipt. Require the original ordered bootstrap start/readiness, all-parent
shutdown, NSIS exit 0, exact installed EXE/app.asar version, relaunch PID/window,
renderer-ready/relaunch-ready and owned-process/artifact cleanup invariants.
Foreign versions, altered official bytes, ambiguous/reused identities, duplicate
helpers, nonces, stages, failures, all timeouts and every other corruption fail.
The candidate's own updater always retains the normal complete start-log check.
Raw logs are never repaired or synthesized. Negative fixtures exercise these
rejections, and all sixty packaged paths must pass on one fresh exact-source run.

For immutable v2.0.16 recovery, only reviewed verification files are overlaid
before testing and restored before packaging. The exact native popup edge wait
and the new driver/negative fixtures are included in that verification allowlist;
product/version/dependency/build-source changes remain forbidden. Run the full
pre-merge sensitive gate and then dispatch the Release workflow from main with
`release_tag: v2.0.16`; repeat the full packaged matrix and public-channel checks.


### Official 2.0.18 startup-shell preparation

The pinned official `minjund/Whitebox` v2.0.18 Windows installer,
`Whitebox-Setup-2.0.18.exe` (95,411,152 bytes; SHA-256
`7335f783f14510ba95b5fc0c570cf27a5bbeb7001fc42aa11961fa4a2c631b59`),
contains `main.js` SHA-256
`bfa0fdbd0b861493938b107fe719648dac599f8c4b88407397499ee7a587e0a0`.
Independent extraction from its official packaged `app.asar` proves that active
startup workspace shells keep a normal window close in the tray. The packaged
Windows driver checks that exact main-file digest and its tray/host policy,
uses the production authenticated terminal host, and closes only the fresh
attempt's owned startup workspace shells before the idle-parent scenario.
Official installer and packaged source bytes remain unchanged. The 30-second
graceful-exit limit, bootstrap acknowledgement, installed version, renderer-ready
relaunch, same-version candidate reinstall, and process/artifact cleanup checks
are unchanged. The separate packaged-button scenario preserves a live PTY.
The earlier timed-out attempt remains failed; approval requires a complete fresh
successful compatibility run on the reviewed source SHA.
