'use strict';

const fs = require('fs');
const path = require('path');
const { fetchRetryingForbidden } = require('./github-api-retry');

const COHORT_MANIFEST_PATH = path.join(__dirname, 'update-compatibility-cohorts.json');
const LATEST_STABLE_RELEASE_API = 'https://api.github.com/repos/minjund/Whitebox/releases/latest';
const MAX_RELEASE_RESPONSE_BYTES = 2 * 1024 * 1024;
const FROZEN_COHORTS = Object.freeze([
  Object.freeze({ version: '1.7.3', installMode: 'manual' }),
  Object.freeze({ version: '1.7.4', installMode: 'manual' }),
  Object.freeze({ version: '1.7.5', installMode: 'automatic' }),
]);
const FROZEN_VERSIONS = Object.freeze(FROZEN_COHORTS.map(cohort => cohort.version));
const COHORT_KEYS = Object.freeze(['env', 'installMode', 'sha256', 'size', 'url', 'version']);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function assertExactKeys(value, expected, label) {
  const actual = Object.keys(value).sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    throw new Error(`${label} must contain exactly: ${expected.join(', ')}`);
  }
}

function compareStableVersions(left, right) {
  const parse = value => {
    const match = String(value || '').match(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
    if (!match) throw new Error(`Compatibility cohort version must be stable SemVer: ${value}`);
    return match.slice(1).map(Number);
  };
  const leftParts = parse(left);
  const rightParts = parse(right);
  for (let index = 0; index < leftParts.length; index += 1) {
    if (leftParts[index] !== rightParts[index]) return leftParts[index] > rightParts[index] ? 1 : -1;
  }
  return 0;
}

function validateCohort(value, options) {
  const { expectedInstallMode, expectedVersion, label } = options;
  if (!isPlainObject(value)) throw new Error(`${label} must be an object`);
  assertExactKeys(value, COHORT_KEYS, label);
  compareStableVersions(value.version, value.version);
  if (expectedVersion && value.version !== expectedVersion) {
    throw new Error(`${label}.version must remain ${expectedVersion}`);
  }
  if (!Number.isSafeInteger(value.size) || value.size <= 0) {
    throw new Error(`${label}.size must be a positive safe integer`);
  }
  if (!/^[0-9a-f]{64}$/.test(value.sha256)) {
    throw new Error(`${label}.sha256 must be one lowercase SHA-256 digest`);
  }
  if (!/^WHITEBOX_V[0-9]+_INSTALLER$/.test(value.env)) {
    throw new Error(`${label}.env must be a safe WHITEBOX installer environment variable`);
  }
  if (value.installMode !== expectedInstallMode) {
    throw new Error(`${label}.installMode must be ${expectedInstallMode}`);
  }
  const installerName = `Whitebox-Setup-${value.version}.exe`;
  const expectedUrl = `https://github.com/minjund/Whitebox/releases/download/v${value.version}/${installerName}`;
  if (value.url !== expectedUrl) {
    throw new Error(`${label}.url must be the exact official ${installerName} release URL`);
  }
  return { ...value };
}

function validateCohortManifest(value) {
  if (!isPlainObject(value)) throw new Error('Compatibility cohort manifest must be an object');
  assertExactKeys(value, ['frozen', 'previousFixed'], 'Compatibility cohort manifest');
  if (!Array.isArray(value.frozen) || value.frozen.length !== FROZEN_VERSIONS.length) {
    throw new Error(`Compatibility cohort manifest must contain exactly ${FROZEN_VERSIONS.length} frozen cohorts`);
  }
  const frozen = value.frozen.map((cohort, index) => {
    const expected = FROZEN_COHORTS[index];
    return validateCohort(cohort, {
      expectedInstallMode: expected.installMode,
      expectedVersion: expected.version,
      label: `frozen[${index}]`,
    });
  });
  const previousFixed = validateCohort(value.previousFixed, {
    expectedInstallMode: 'automatic',
    label: 'previousFixed',
  });
  if (compareStableVersions(previousFixed.version, frozen[frozen.length - 1].version) <= 0) {
    throw new Error('previousFixed.version must be newer than every frozen cohort');
  }
  const cohorts = [...frozen, previousFixed];
  for (const property of ['version', 'url', 'env']) {
    if (new Set(cohorts.map(cohort => cohort[property])).size !== cohorts.length) {
      throw new Error(`Compatibility cohort ${property} values must be unique`);
    }
  }
  return { frozen, previousFixed };
}

function readCohortManifest(manifestPath = COHORT_MANIFEST_PATH) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new Error(`Unable to read compatibility cohort manifest ${manifestPath}: ${error.message}`);
  }
  return validateCohortManifest(parsed);
}

