'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const asar = require('@electron/asar');
const { openInspectedApp, clickPackagedUpdate, runsOwnedExecutable } = require('./packaged-update-button');
const { copyFromDmg, downloadOfficialFile } = require('./official-download');

if (process.platform !== 'darwin') throw new Error('Packaged macOS update button test requires macOS');
const version = require('../package.json').version;
const sourceVersion = process.env.WHITEBOX_MAC_SOURCE_VERSION || '1.7.3';
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-mac-button-')));
const app = path.join(root, 'Applications', 'Whitebox.app');
const executable = path.join(app, 'Contents', 'MacOS', 'Whitebox');
const profile = path.join(root, 'profile');
const installer = path.resolve('release', `Whitebox-${version}-${process.arch}.dmg`);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let driver;
let relaunchedPid = 0;
function alive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (error) { if (error.code === 'ESRCH') return false; throw error; }
}
async function waitFor(predicate, label, timeout = 120000) {
  const deadline = Date.now() + timeout;
  while (!await predicate()) { if (Date.now() >= deadline) throw new Error('Timed out: ' + label); await pause(200); }
}
async function stopOwned(pid) {
  // process.title changes ps output; lsof's executable mapping is authoritative.
  if (!pid || !await runsOwnedExecutable(pid, file => file === executable)) return;
  try { process.kill(pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
  await waitFor(() => !alive(pid), 'isolated app cleanup', 30000);
}
function ownedExecutablePids() {
  const mappings = execFileSync('/usr/sbin/lsof', ['-d', 'txt', '-Fpn'], {
    encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  });
  const pids = new Set();
  let pid = 0;
  for (const line of mappings.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    else if (line.startsWith('n' + root + '/') && Number.isSafeInteger(pid) && pid > 0) pids.add(pid);
  }
  return [...pids];
}
(async () => {
  fs.mkdirSync(path.dirname(app), {recursive:true});
  // Reproduce the reported installed macOS 1.7.3 cohort from official bytes.
  const originalPinned = process.arch === 'arm64'
    ? {size:118203096,sha256:'4de9ff62f526326d718bbd9de9b5ef296cf6236573c0910b85f40f6739a131ed'}
    : {size:119993464,sha256:'0cfbfa66d4ea202a0929b5f7eda1b72c2568d245df30ee5c5d15f642dc99e768'};
  const pins = {
    '1.7.3': originalPinned,
    '2.0.27': process.arch === 'arm64'
      ? {size:124690297,sha256:'a947eb797b83a7e856425ba6174d7db5d673395d924360ab1e3046a6f227969a'}
      : {size:128496912,sha256:'420a7e95a092877ba17c47987f34a9ce7b021f6c409cc297040620ed87809ae5'},
    '2.0.43': process.arch === 'arm64'
      ? {size:124757024,sha256:'e0f82c51411206f9ed6f2b9e76de228bfa29cfa95bde03ce3da4d5b02ca15321'}
      : {size:128543510,sha256:'bc6b31146cb63e1c92cd24a2289d3a7d2e551296355051f3ecba4a287e18a734'},
    '2.0.44': process.arch === 'arm64'
      ? {size:124758847,sha256:'b42f74a35efb29589c6560ca732c95fb2ef31f95e28ab5610a80bc72dfae112f'}
      : {size:128532998,sha256:'9da6d0efbe3c2242f651b2ed3dddc11c24c3176bec1767fe55d418a36b65a1c4'},
    '2.0.45': process.arch === 'arm64'
      ? {size:124752523,sha256:'9075a51f1a42fa4a097c38af0b12124693af8239364159e349fe1e5222a84005'}
      : {size:128539190,sha256:'eea5c3097bf65adbbd2c3b0919959187f3052f8d95a67263d4ce56452af6de35'},
    '2.1.0': process.arch === 'arm64'
      ? {size:125261243,sha256:'98ce3dba7f7a7a6e64b7171ebd10b1a41c87bc608ffecf18c12b632f20920418'}
      : {size:129071115,sha256:'adc7cceed63239d1f962858a8f5e36c256cef90a9df573fc7bec1a49c6dcbb3d'},
    '2.1.1': process.arch === 'arm64'
      ? {size:125287584,sha256:'79f2a92e5d6f30248f35637fff21947b5f3198bc3eae4fcdfa045b8f1c440367'}
      : {size:129073571,sha256:'30837a35fbf27ab6bf2e1acff73a0b36f68e2acfc97742fc181b83effd232d0f'},
    '2.2.0': process.arch === 'arm64'
      ? {size:125413300,sha256:'fa6b01d4ed54ff0cf91966cd7b6a23f0978114e8c69226b56b1d3569d58a026e'}
      : {size:129209429,sha256:'307dd19758175e573e434d6664a4e56c7d096e0c8566e422a25e1052c7c1b46f'},
    '2.3.0': process.arch === 'arm64'
      ? {size:125410866,sha256:'67b078eca8d00a85d4489ac925b59bacdaeee466c8df39db611c5edab2aa8bfc'}
      : {size:129220903,sha256:'e0a78c2d2a722eca7db128a5efcb795c182f27fbc3cdfd60e54b03b6e15f4675'},
    '2.4.0': process.arch === 'arm64'
      ? {size:125764862,sha256:'da4c6c36dd7ff91d873ad9aab6fd21005ecfab1f61c0d211119ae86a397fec0b'}
      : {size:129559504,sha256:'7741bd0df4749108b78fe68bf7ecc1445d8759efa47d2596d076ed6b50812ed4'},
    '2.5.0': process.arch === 'arm64'
      ? {size:125771012,sha256:'8d49247d3b5802b2129c11f1f475762606ff71af6c808619d7f1190f864e0abe'}
      : {size:129546473,sha256:'b317cf0c25a1f7eea906829a46c9b7262422ddfc30d41de04dcd08f57097d4be'},
    '2.6.0': process.arch === 'arm64'
      ? {size:125776223,sha256:'a4f81919b2ab0173c69bc6dd544c25aad7d6c9d620f7f4e0f5b162b44e6afda1'}
      : {size:129549265,sha256:'ecb9503d102934be7b511447d19fc7c9f61667d5d4c379d2f5c1ed7bffda67b6'},
    '2.7.0': process.arch === 'arm64'
      ? {size:125775320,sha256:'12e63cbc398ddf09dd0cb491eb30492f991c1fe5cbc78215131120a8180459a6'}
      : {size:129564971,sha256:'8b836c118a899c7445e4d582c8d64f5d027a84d381db4af82b99d082ed1f547e'},
    '2.7.1': process.arch === 'arm64'
      ? {size:125783454,sha256:'96136fc104a3db0a39069a246aa2d219f3491c4b822013fe777a0928dbbeb216'}
      : {size:129578448,sha256:'e7d898c45858b686a98c1b814b304b3ec64a3d1f18f875975c5dd1f38275441a'},
    '2.8.0': process.arch === 'arm64'
      ? {size:125785726,sha256:'feed91f69b16e9bcb54009b823aea16e9ffab325c0ba8c101550f0a30875d716'}
      : {size:129592235,sha256:'8bf06a73e57f34dbc6dc2bafdb9fef36ea2dbe61d443583fd830317dcc7c9e2a'},
    '2.9.0': process.arch === 'arm64'
      ? {size:125801181,sha256:'3b9c0ff75ace10c0cce88218d0efda65f5b1d292c83fce7df0923353b01dc4ad'}
      : {size:129595610,sha256:'fab16e6c9d8d55e173f26db4dc32c13cc85a0c353d5df2ed368350ec9e04db4b'},
    '2.9.1': process.arch === 'arm64'
      ? {size:125802683,sha256:'2dae5333a9cbadd77fdcf7b990079d6642ae8d4f91d591e4f71aa572faaa42a2'}
      : {size:129593677,sha256:'d43fe6a764b22dd2e7124180e6983bf20c1b54ca97cdc9eaf2a2263918c43883'},
    '2.9.2': process.arch === 'arm64'
      ? {size:125797804,sha256:'8100ca5491b3bb470c1c726d2e5032656b57be18fc7d88ceaa0940436809e1e7'}
      : {size:129595884,sha256:'791c2ebf99cf36e4c08c6f14e54343e69c44ce2c557efe2c091b278f25de043a'},
    '2.9.3': process.arch === 'arm64'
      ? {size:125795770,sha256:'7fdf0ecb0eecfc10a4f58ad32ed72d4a52cd9372e26710c63cd371a00d79c3b0'}
      : {size:129594029,sha256:'744be2929cd76a68bd1c1999507d83f2bbed505eb822d18490c675c49abc0833'},
    '2.9.4': process.arch === 'arm64'
      ? {size:125804342,sha256:'4b92a3692966240a373346c7d8c9efdbf02d063dd3d83b291f9c8ed943e8430f'}
      : {size:129593016,sha256:'e2ed7b90f6e219a6d948d0d7ecdd8fe1c8676930d37a149fd8fe56ad82ba7543'},
    '2.12.0': process.arch === 'arm64'
      ? {size:125815567,sha256:'78965b61ef2cc6a5e00b35bb7c53582892dd7544dca2e4a169b9baee50f7bc7c'}
      : {size:129612085,sha256:'ce198b6dcec9063f5ca4a879f972d6bff6002d9fa62157df3487f06d84fab5b4'},
    '2.12.1': process.arch === 'arm64'
      ? {size:125815078,sha256:'8a7fdd3bfe3d3335fa1e24466c8f47ce4ecdc1887433d35d5277422a230227a4'}
      : {size:129614454,sha256:'959367ad8e95b357849566452f5c21966fe1285765e91c7283e007790fc50e72'},
    '2.13.0': process.arch === 'arm64'
      ? {size:125834939,sha256:'2f897f38427bc2460a7faf6b97a1e401e39d359cef2e2a94cb370e9aa0a81118'}
      : {size:129626112,sha256:'bc247f04141333af59a632e1141ede18309e60f7f08fff801916f2aef00b4f1d'},
    '2.13.1': process.arch === 'arm64'
      ? {size:125846127,sha256:'cb677a7bf36687d905567b295f7018de5389c941b9f9c19bedc1f6992c39f927'}
      : {size:129629803,sha256:'911b731440d686a20413d0c5d12aa01ff9f982734bf80e1786c705dc14886bc3'},
    '2.13.2': process.arch === 'arm64'
      ? {size:125847572,sha256:'9528e65bcee2064456dd0dbec7f570b3737be72bb3e7f857635d7dfda85081da'}
      : {size:129628760,sha256:'e7fac0a6eada1785a7432db986d2942cb046282b74545ac0223139bc6414a03d'},
    '2.13.3': process.arch === 'arm64'
      ? {size:125846616,sha256:'52de05a85cbc9fa348204bf48a9c4e5286a7af00251d6e45b69e4070f0b9b818'}
      : {size:129630262,sha256:'9ade7c80b509a6bb9e455bad98f6ad46fe3c7215e02ac4286f6c43f5c3635e47'},
    '2.13.4': process.arch === 'arm64'
      ? {size:125847007,sha256:'e0d06a486d2bf7d75cbe201291b129a392bef90b7321789b68040bd5c89bcd5e'}
      : {size:129630894,sha256:'259bfef099498e537cedf4c4afcecf6abbb4673b38172e01734ace8dc6771910'},
    '2.13.6': process.arch === 'arm64'
      ? {size:125847239,sha256:'1bfdfda2b98c9abfd6b07b20de8c3618c9696b07811e18673c9efa25587ca40a'}
      : {size:129631200,sha256:'9e5905f13cb28a4fa016d4618d241eb993190bec0a5915338306f11a4e3d9808'},
    '2.13.7': process.arch === 'arm64'
      ? {size:125852367,sha256:'c47206f6fe6fa51f45864bf21b33a03587af19329f122d7e98f6c30b1ed9d705'}
      : {size:129628950,sha256:'36ca8575c78bb7c51934871d71831a5da03a6c88818b237cbb0537c628cb21d0'},
    '2.14.0': process.arch === 'arm64'
      ? {size:125846606,sha256:'4abdf98ed82650ae9cea438d474d9c13c4a79f410d076380c9be67b0949c5eeb'}
      : {size:129619744,sha256:'fcc5d2edf8466217dc6b1d770156959ed04820271dae7909e5bb75af9f5a8bdd'},
    '2.15.0': process.arch === 'arm64'
      ? {size:125844445,sha256:'247eb923dcdcd6a6d325e15136dd1d58ad40e53be9a5aeea03ae70a60e7354fe'}
      : {size:129623711,sha256:'b41cc76dc99576058d6c3c1abae02350b15a961de739a4a90181ddd792c75f0c'},
    '2.16.0': process.arch === 'arm64'
      ? {size:125839975,sha256:'f37e5966e88cca6094ff4108cb1b1328359a67f2aafdb29b22f9b2bf32b9966b'}
      : {size:129626060,sha256:'601e539cb1be6e776161ad979c4ebc7df5acfe6168820265d8d8ea84d80ca15c'},
    '2.17.0': process.arch === 'arm64'
      ? {size:125831120,sha256:'a6d0937e10c833afcf01dda4e0fd53079505bd364fbdd89b2977863d24d34451'}
      : {size:129638435,sha256:'31b4338657580c86077524aac04f767b23d6b73c1ca63e90670cfe1cbbf96706'},
    '2.17.1': process.arch === 'arm64'
      ? {size:125832159,sha256:'96f587fdf43ccae0dacceff913e83b6280bbc12274dcec153c34eb4964f3f320'}
      : {size:129639271,sha256:'84ecf15ea11a749f19520312513a9f1d971eb071ab3c28c33e76d4b6fdef04e9'},
    '2.18.0': process.arch === 'arm64'
      ? {size:125833804,sha256:'ee7784833fb47a69060752ced67220ba6101952abe8430c3a6c2c44d3a0366be'}
      : {size:129634651,sha256:'2d2266d467ec497baa305e9da6a22b68e581bac83d9b0de5fac517753093e3c3'},
    '2.19.0': process.arch === 'arm64'
      ? {size:125833717,sha256:'ac0b3eedf4e46509e31f3012b90bfd2a381b8f0b983ed18e54d1ca6b2bea1339'}
      : {size:129645294,sha256:'3f7953ca7b52af680f51ab40bdacef8ea2ccf5a8e22e2c35e06691fb6bc00e6a'},
    '2.19.1': process.arch === 'arm64'
      ? {size:125867151,sha256:'2a6acce229388a47b5d6f0719ffaa6da7c85074d6bf29dc548a46950d0d6c0e8'}
      : {size:129648706,sha256:'618f1f3a319db38ff2139527e3e9fb5b59373bf2eb8d41c80ba1c14cfbfd879f'},
    '2.20.0': process.arch === 'arm64'
      ? {size:125861266,sha256:'960953a8634aea5b33b39b2cf4c28e9d286b8a1691348be1a9dd88f83b3f2e96'}
      : {size:129649438,sha256:'df08d59763b083ad33951d4d95c39a6887d5c7e492c4a10fe6aae539075691b8'},
    '2.21.0': process.arch === 'arm64'
      ? {size:125850958,sha256:'e33c790affc2a441d9c259a80c95c8c338d1ffb3ef2cc446eeb385098762b5f1'}
      : {size:129652456,sha256:'33d435b8074ffee4a3c6746c33aa936584fffbce55dfdef5e20d591349d7964b'},
    '2.22.0': process.arch === 'arm64'
      ? {size:125872974,sha256:'fea4b1fe44c4c9c047a076da05023efd858d99bf05153a573aba280c5fad26da'}
      : {size:129656283,sha256:'3d3c932a5b5a150ec4c037fdda8efe6f61a3b464512767f6d413f660c4738928'},
    '2.23.0': process.arch === 'arm64'
      ? {size:125874257,sha256:'8558cfdaf7e8d2517e69c01c54a152cdda9b19ce251c799f8373f337895922c3'}
      : {size:129662664,sha256:'ce625bd9f12b1870a1dfe9d83ebe247e4ddbd12f122a17474adde744332108ea'},
    '2.23.1': process.arch === 'arm64'
      ? {size:125873018,sha256:'84576c5f732591d9c53b1bd2d8041bb2c906d850dda6e9594ca88f71eb9e17a7'}
      : {size:129659802,sha256:'962f8c0093c67aeff696694729703e0e9883b8a63560d6294800cc9a7a7422ba'},
    '2.23.2': process.arch === 'arm64'
      ? {size:125873270,sha256:'8813711803af26399e4c3bf3d00f9abfdad95365400e770147d5eb67ff7f3303'}
      : {size:129659947,sha256:'1eaadf4bd2e73f1deb84bbdddfe0b2633abf677dd79ec0f6fae880e7436d0311'},
    '2.24.0': process.arch === 'arm64'
      ? {size:125884226,sha256:'ff3a07a9e8ea1d4fa44ae1377243a8925960b0badeef065243330db7ba64342f'}
      : {size:129656032,sha256:'5961c3758c5be02d0a9cf08f074cdd199c049940c0dc2796a90a2cbc44b537fa'},
    '2.25.0': process.arch === 'arm64'
      ? {size:125932719,sha256:'5f77674d62df89a069f4eb6b145d3e7f1f6405a32536f4074e81abd6719c7c8b'}
      : {size:129724864,sha256:'8cbed95dcfa8bf4c2ece9356f9a44aba0544e83e5b8f063ed038d506b6109063'},
    '2.26.0': process.arch === 'arm64'
      ? {size:127339593,sha256:'4374d4a82a2efc40c0a4265d416c95470512fac731dd2ee1ba083ebb1bfa2423'}
      : {size:131514793,sha256:'05752a39bb7176b83c2d53f4d3e84f205b7e7eddff58577dc67225326d9afb11'},
    '2.27.0': process.arch === 'arm64'
      ? {size:127353808,sha256:'362abeba5bc486e904bf1fd4127c2ed6990252ffd28c1b681d2e17e945e17ca2'}
      : {size:131529987,sha256:'c26cb3d72f817186b14dc9a10a19719e7225b8d30192e6f25970bf984816d582'},
    '2.28.0': process.arch === 'arm64'
      ? {size:127396526,sha256:'8462a27bc5b87f6c6d04e52f91bda0fb2a4191fdd590bff559d39dda30776606'}
      : {size:131557360,sha256:'80a76727aea41c0b9ef6c14f0f51cad59fa8d3b89fd3407c9dc8f8bf762ef10d'},
    '2.29.0': process.arch === 'arm64'
      ? {size:127397345,sha256:'f59f2c3023cc32d6252b4f3f1e04155b767307772cc9fd80e4b974cf32463a2a'}
      : {size:131578382,sha256:'476c97910d3f8d49b1dd6238080b7677454a2820e081419ea768ecf712d31392'},
    '2.29.1': process.arch === 'arm64'
      ? {size:127403654,sha256:'98e9c95cfa4fab711df69446cca03c179b757ecd4d1b372c1acd2d8c9bb727f4'}
      : {size:131581865,sha256:'3c95db8927830da2a0f5329c28ff05446ddc1936f49291eafea7bfbea8c322a8'},
    '2.30.0': process.arch === 'arm64'
      ? {size:127429898,sha256:'02909ed5596830e1bc3935a571ec0583bdbb433efe659820009a15d7f849cea4'}
      : {size:131592713,sha256:'e5502c83b28e867e0d6091a01426af1cb69fa53353f9f0b8cfadec539e87f285'},
    '2.31.0': process.arch === 'arm64'
      ? {size:127465169,sha256:'75c42362244b85d7371e2b841e9fc14dbf8672bb2ccf812dbe6182df84817997'}
      : {size:131610640,sha256:'6bbdc69811036eef7dd8e9883ad392aba3c8ff2a477d849635f8092375b7fa8d'},
    '2.32.0': process.arch === 'arm64'
      ? {size:127470766,sha256:'802965bd7e32c2279073f6c057993e56320cd34307a2cdf5a79a040ebf7c2d1e'}
      : {size:131611039,sha256:'19b8ef881c475ceef7ab0f34441cb4225e7ef7f985fa2e7501303d85cd70c9b3'},
    '2.33.0': process.arch === 'arm64'
      ? {size:127465284,sha256:'a03bb03ad09f1eb05aebea68bb6f023cfaf45b822654c0bd1010e946350ef351'}
      : {size:131610101,sha256:'b1fd4ecd7d4a54586479f53bb008aef0f3bdcdf6d16e36d57f241301402fc422'},
    '2.11.0': process.arch === 'arm64'
      ? {size:125808847,sha256:'bfda580f6fa6e74badc14cc445f1d2477424249d9906eba0bd0cd469e81a9fa4'}
      : {size:129607869,sha256:'88b0bc1f79890e54e0ec63b299fafa83c9e28bc0d3bd067f59317c1105a746ef'},
    '2.10.0': process.arch === 'arm64'
      ? {size:125811375,sha256:'26a05bb84e119d2f83bc8c0ce56539fc036e34486785fbc1d4ce39c25fbad682'}
      : {size:129584220,sha256:'a76501f9ab7fad0a811308953ab4982494575437b7556ab2add1054d9e8c5e81'},
    '2.0.42': process.arch === 'arm64'
      ? {size:124752159,sha256:'4211faab5dd45921329dd887a273c83df1d2c6f9385db4d3b3e38451f39031b2'}
      : {size:128539793,sha256:'5886a8c104455a61c577b54a7b23986c3a4410fe13e6430ce47ac3de73443572'},
    '2.0.41': process.arch === 'arm64'
      ? {size:124729889,sha256:'32ea5bfdb903d45c91b9158ec06e83a608a8edded1c21030860b70e10977355b'}
      : {size:128527362,sha256:'14e406b61154e962e4c944d768755012bedc5998d5f1f74f025968f6ff86d7b6'},
    '2.0.40': process.arch === 'arm64'
      ? {size:124772683,sha256:'f339f9712a352e9df96bb38270704a72f10da7443cc4baf331af8fba2bfa3d5c'}
      : {size:128557821,sha256:'d0c3b30c96b4c3eb620555a8b5ba99662f63a92493b0c10bd489d1163620cf8f'},
    '2.0.39': process.arch === 'arm64'
      ? {size:124778104,sha256:'3038e8b1f81383f3d7db60ccb76ffac6dfcf43611b09d7d89863b06e9cb4be7e'}
      : {size:128564021,sha256:'b22f8cf15ec6e9cd2b42cd544420e917d091c30f4b780f200ab1122230f1ed0d'},
    '2.0.38': process.arch === 'arm64'
      ? {size:124777787,sha256:'9d33576fffca9866134efacf2e5b7e69a33f8576148adbdcbafb7c54b2d0b1b7'}
      : {size:128563689,sha256:'c3fe18ad57145d5045483fbe90ab6ada68bc7ad09b57d7459c2b7e1c0a75c1dc'},
    '2.0.37': process.arch === 'arm64'
      ? {size:124771359,sha256:'42a9b0bcee3f0922779339b33c92e1599fd9e99b5386fe0856f8ed65fc1b20b0'}
      : {size:128557804,sha256:'ad6ac523a1120ce160ea74a5518e7371bb2655e807f94687980dfc2708fdff50'},
    '2.0.36': process.arch === 'arm64'
      ? {size:124771353,sha256:'2db55c56f1d6e2d8871aae8a90bd37b8fe29044577cab148a1d533397150bd2c'}
      : {size:128557748,sha256:'dd67bd71eac90d0905a373249c0690b8a44d79db99ba17f72230ebeb480f5ba4'},
    '2.0.35': process.arch === 'arm64'
      ? {size:124777980,sha256:'ad4c82ae62760855f11e046bed5b247af6f7f949b0169f6e58b090564f486b5e'}
      : {size:128561197,sha256:'f218c8ecf2a1e3c215ecd145b49d6b1dd042df66f7737308168bea1068f3dee9'},
    '2.0.34': process.arch === 'arm64'
      ? {size:124777158,sha256:'b9df9c0fc75bdbab97edb746057dd884b309aca295290ea392a444656a289947'}
      : {size:128560434,sha256:'de7e2bc4478e7ab7ad1d3291ace04ceafed29736d907bd56e8844f14d5751e2a'},
    '2.0.33': process.arch === 'arm64'
      ? {size:124776930,sha256:'34d6de6c8bdc735c2b91268d635afb4ade76d7bf71a884b07fb52910eca58be2'}
      : {size:128560216,sha256:'c7a0f0067d7d83c1422e4deb564f14dcc16879700a56a4d94549dc64ff1bb805'},
    '2.0.32': process.arch === 'arm64'
      ? {size:124744251,sha256:'60781742033ed69d56b63e4bd71df2a8a75e068ff77bd93e4169976f123dcc30'}
      : {size:128554432,sha256:'918408c13210b696d20afa8205b4c23e602e7e9890b81b74dc77aab5e4e942b6'},
    '2.0.31': process.arch === 'arm64'
      ? {size:124742645,sha256:'a917221d227176c3d65b23c49ddd720b059d971111c699a1dcab8f21f1ad3266'}
      : {size:128549076,sha256:'36bae44d2091b3d6425b70b047b1a72aca8b7816a60121e19af03765b3ce6482'},
    '2.0.30': process.arch === 'arm64'
      ? {size:124751976,sha256:'7b5dca5508cf600b7447bfa0cc23b8e0fba4e44b6d1ce0aec4f9422c372aa1bd'}
      : {size:128538466,sha256:'11b6b3b284deb5bb1423be272187f1af95aa16939fd15f55a9702882eba5c850'},
    '2.0.29': process.arch === 'arm64'
      ? {size:124751510,sha256:'1b9516fa4c04337156ab62b2d14aea6965932ecad64016f0ae775842c06c4ce2'}
      : {size:128538478,sha256:'6a0a7b9d96aa1dfbd75e2956f4ca1663bee6ce2e703bb3b3c001948db4a7a3fc'},
    '2.0.28': process.arch === 'arm64'
      ? {size:124706238,sha256:'6a5c131b99f6204acd3f97ac434e21f95d42d9e1b5e2c6945b7944c00867433f'}
      : {size:128504101,sha256:'9ee4355376ad832947f6554136301099ea5a4aca14560f76b9057f4b2018d597'},
    '2.0.26': process.arch === 'arm64'
      ? {size:122632451,sha256:'3881c454ad5ae336bd4a3e4582d682ae842faab4103e8af52014a0cec8e8b56b'}
      : {size:126438575,sha256:'07a2593cb679573c7bb3bd45d7c4970f037f9e4aaccf8ba9a5075a7d2b231f66'},
    '2.0.25': process.arch === 'arm64'
      ? {size:122630636,sha256:'b26303c5ab66f2c0a9f013aedf431c41b5513905ea507ef9facd8f33721b5652'}
      : {size:126425821,sha256:'c15de3c8ad20e0754ac7d9d10aab54b2d66a4b86cfff828d19e796508e79139e'},
    '2.0.24': process.arch === 'arm64'
      ? {size:122623485,sha256:'afadf680bc9989c64d19f0b7bb1dbd508cacaf03ecc64936adc83908443a4695'}
      : {size:126415697,sha256:'012526684f980b5df2f671033e7cd8fe985a4a18f8d96c75e5cd8fdcf4db0be4'},
    '2.0.23': process.arch === 'arm64'
      ? {size:122618625,sha256:'0ae73209345a270e170f5ae7f0f1c74c0222fa7999d5f9f06cfcba46559f4b52'}
      : {size:126414539,sha256:'a677fae276eae4375efc34985bc3df161fe84d0a3b706d605ae37e41e56ce24a'},
    '2.0.22': process.arch === 'arm64'
      ? {size:122618261,sha256:'dfdd890a28b7be7a557bd5d5f1d4ad0cb40190c0b94ff07fc0de5912ea131ddb'}
      : {size:126413761,sha256:'b86f70684c76245f34c4ff36455855f8a4fd2e770020c4e16efe696a9ecdd5ff'},
    '2.0.21': process.arch === 'arm64'
      ? {size:122625571,sha256:'c4f8b3503493c3d996c542f4fb3935e60ba809f106fc174efcd4c941bac2aeb9'}
      : {size:126398665,sha256:'3553b35a6c4f0ea7ba9e916c978ad802743c63420d230665c162a09f266b5dda'},
    '2.0.20': process.arch === 'arm64'
      ? {size:122626252,sha256:'bb8d4e97a5de2a9f9f4ab3925c5544c2946b24ba46eb256726053fea246cf5fe'}
      : {size:126396310,sha256:'e0566bb179b3ebe18b03745556193818270746f9315fa1c48e57f0b445cad679'},
    '2.0.19': process.arch === 'arm64'
      ? {size:122596527,sha256:'b58e3978dd33f607c1924c30fc10b88875aca75054e34b5ef60a783cdf97931e'}
      : {size:126386973,sha256:'a1e8a4ec54ca3dcd1bae34e4766bf7b47363053e816eb7d61a1f731304a58a88'},
    '2.0.18': process.arch === 'arm64'
      ? {size:122603446,sha256:'5d5ec127123caaa7ba212544029a56cb29d346e61754791f0590141b574e9b6a'}
      : {size:126386087,sha256:'f1c0a15c514497095b6fef75671d9ec05e5b0a48af58f41cb1b423023bea3349'},
    '2.0.17': process.arch === 'arm64'
      ? {size:122605949,sha256:'c758e33e2345311b7ba76f1e48c6b55179f06d77b70921aace2c30e59285ab4c'}
      : {size:126385421,sha256:'200b9dd59149975e8cf216883a67307601c55dd66e2a0c250c0241b7b1f42d77'},
    '2.0.16': process.arch === 'arm64'
      ? {size:122616179,sha256:'ae02595dd476d6ddf86b55c3e563814a5be227b7f4b2e47b579fb4ff132fde14'}
      : {size:126371993,sha256:'6a591076c77356080b5941dd235711ac32567fe5430a8cc98aaffd6315872a9d'},
    '2.0.15': process.arch === 'arm64'
      ? {size:122563261,sha256:'d8e8446fa9346432103c70535d9aba5d05adf977ae98d4b378045b354da63a2f'}
      : {size:126341382,sha256:'01290d5b41afe60fc7d71068533a5b70e7804fa77e29df1f764fc072239f432d'},
    '2.0.14': process.arch === 'arm64'
      ? {size:122566886,sha256:'6509744c48bc0cd230234b439251eacbe9c772f4c49e0ba902b89b6f105e8e90'}
      : {size:126334984,sha256:'e422379e3746d5a4222674918f7386406cbe9cab69dda24fc428fa63281365d2'},
    '2.0.1': process.arch === 'arm64'
      ? {size:122073307,sha256:'cf6a1ac27b4567e0dd652b0f99ea81cc9a0cfda7ab25cba8b20500f588b3a71a'}
      : {size:126313538,sha256:'5db2442584d1e17f65cb5ec406d0db3a059e3cd727528e28413f0faf6829fa5b'},
    '2.0.13': process.arch === 'arm64'
      ? {size:122568317,sha256:'744a7103abf86b2d254967feca1c72fc2aa981703fce90c88982333fca433ab4'}
      : {size:126332706,sha256:'87785b88374096b3a408758477c927a3123555637934e0ec80db86dce28bfcc1'},
    '2.0.12': process.arch === 'arm64'
      ? {size:122565597,sha256:'e52dea2455e99757b62bc9a4e0fea98dcb7a0b6fa6f040b61eb6e699d8bbedf7'}
      : {size:126331391,sha256:'0342ef2a5789f9c09eaf38db004d50e31fe3500295c674aa77344c816b3fae09'},
    '2.0.11': process.arch === 'arm64'
      ? {size:122544983,sha256:'7799cac987f52cd54f2970b9d989466e1e2f4f42f33a11f636a2579907bae32b'}
      : {size:126325497,sha256:'75dc17e5d158e4fcbf7fb103402c6ae27a6bf09cbf574af3ac3fbb3a983c8af7'},
    '2.0.10': process.arch === 'arm64'
      ? {size:122544083,sha256:'3a3baa8edad13b10aeb5204b66732755bba2e17b4c62917d0d15a161938d07d6'}
      : {size:126325940,sha256:'2748e55ecd15a80bdbabf8d4ac693c3c94f82f12a06fdeb3115e58e71ad72ee7'},
    '2.0.9': process.arch === 'arm64'
      ? {size:122548760,sha256:'5f04fd54616411df1dba4b49bef95face9d9d9b440ec4d22b1cd3c99c2df8d2e'}
      : {size:126321901,sha256:'331b02f6507d537d6d79aedf09d6d1296c3196d9f6e32f4a548025dfc17ca9de'},
    '2.0.8': process.arch === 'arm64'
      ? {size:122545533,sha256:'c142dc0302f85def3fb3c2f2351f50b68b5ce40870308ec815fb6eaa5fd1aa0d'}
      : {size:126322500,sha256:'4c09fa6780a4e379ae83ab987579e800ca9e54d0f127952552f3de154838232d'},
    '2.0.7': process.arch === 'arm64'
      ? {size:123048036,sha256:'651d3a48e68e46f5042c63b90bca48ad6f5ed366ac38bf5f078bedaeca528a23'}
      : {size:126840377,sha256:'49bbe771509b644865920dd2ec6e2fafa80b302690e3d70610795925bf5c93a0'},
    '2.0.6': process.arch === 'arm64'
      ? {size:123048115,sha256:'fb80b9f74746d22bb2076092d0c469187c78cb2aceca42659acc595711887e72'}
      : {size:126843864,sha256:'2e089fa8e7497f516abb0640125d0fb652c91d107faa0275f5c4e7bfbe5f24bd'},
    '1.8.6': process.arch === 'arm64'
      ? {size:118205927,sha256:'5b15aad4f70ebac77a403fcb93adbc457cee4922e1c5cbaf04c1e5320191af14'}
      : {size:120000980,sha256:'026eeae970882d576c88a6e2039bedda0eca0c5589b7ee6021d8d413f4472e2a'},
    '1.8.4': process.arch === 'arm64'
      ? {size:118201325,sha256:'d783426277328002a470a6d51fc0442036cad978b775e47f953ab0775f58c681'}
      : {size:120000089,sha256:'62aac017fecde3798c0f616392e2484a876ad3193a763edc60fe159f87954f40'},
    '1.8.5': process.arch === 'arm64'
      ? {size:118205664,sha256:'550fe7b1e4dc77f5449bea1ee2dceb9b8d570a8472137403064a9cab646477e6'}
      : {size:120000598,sha256:'378accbd45e2e477e1e2ea605ac8798e478a1d918da7154a5598d7c991d08139'},
  };
  const pinned = pins[sourceVersion]; assert(pinned, 'Unsupported official Mac cohort');
  const sourceName = `Whitebox-${sourceVersion}-${process.arch}.dmg`;
  const sourceUrl = `https://github.com/minjund/Whitebox/releases/download/v${sourceVersion}/${sourceName}`;
  // Retry only acquisition of the immutable input, before any packaged attempt.
  // mac-update-cohort-check.js has fetched it already, so that the time limit
  // it sets here is for the packaged attempt alone. Missing assets and
  // mismatched bytes still fail closed below.
  const sourceDmg = process.env.WHITEBOX_MAC_SOURCE_DMG || path.join(root,sourceName);
  if (!process.env.WHITEBOX_MAC_SOURCE_DMG) downloadOfficialFile(sourceUrl, sourceDmg);
  const sourceBytes = fs.readFileSync(sourceDmg);
  assert.equal(sourceBytes.length,pinned.size);
  assert.equal(crypto.createHash('sha256').update(sourceBytes).digest('hex'),pinned.sha256);
  const mount = path.join(root,'source-mount');
  copyFromDmg(sourceDmg,mount,'Whitebox.app',app);
  const sourceMetadata=JSON.parse(asar.extractFile(path.join(app,'Contents','Resources','app.asar'),'package.json'));
  assert.equal(sourceMetadata.version,sourceVersion);
  console.log('PASS pinned official macOS v'+sourceVersion+' app.asar: '+sourceUrl+' '+pinned.size+' '+pinned.sha256);
  // Existing broken updaters require manual replacement once. Preserve the
  // profile across that replacement, then exercise the candidate's own updater.
  const sentinel=path.join(profile,'update-recovery-sentinel.json');
  fs.mkdirSync(profile,{recursive:true});fs.writeFileSync(sentinel,'{"preserved":true}');
  const home = path.join(root, 'home'); fs.mkdirSync(home);
  const env = {...process.env, HOME:home, WHITEBOX_TEST_INSTANCE:'1', WHITEBOX_DEMO_CAPTURE:'1'};
  delete env.ELECTRON_RUN_AS_NODE;
  driver = await openInspectedApp(executable, ['--user-data-dir=' + profile], env);
  assert.equal(await driver.evaluate(`process.mainModule.require('electron').app.getVersion()`),sourceVersion);
  await waitFor(async () => driver.evaluate(`(async () => {
    const w=process.mainModule.require('electron').BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/renderer/index.html'));
    return w ? await w.webContents.executeJavaScript(${JSON.stringify(`document.querySelector(document.documentElement.dataset.workspace === 'terminal' ? '#wbVersion' : '#currentVersion')?.textContent.trim().replace(/^v/, '') === ${JSON.stringify(sourceVersion)}`)}) : false;
  })()`),'official macOS '+sourceVersion+' renderer');
  if (['2.0.1', '2.0.6'].includes(sourceVersion)) {
    // These exact immutable clients abandon workspace init after a cold-host
    // connection failure. Establish the running source baseline before any
    // updater action; candidate cold startup is verified separately.
    const archive = path.join(app, 'Contents', 'Resources', 'app.asar');
    const originalDigest = crypto.createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
    const discoveryFile = path.join(profile, 'terminal-host.json');
    await waitFor(() => fs.existsSync(discoveryFile), 'official ' + sourceVersion + ' cold host discovery');
    const { TerminalHostClient } = require('../src/terminalHost');
    const baselineHost = new TerminalHostClient({ discoveryFile });
    try {
      await baselineHost.connect();
      assert(ownedExecutablePids().includes(baselineHost.discovery.pid), 'Official baseline host must belong to this isolated root');
      await baselineHost.listFresh();
      const workspaceReady = await driver.evaluate(`process.mainModule.require('electron').BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/renderer/index.html')).webContents.executeJavaScript('Boolean(window.WhiteboxWorkspace)')`);
      if (!workspaceReady) {
        await driver.evaluate(`process.mainModule.require('electron').BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/renderer/index.html')).webContents.reload(); true`);
      }
      await waitFor(async () => driver.evaluate(`process.mainModule.require('electron').BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/renderer/index.html')).webContents.executeJavaScript('Boolean(window.WhiteboxWorkspace)')`), 'authenticated official ' + sourceVersion + ' workspace baseline');
      assert.equal(crypto.createHash('sha256').update(fs.readFileSync(archive)).digest('hex'), originalDigest);
      console.log('PASS immutable official ' + sourceVersion + ' baseline host authenticated before updater action; app.asar unchanged');
    } finally { baselineHost.dispose({ preserveHost: true }); }
  }
  if (sourceVersion === '1.7.3') {
    // A manual replacement must wait for the official app's idle daemon too.
    // Replacing app.asar while that daemon is alive races the candidate's
    // startup against its incompatible protocol; that is not the injected
    // shutdown failure whose retry behavior this scenario is meant to test.
    await waitFor(()=>driver.evaluate(`process.mainModule.require('fs').existsSync(process.mainModule.require('path').join(process.mainModule.require('electron').app.getPath('userData'),'terminal-host.json'))`),'official macOS 1.7.3 host discovery');
    const oldHost = await driver.evaluate(`(async () => {
      const req=process.mainModule.require.bind(process.mainModule);
      const profilePath=req('fs').realpathSync(req('electron').app.getPath('userData'));
      const discovery=JSON.parse(req('fs').readFileSync(req('path').join(profilePath,'terminal-host.json'),'utf8'));
      const host=req('./src/terminalHost');
      const verified=await host.verifyHostDiscovery(discovery);
      if(!Array.isArray(verified.sessions)||verified.sessions.length) throw new Error('Official manual replacement requires an authenticated empty host');
      return {profile:profilePath,executable:host.resolveTerminalHostExecutable({isPackaged:true}),discovery};
    })()`);
    assert.equal(oldHost.profile, fs.realpathSync(profile));
    assert(Number.isSafeInteger(oldHost.discovery.pid) && oldHost.discovery.pid > 0);
    assert.equal(oldHost.discovery.platform, 'darwin');
    assert.equal(oldHost.executable,path.join(app,'Contents','Frameworks','Whitebox Helper.app','Contents','MacOS','Whitebox Helper'));
    const oldHostMapping=execFileSync('/usr/sbin/lsof',['-a','-p',String(oldHost.discovery.pid),'-d','txt','-Fn'],{encoding:'utf8'});
    assert(oldHostMapping.split('\n').includes('n'+oldHost.executable), 'Official daemon must belong to the isolated app');
    await driver.evaluate(`setTimeout(()=>process.mainModule.require('electron').app.quit(),100);true`);
    driver.close();await waitFor(()=>!alive(driver.child.pid),'official macOS 1.7.3 shutdown');
    await waitFor(()=>!alive(oldHost.discovery.pid),'official macOS 1.7.3 idle daemon shutdown',30000);
    assert.equal(fs.existsSync(path.join(profile,'terminal-host.json')),false,'Official daemon must remove its discovery before manual replacement');
    console.log('PASS official macOS 1.7.3 app and authenticated idle daemon exited before manual replacement');
    fs.rmSync(app,{recursive:true,force:true});
    execFileSync('/usr/bin/ditto', [path.resolve('release', process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'Whitebox.app'), app]);
    driver = await openInspectedApp(executable, ['--user-data-dir=' + profile], env);
  }
  const { terminalPid, terminalId, hostIdentity } = await clickPackagedUpdate(driver, installer, version, {
    retryAfterFailure:true,
    preserveTerminal: sourceVersion === '1.7.3',
    currentVersion: sourceVersion === '1.7.3' ? version : sourceVersion,
    holdIncompleteHookRequest: sourceVersion === '1.7.3',
  });
  driver.close();
  const attempts = path.join(profile, 'updates', 'install-attempts.jsonl');
  let events = [], launch;
  await waitFor(() => {
    if (!fs.existsSync(attempts)) return false;
    events = fs.readFileSync(attempts,'utf8').trim().split('\n').map(JSON.parse);
    assert(events.filter(e => e.stage === 'failed').length <= 1, JSON.stringify(events));
    launch = events.find(e => e.stage === 'helper-ready'); return Boolean(launch);
  }, 'production main helper acknowledgement');
  await waitFor(() => !alive(driver.child.pid), 'production app quit');
  if (sourceVersion === '1.7.3') {
    const stages = events.filter(event => event.attemptId === launch.attemptId).map(event => event.stage);
    assert.equal(stages.filter(stage => stage === 'workload-force-confirmed').length, 0);
    assert.equal(stages.filter(stage => stage === 'external-terminal-host-preserved').length, 1);
    assert(terminalPid > 0 && alive(terminalPid), 'Candidate update must preserve its PTY');
    assert(alive(hostIdentity.hostPid), 'Candidate update must preserve the original host');
  }
  let log = '';
  await waitFor(() => {
    log = fs.existsSync(launch.logPath) ? fs.readFileSync(launch.logPath,'utf8') : '';
    assert(!/update failed:|rollback failed|relaunch failed/.test(log), log);
    const match = log.match(/update installed and renderer ready;pid=(\d+);version=([^;]+)/);
    if (!match) return false;
    assert.equal(match[2], version); relaunchedPid = Number(match[1]); return true;
  }, 'packaged macOS replacement and renderer readiness');
  assert(alive(relaunchedPid));
  assert.equal(JSON.parse(fs.readFileSync(path.join(profile, 'attention-hook-runtime.json'), 'utf8')).pid, relaunchedPid,
    'The relaunched GUI must restore the same profile and terminal discovery');
  asar.uncache(path.join(app,'Contents','Resources','app.asar'));
  const metadata = JSON.parse(asar.extractFile(path.join(app,'Contents','Resources','app.asar'), 'package.json'));
  assert.equal(metadata.version, version);
  assert.equal(JSON.parse(fs.readFileSync(sentinel,'utf8')).preserved,true);
  assert.equal((log.match(/update installed and renderer ready;/g)||[]).length,1);
  await waitFor(() => !fs.existsSync(launch.readyPath) && !fs.existsSync(launch.rendererReadyPath)
    && fs.readdirSync(path.dirname(app)).every(name => !/\.update-|\.backup-|\.failed-/.test(name)), 'helper signals and staging cleanup');
  if (hostIdentity) {
    const { TerminalHostClient } = require('../src/terminalHost');
    const host = new TerminalHostClient({ discoveryFile: hostIdentity.discoveryFile });
    try {
      await host.connect();
      assert.equal(host.discovery.pid, hostIdentity.hostPid);
      const terminal = await host.get(terminalId);
      assert.equal(terminal.pid, terminalPid);
      assert.equal(terminal.status, 'running');
      await host.close(terminalId); // End only the test's own workload after preservation is proved.
      // The relaunched GUI also pins the host while connected.
      await stopOwned(relaunchedPid);
    } finally { host.dispose({ shutdownIfIdle: true }); }
    await waitFor(() => !alive(terminalPid) && !alive(hostIdentity.hostPid), 'preserved test PTY and host cleanup', 30000);
  } else if (Number(version.split('.')[0]) >= 2) {
    // The newly installed workspace opens its first shell automatically.
    // It belongs to this mkdtemp profile, and its private host executable must
    // map inside this same test root before we close any session.
    const { TerminalHostClient } = require('../src/terminalHost');
    const host = new TerminalHostClient({ discoveryFile: path.join(profile, 'terminal-host.json') });
    let workspaceHostPid = 0;
    try {
      await host.connect();
      workspaceHostPid = host.discovery.pid;
      assert(ownedExecutablePids().includes(workspaceHostPid), 'Workspace host must belong to this isolated test root');
      const sessions = await host.listFresh();
      for (const session of sessions) {
        const current = await host.get(session.id);
        assert.equal(current.creationId, session.creationId, 'Cleanup must retain exact session identity');
        assert.equal(current.pid, session.pid, 'Cleanup must retain the same test PTY');
        await host.close(session.id);
        if (session.pid) await waitFor(() => !alive(session.pid), 'isolated workspace PTY cleanup', 30000);
      }
      await stopOwned(relaunchedPid);
    } finally { host.dispose({ shutdownIfIdle: true }); }
    await waitFor(() => !alive(workspaceHostPid), 'isolated workspace host cleanup', 30000);
    console.log('PASS newly installed workspace shell and authenticated private host cleanup');
  }
  console.log('PASS packaged macOS update button: persistent failure, retry, actual install, renderer-ready relaunch and cleanup');
})().catch(error => {
  console.error(error.stack || error);process.exitCode=1;
  const updates=path.join(profile,'updates');
  for(const name of ['install-attempts.jsonl','install-update.log']) {
    const file=path.join(updates,name);
    if(fs.existsSync(file))console.error(name+'\n'+fs.readFileSync(file,'utf8'));
  }
  if(fs.existsSync(updates))console.error('Remaining update files: '+JSON.stringify(fs.readdirSync(updates)));
  if(fs.existsSync(path.dirname(app)))console.error('Remaining application files: '+JSON.stringify(fs.readdirSync(path.dirname(app))));
}).finally(async () => {
  try {
    if(driver) driver.close();
    await stopOwned(relaunchedPid);
    if(driver) await stopOwned(driver.child.pid);
    // An idle cached host can outlive the GUI briefly. Prove its natural exit
    // (and every mapped test executable's exit) before deleting its runtime.
    await waitFor(() => ownedExecutablePids().length === 0, 'all isolated executable processes exited', 30000);
    console.log('PASS all isolated GUI, helper and cached-host executable mappings absent before directory cleanup');
    assert.equal(path.dirname(root),fs.realpathSync(os.tmpdir()));
    if(!process.exitCode) fs.rmSync(root,{recursive:true,force:true});
    else console.error('Diagnostics preserved: ' + root);
  } catch(error) { console.error(error);process.exitCode=1; }
});