function cohortList(manifest) {
  const validated = validateCohortManifest(manifest);
  const recent = [
    { version: '2.0.26', size: 95452755, sha256: '3b77aabf15bde04b41377d0afe99b479dd5d5c82d61d97c29550c22344acb2b0' },
    { version: '2.0.27', size: 97512725, sha256: '346342a28f597b3cf2c2f321fcca57e12531b77d1b751be6109db094c4fe6585' },
    { version: '2.0.28', size: 97544177, sha256: '432ce1cdda0dcab25c5452ad6ba5b440a194ce786df5cd6428c67e1d71434b04' },
    { version: '2.0.29', size: 97576666, sha256: 'b609a3d4aa1f93c51b2134e55c3b11ea7bed60c00da3cabaa367c55e39784570' },
    { version: '2.0.30', size: 97569796, sha256: '25720e95a1777cebbd64e7099c4ab4f6daee32bfd5d6b58394c834829acd6c91' },
    { version: '2.0.31', size: 97559312, sha256: '792ac9fcccc7217dddf601b17839677d691ccedcffc7bb2eb2273c7fc1f8c350' },
    { version: '2.0.32', size: 97555250, sha256: 'c9ed1cf2503f0259f894035c0c61a24a47fac4bcf1c5326b8b547553aabc9daf' },
    { version: '2.0.33', size: 97555778, sha256: 'd884373eb4aee067958efeecd00e230eaa7a394f9da41633f102b4196a77cffa' },
    { version: '2.0.34', size: 97565942, sha256: 'c7e0a90d930b233429fd16f8a5aaaefb0ba7c05c86b507ae1cb329aa679c984f' },
    { version: '2.0.35', size: 97554795, sha256: 'e0fe7d09c9abcdf133ab588ba0b2891299acb66cf1d7314426a9696a71efc417' },
    { version: '2.0.36', size: 97586579, sha256: '10baf8c8eaa8a087a565f339ade23fa0e2b76f5eb88578bba900f3c369ab6f6d' },
    { version: '2.0.37', size: 97586815, sha256: '8854dfbbc1880009725a7928cd4394ef7b1eacc95883a764242b6739c6222e44' },
    { version: '2.0.38', size: 97593093, sha256: '4e818ada492d069ae0a537739aa956d8779e55699067f743d0a987e67d364370' },
    { version: '2.0.39', size: 97594889, sha256: '986a3ac9f8ebee92ef822ecf5454e6febf796658e64ba67f1a9745cdd409df12' },
    { version: '2.0.40', size: 97587906, sha256: 'ff678010cfa28df08d60570efde61493f43736ee9760be5214fae63c0ae7613b' },
    { version: '2.0.41', size: 97550108, sha256: 'bf89b2061ab3b7177f9872d5fa41d073792123f70ad959106529f5a65d266620' },
    { version: '2.0.42', size: 97560420, sha256: 'd417506b43db3a2ea4c3557e498dca10e8122bf94594c67ef0bccbc3aea0f989' },
    { version: '2.0.43', size: 97542946, sha256: 'ea81e084a85c25c1f686860ccbf1b731a5c9db5738949c29ee33a0919f89c4b3' },
    { version: '2.0.44', size: 97575351, sha256: '5c64477d0898cce9abfa3c117faf0ee6b1a6c567d0844e72b2d212d2a7a1df85' },
    { version: '2.0.45', size: 97582981, sha256: 'b3ea2715497bcacb71a1f5b8216ece7fc6e6f54bb745f8a9e7ee59d6afef1611' },
    { version: '2.1.0', size: 97860705, sha256: '0b86738916824dc9501d3263146a30231e1caa7634b9610a72a4f779808981be' },
    { version: '2.1.1', size: 97880824, sha256: '925723f9c3b0006bbdb5e372546e8c5f359eb0215415bbdafbfceeb892bc933c' },
    { version: '2.2.0', size: 97951248, sha256: '8cc42be554605ee555290397662b5fa20432552494b84df64d4a7d215a057c8e' },
    { version: '2.3.0', size: 97948963, sha256: 'd1a1fff5aaa0c6caf4be011fbcef28091d191ab088d8c5e8e2275dfb1cefe1ab' },
    { version: '2.4.0', size: 98252849, sha256: '71680598806de4c866fb13bbc1d2452154cd885207656adec7a031750164240d' },
    { version: '2.5.0', size: 98273597, sha256: '16fceecb971ca36f592ab2f5a404fb61fff28288b6812c6f3f2d207132342f58' },
    { version: '2.6.0', size: 98288285, sha256: '87644b2a639bf5c28b1aab2c5756e5a5bd7d23ab13278965755f0bee582a0603' },
    { version: '2.7.0', size: 98265768, sha256: 'fffc71100218f7733518a48dcfd0aea815d2892a974161db1b1dbf3f2d5a411c' },
    { version: '2.7.1', size: 98295444, sha256: 'af51c00bc07f295120cd1708188318f1ed9e2b576935c14199d36f7397577a95' },
    { version: '2.8.0', size: 98277119, sha256: '65fbbf9f608a701a1f17030955ed7aecbcc0bb7e7a51c6087b07c61fbc55a17d' },
    { version: '2.9.0', size: 98309957, sha256: '8f7e25a0f4703d331333b8cc5a49e467874dca7bbcdf8b49f1a88235a47e8ab7' },
    { version: '2.9.1', size: 98305224, sha256: '64c4bc189e3005e9132feb66f36aa9bd8fb40c2490800127d3df9fa947a9bbe4' },
    { version: '2.9.2', size: 98274778, sha256: 'c6165f956b22af535590d4366a80cbf8c93b7430361679adf01152ae7a743cd4' },
    { version: '2.9.3', size: 98309212, sha256: '9d81afef16a093a16226abc5540ec229884461e1348dfd9e37ad7abb221ae69e' },
    { version: '2.9.4', size: 98276297, sha256: 'cb49e5ece8fdb5b0ab803a41c26725cdef13b4c953d9fba93d0ee42fa5fb8752' },
    { version: '2.10.0', size: 98289401, sha256: '3e270837de7e0ce37e81727d01fbe7bed3b39ea994e6f19c418c1d29312039e7' },
    { version: '2.11.0', size: 98292489, sha256: 'fb99f98080ab3e40e5b323f0d94e180f2d0ae80e615d4d92ad472354dcacaf5a' },
    { version: '2.12.0', size: 98300810, sha256: '48a752d09611587bd9c8b0be2d9b5df4e701f39663d6eb0809a2670ae3103c82' },
    { version: '2.12.1', size: 98322678, sha256: '062790a237e4e4a4634234439e48b424ef931319b429a207aa2dc0064b609de1' },
    { version: '2.13.0', size: 98333050, sha256: 'ec954ca95177b183f9044bf9b1ee3ec2b6adf90ab0f48d658ea80f6d1d4b86bb' },
    { version: '2.13.1', size: 98300971, sha256: '3173b05c1c73e91e05d6d634e419409ade06f5f854f140c366541daf03bdc9c7' },
    { version: '2.13.2', size: 98309964, sha256: '0af41d5dd57b8d5a89a1f5e36d988ea63866739f1fd27f232ead5d3bd6596bc6' },
    { version: '2.13.3', size: 98337779, sha256: 'a42824313f4d2411b1ead6d79af63fca8897787d49d8838ea8c6aebcc4899b76' },
    { version: '2.13.4', size: 98299744, sha256: '67c04eb707b790c3fd7e8225d8fe7d0a7d2821c387d8782275c66b89873b1671' },
    { version: '2.13.6', size: 98324504, sha256: 'c88d59d3f2aa3d76bdfeefea2907aa1edccce7f99bb3b1867afa3b86eb5f7809' },
    { version: '2.13.7', size: 98298206, sha256: 'd32bcf4771493c06e0d99aaa6b53fbcc31a54256c13c1a40a8db35ebf0ee292b' },
    { version: '2.14.0', size: 98298834, sha256: '417155a4a1f0cdcb7fc8a412e75480de9fdcda4da45567d5f144bb13be5c20ef' },
    { version: '2.15.0', size: 98326009, sha256: '16a52dcf9a58c93cfc832eeaadc5063a7e28f4139a20767a468d153ca1151340' },
    { version: '2.16.0', size: 98337014, sha256: '0f76964403b08bf6227d5850d8275f64d3cab5277ecd73b2619bb8cfc4658b37' },
    { version: '2.17.0', size: 98302670, sha256: '9db87c79b395f3c61e55755d08392afa90cbf27c0dd1d144f98e008ef1eabf84' },
    { version: '2.17.1', size: 98338960, sha256: '83b958f60780f9474b80c2d964ee94f3773b13d270430638142061028643c0bb' },
    { version: '2.18.0', size: 98319511, sha256: '59daba7814f62914015c8f3a44664b63be2762caaa6c47edc3e02e9fe0c08c99' },
    { version: '2.19.0', size: 98308695, sha256: 'a48f4cd13bbebff2f487c4b388ec312ee1e4b4473598a0c8725d6c569ce03c16' },
    { version: '2.19.1', size: 98318805, sha256: '1e713219f2929426bcf66f272a27d739068c1e9c88ec9e787de326aef370433c' },
    { version: '2.20.0', size: 98329672, sha256: '3e8a66440f37a35cbf63557de60870792c3d4e5c226c09faca638b042f4bc2f5' },
    { version: '2.21.0', size: 98340180, sha256: '52e04489d6de78f11fb3c184c783f1da3705c28630f502c38808e5f652170d8b' },
    { version: '2.22.0', size: 98343839, sha256: '7fbaaf5ae5b34df993e0cc507226849f697266420abdb60688976b234ca05d37' },
    { version: '2.23.0', size: 98370122, sha256: '238886e3aa4ab0db6868a122a478481a98cb01d5afdf65aeee284396ca6b39c9' },
    { version: '2.23.1', size: 98340682, sha256: 'a5443d62a4c20349c6c7d7ce82ac3735ff5951a73f68bd140abd1eaa8636a5e7' },
    { version: '2.23.2', size: 98362642, sha256: 'ead5ff815dae9be92472f6341df7adf63a9252a1b64ac63340ccd1de25d300dd' },
    { version: '2.24.0', size: 98349109, sha256: 'b5f82dc08f15913001459b9513a676812afed22bc7cddb3fd02e39f84b701da2' },
    { version: '2.25.0', size: 98387875, sha256: '2db112d62de2b43f13c6fc04efc790804aa25879eed3233664747953abedda15' },
    { version: '2.26.0', size: 119319743, sha256: '62391b769ad3a1c06f5adc21d041d1637d086cf716d28287889a12a50115c8e1' },
    { version: '2.27.0', size: 119326353, sha256: '23b65b624c7e48389ed40a90c3283d0af2a88afc16522b2d5599c3798017dd0f' },
    { version: '2.28.0', size: 119354683, sha256: '83e0be0ff00743588601b983c89e846619fce3590cee984e57ad2cc1442de29c' },
    { version: '2.29.0', size: 119366204, sha256: 'b21ba8717afb762daa4c418c8fe769ab1c25005b8cd7e52165ff4ca9f595c4b3' },
    { version: '2.29.1', size: 119366903, sha256: 'fa09b71f4d8164126c1760a0627b7ddb65c1f0193008bbf9a0360a70c762c6f2' },
    { version: '2.30.0', size: 119375263, sha256: 'bfa70d726041e823bba495fc63e7bfe8be8e3cb457eb461c30aa6c9ee69b330e' },
    { version: '2.31.0', size: 119395981, sha256: '9042eeb076117fbd339a84a51f7a2277c386c0f133d84f2cb6ffe1feb073340d' },
    { version: '2.32.0', size: 119397936, sha256: '1187b827a904b0d21da9917dcf276e728d2782be5baf88b20dc8633d97b86ddf' },
    { version: '2.0.25', size: 95449830, sha256: '22249060312e6a898732064a797c9552fbe7feddc44cb0982763557178e90ff0' },
    { version: '2.0.24', size: 95479224, sha256: '1cdce7314bde60ccbb27e9d85ae736d4877aba9dd714b41c03b4a409debb0f71' },
    { version: '2.0.23', size: 95443711, sha256: '4f7625265316ea1df921a8af6ea9fd550b28fe63bb421c974c4592ff2a77f928' },
    { version: '2.0.22', size: 95471117, sha256: 'eb6eb066a05bc58bb0c86c83cd076be2b59df09643ecf717cb12a49ea6ff7923' },
    { version: '2.0.21', size: 95437694, sha256: '1d229a94d3412d9d35281687699b87c279dfcd25fa20b42a2bfb2c2539c01f5c' },
    { version: '2.0.20', size: 95467639, sha256: '56f5d8f1a9199e756aeda096acce357d2df4d069ba958c293f2d2bb91a37df31' },
    { version: '2.0.19', size: 95421720, sha256: 'e4f04efab4c99ed12ad41d7856125a74314e340fc64b34be69f5ad855db00fa8' },
    { version: '2.0.18', size: 95411152, sha256: '7335f783f14510ba95b5fc0c570cf27a5bbeb7001fc42aa11961fa4a2c631b59' },
    { version: '2.0.17', size: 95443613, sha256: 'af429887b07828a829a02661e03bb19595a569f10419900085b9d221b9506b4c' },
    { version: '2.0.16', size: 95450488, sha256: 'c42f35359e7b744eb03b6af7009f16ca81c86cbc34aabf999288fd024a3321b4' },
    { version: '2.0.15', size: 95403299, sha256: '90948fc801cf3d0afc5b9458631665f805c943e11d621369252e58c45df73165' },
    { version: '2.0.14', size: 95403670, sha256: '8cc7654d6256f87b52b011817ff7eb77bd5af273a075b2771f8672a7893066f9' },
    { version: '2.0.13', size: 95394827, sha256: 'cf3bd1cfcd29879d5e3bbcb510341e3b15dc86ba45039682f6c5d22637be69c1' },
    { version: '2.0.12', size: 95401887, sha256: '2c8ca13978ec94f4e35ab09694280556321a396e665cd0ca39378351d02e1249' },
    { version: '2.0.11', size: 95385533, sha256: 'b077c05bc34e0a17053400c99049c6e1709632e01b28cfeae194f4efd4549a4f' },
    { version: '2.0.10', size: 95387706, sha256: 'aa963b367a03be44e19ceeca9f98c225a9781d6d7f21efabd83251f97edabd4a' },
    { version: '2.0.9', size: 95414888, sha256: '024ba94403c566102a042fa3771f885ed62f2cae1980b74cb8b0ad201b61247d' },
    { version: '2.0.8', size: 95420301, sha256: 'fd2c6642c4bb3d32b8afb58f81e4fc3919fbacafc624fb595624b1307887fd97' },
    { version: '2.0.7', size: 95751081, sha256: '985c7a9cc874a70112b24593f557861eeba113f05f20be35687177ebd37c4d42' },
    { version: '2.0.6', size: 95743060, sha256: '8bd9302953f48d8d8bb585df13493e2c43ed6ba93b032db30168f2f94c1e8a95' },
    { version: '2.0.5', size: 95695095, sha256: '01c947758ca0cca5f1720685b7aca565ef916502ff185a839e37cb9cf7dab3e2' },
    { version: '2.0.4', size: 95657467, sha256: 'aa296e5ee28d0bbdfa44568c464964c83a6dd59dccdae9725f9a00614ac4d5d8' },
    {'version': '2.0.3', 'size': 95668333, 'sha256': '1cc9393140660eec30c8868f7e878f68e073f5f9d56af63e08daa3f23d21cbb1'},
    { version: '2.0.1', size: 95469345, sha256: 'e7623907bede47f76550de2eb6a3347bb07f2c2ee3e875db89f905b84f9ce4eb' },
    { version: '1.8.32', size: 95389352, sha256: 'bdfb2ba055807854eb55da998674deeeb2421c9877079b21e96e0a75389e01c8' },
    { version: '1.8.31', size: 95424942, sha256: 'b579d7a82b3c94f5a985b4adb4c2ce93c619c28c40bc9c93a1a02faac9cefc31' },
    {"version":"1.8.30","size":95409618,"sha256":"46639eb2d2bc9c5593b77cd1f3a5cd5cd1411ae17eec60b911037a25af459e82"},
    { version: '1.8.28', size: 95397289, sha256: '7fc94cd9a60db6481873d49435dcd2801bdeca7a1ff78568e1fbb855cad46442' },
    { version: '1.8.27', size: 95353762, sha256: 'f2c6c5fdfeee7f395137f055597982e2dd8f9c4f813902da770a4edee6f5478a' },
    {'version': '1.8.25', 'size': 95355956, 'sha256': '57d47a488352d1058397549f860fe496af9a8f311b1db8d9a1aa1aafaa64510c'},
    { version: '1.8.24', size: 95320703, sha256: '4e3a56eb25c5fb8002fb067b2d371094606552ebc82db01ccf4b7e622c3efa06' },
    { version: '1.8.20', size: 95366645, sha256: '35baa58fe1399f1954d8f88ac6a4877dfa2675d1e5c96ed751add8b9bb510b5a' },
    { version: '1.8.21', size: 95377747, sha256: '36213f39f66d18d10384fd070c1befdbb0b56259e88ebd1f9ce6d749a8d5bbf5' },
    { version: '1.8.22', size: 95319223, sha256: 'f9e74a59f59e423168c01db3719e1063b4e77a7afdf6f308263880d3d630c110' },
    { version: '1.8.23', size: 95322488, sha256: '8c612ba145e5df06cf15d2d6b9b415c6f8333d08efc7b7ab8156a195d3091d4d' },
    {"version":"1.7.6","size":85321320,"sha256":"0fda64f5cf6e051c70e417b39489797125720d84b31e8422c3d168faa3d7f341"},
    {"version":"1.7.8","size":85325513,"sha256":"ff3d775449c6a670e0a3cc9f28f9af0e2dfdf371f500cdaa5d5daff03d7f5311"},
    {"version":"1.7.9","size":85325656,"sha256":"ff68ea266100f683354f9020b9560b51ebf001efc520fa1a997d00b44a43ac81"},
    {"version":"1.7.11","size":85327244,"sha256":"f126797cdcae732d99225b3df7613bafa983b9dbc870d0068f368d8f7ac73178"},
    {"version":"1.7.12","size":85335488,"sha256":"07610ac268a0932d70eaeb44a61a775daed9482b7409d53aa46dc6200200e75d"},
    {"version":"1.7.13","size":85244079,"sha256":"5e731d5b7434634f421ca32f40a36101b469d06286ecded690eba5afe5fe18bd"},
    {"version":"1.7.14","size":85246819,"sha256":"aaa2cb066fcefccf9fff36ff3757b04b3df2df4be8b2a430c5f69c28d7d0a187"},
    {"version":"1.7.15","size":85266395,"sha256":"f2ae2cecd39b1bd324735f92dde348d1f6fd8e6ddf1616d1054b514d0a0d583f"},
    {"version":"1.7.16","size":85268679,"sha256":"896e2e950a492234dc463865f087ae9ab4184ce20558bfdf7a92e934bf009e04"},
    {"version":"1.8.2","size":85298702,"sha256":"de9389e3e11a00e8d9ac8d4c31935b097c75b1cf8c4f285073177d67330291ae"},
    {"version":"1.8.3","size":85299286,"sha256":"8ff9f8895183f45fdc76d14e1413ea741a9b938645920f2629743c42d1931347"},
    { version: '1.8.4', size: 85300893, sha256: '79a922dc265aaeab7a5d7d30cd763d0446eba6f162eae703e2c714b05b12955d' },
    { version: '1.8.5', size: 85301431, sha256: '7b769ba143c4d70eb312a88b8994f963737cda49ff621b0070ea3231eb1666c2' },
    { version: '1.8.1', size: 85298672, sha256: 'd62511bc82dfdab4b4b851cc0c180f4ac0d04aa2baef0f82145e246c1aa2dd91' },
    { version: '1.8.6', size: 85301256, sha256: '401254235581031ffdc14e3bcbc7d8bb315c9300a3e9ccd575e9ffb15a4e443a' },
    { version: '1.8.7', size: 85302264, sha256: '1a0d8ddf8ee4f373e5620ffa416cc697ae034c8e38090502034984462b861047' },
    { version: '1.8.8', size: 85303444, sha256: '25d9406df0a3c27ce1f5846fcb9965b42f73727caf109b4be11b50b2af39810a' },
    { version: '1.8.9', size: 85321051, sha256: '8b95949603129c66431ac11c4e1ba9a2fb559b56ca3b8e616fa00dff96b0eb0e' },
    { version: '1.8.10', size: 85320539, sha256: '88d145fc4a1a6217f798bd0359751b4bba7d0e9615fe4e49e0bff845478114e3' },
    { version: '1.8.11', size: 85400839, sha256: 'f6a46fe7b7293f78b86864a3a5a81e37cfc9dcf79d1a559968214edfdabe79e5' },
    { version: '1.8.12', size: 85355105, sha256: '1f7a96730e597c63871db5e28025b67cbddca0d798932380ed983c044bd41a86' },
    { version: '1.8.13', size: 85362357, sha256: '3504fb78d0d5ef5d278ef027b1a51d464289b923e08dd1fbaf3ba827b8b31482' },
    { version: '1.8.14', size: 85367761, sha256: '3b364b5274d85a3d80f41183970ef997f5322d70af60f8aac7d2c1a5bed421f0' },
    { version: '1.8.15', size: 84924462, sha256: '99d978b2b68f3873ec384efb20c0f8c2abb9c030c70ce9f3a0a012aa3c9091ad' },
    { version: '1.8.17', size: 85132115, sha256: '17426dfb12f92796d676fe9e94eed06b049ebb67c70104378cc10d731c3c8f69' },
    { version: '1.8.16', size: 84684379, sha256: '2876e462f1816b68c3fd045b9ab8ee5c13e97c922db4ae3cad18c9476707b921' },
    { version: '1.8.18', size: 95328726, sha256: '1e012b0397e90477c86c2c946dd4aac4cb4c9e71e8e8910acd6a6877287cbc2a' },
    { version: '1.8.19', size: 95367957, sha256: '74e7845e1d8432e577a1ecb2e631c5328a7024eb2d1c813cbeeb5e05ef84791a' },
  ].map(value => validateCohort({ ...value,
    url: `https://github.com/minjund/Whitebox/releases/download/v${value.version}/Whitebox-Setup-${value.version}.exe`,
    env: `WHITEBOX_V${value.version.replaceAll('.', '')}_INSTALLER`, installMode: 'automatic',
  }, { expectedInstallMode: 'automatic', label: `recent ${value.version}` }));
  const earlyManual = [
    {
      "version": "1.7.0",
      "url": "https://github.com/minjund/Whitebox/releases/download/v1.7.0/Whitebox-Setup-1.7.0.exe",
      "size": 85126771,
      "sha256": "169d5ae5a01ab3baa07700086d9527b1916c23fc0c6640a78e9b4612cc917c13",
      "env": "WHITEBOX_V170_INSTALLER",
      "installMode": "manual"
    },
    {
      "version": "1.7.1",
      "url": "https://github.com/minjund/Whitebox/releases/download/v1.7.1/Whitebox-Setup-1.7.1.exe",
      "size": 85126828,
      "sha256": "b60464bd04ad77f93e79b3fbe073c17ca0a102021dc87f9845587476ea53c6b3",
      "env": "WHITEBOX_V171_INSTALLER",
      "installMode": "manual"
    },
    {
      "version": "1.7.2",
      "url": "https://github.com/minjund/Whitebox/releases/download/v1.7.2/Whitebox-Setup-1.7.2.exe",
      "size": 85126852,
      "sha256": "e932e606e590e31f0e91f68ebe49b26d4a7fcdc3681c92192d32da6e10f9d227",
      "env": "WHITEBOX_V172_INSTALLER",
      "installMode": "manual"
    }
  ].map(value => validateCohort(value, { expectedInstallMode: 'manual', label: `early manual ${value.version}` }));
  const cohorts = [...validated.frozen, ...earlyManual, ...recent];
  const duplicate = cohorts.find(value => value.version === validated.previousFixed.version);
  if (duplicate) {
    for (const key of COHORT_KEYS) {
      if (duplicate[key] !== validated.previousFixed[key]) throw new Error(`Pinned recent cohort differs from previousFixed: ${key}`);
    }
  } else cohorts.push(validated.previousFixed);
  return cohorts;
}

function validateLatestStableRelease(manifest, release) {
  const validated = validateCohortManifest(manifest);
  const expected = validated.previousFixed;
  if (!isPlainObject(release) || release.draft !== false || release.prerelease !== false) {
    throw new Error('GitHub latest release must be a published stable release');
  }
  const expectedTag = `v${expected.version}`;
  if (release.tag_name !== expectedTag) {
    throw new Error(`previousFixed ${expectedTag} does not match public latest stable ${release.tag_name || '<missing>'}`);
  }
  if (!Array.isArray(release.assets)) throw new Error(`Public latest stable ${expectedTag} has no asset list`);
  const expectedName = `Whitebox-Setup-${expected.version}.exe`;
  const matchingAssets = release.assets.filter(asset => isPlainObject(asset) && asset.name === expectedName);
  if (matchingAssets.length !== 1) {
    throw new Error(`Public latest stable ${expectedTag} must contain exactly one ${expectedName}`);
  }
  const asset = matchingAssets[0];
  if (asset.state !== 'uploaded') throw new Error(`Public latest stable asset is not uploaded: ${expectedName}`);
  if (asset.browser_download_url !== expected.url) {
    throw new Error(`Public latest stable asset URL does not match previousFixed: ${expectedName}`);
  }
  if (asset.size !== expected.size) {
    throw new Error(`Public latest stable asset size does not match previousFixed: ${expectedName}`);
  }
  if (asset.digest !== `sha256:${expected.sha256}`) {
    throw new Error(`Public latest stable asset digest does not match previousFixed: ${expectedName}`);
  }
  return {
    version: expected.version,
    tagName: expectedTag,
    assetName: expectedName,
    url: expected.url,
    size: expected.size,
    sha256: expected.sha256,
  };
}

async function readBoundedReleaseJson(response, url) {
  const rawLength = Number(response.headers && response.headers.get('content-length') || 0);
  const contentLength = Number.isSafeInteger(rawLength) && rawLength > 0 ? rawLength : 0;
  if (contentLength > MAX_RELEASE_RESPONSE_BYTES) {
    throw new Error(`GitHub latest release response exceeds ${MAX_RELEASE_RESPONSE_BYTES} bytes: ${url}`);
  }
  if (!response.body || typeof response.body.getReader !== 'function') {
    throw new Error(`GitHub latest release API returned no readable stream: ${url}`);
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const result = await reader.read();
    if (result.done) break;
    const chunk = Buffer.from(result.value);
    if (chunk.length > MAX_RELEASE_RESPONSE_BYTES - total) {
      await reader.cancel().catch(() => {});
      throw new Error(`GitHub latest release response exceeds ${MAX_RELEASE_RESPONSE_BYTES} bytes: ${url}`);
    }
    chunks.push(chunk);
    total += chunk.length;
  }
  try {
    return JSON.parse(Buffer.concat(chunks, total).toString('utf8').replace(/^\uFEFF/, ''));
  } catch (_invalidJson) {
    throw new Error(`GitHub latest release API returned invalid JSON: ${url}`);
  }
}

async function fetchLatestStableRelease(options = {}) {
  const fetchImpl = options.fetch || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new Error('fetch is unavailable');
  const url = options.apiUrl || LATEST_STABLE_RELEASE_API;
  const token = options.token || '';
  let timer = null;
  try {
    const response = await fetchRetryingForbidden(() => {
      clearTimeout(timer);
      const controller = new AbortController();
      timer = setTimeout(() => controller.abort(), 30_000);
      return fetchImpl(url, {
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'Whitebox-update-compatibility-cohort-check',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal: controller.signal,
      });
    }, options.retry);
    if (!response.ok) throw new Error(`GitHub latest stable release API failed (${response.status}): ${url}`);
    return await readBoundedReleaseJson(response, url);
  } finally {
    clearTimeout(timer);
  }
}

async function checkUpdateCompatibilityCohorts(options = {}) {
  const manifest = options.manifest || readCohortManifest(options.manifestPath);
  const release = options.release === undefined
    ? await fetchLatestStableRelease(options)
    : options.release;
  return validateLatestStableRelease(manifest, release);
}

if (require.main === module) {
  checkUpdateCompatibilityCohorts()
    .then(result => {
      process.stdout.write(`Update compatibility cohorts verified: previousFixed ${result.tagName} (${result.assetName}, ${result.sha256})\n`);
    })
    .catch(error => {
      process.stderr.write(`${error.stack || error}\n`);
      process.exitCode = 1;
    });
}

module.exports = {
  COHORT_MANIFEST_PATH,
  FROZEN_VERSIONS,
  LATEST_STABLE_RELEASE_API,
  MAX_RELEASE_RESPONSE_BYTES,
  checkUpdateCompatibilityCohorts,
  cohortList,
  fetchLatestStableRelease,
  readBoundedReleaseJson,
  readCohortManifest,
  validateCohortManifest,
  validateLatestStableRelease,
};
