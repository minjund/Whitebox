'use strict';

const fs = require('fs');
const { reportRecoverableError, runBestEffort } = require('./diagnostics');

// How often a long-lived process checks that its Unix socket file still exists.
const ENDPOINT_CHECK_MS = 5_000;

function endpointMissing(endpoint, fileSystem = fs) {
  try {
    fileSystem.lstatSync(endpoint);
    return false;
  } catch (error) {
    return error?.code === 'ENOENT';
  }
}

// A listening Unix socket whose file was deleted (a temp cleaner, a stray rm)
// keeps its open connections but never accepts a new one: every client then
// fails with "connect ENOENT", while the owner still holds its single-instance
// lock, so no replacement can start either. Listen again on the same path.
//
// The old listener is retired, not closed: Node unlinks a Unix server's path
// when it closes, which would delete the new socket file. Retired listeners are
// closed with the owner (closeRetiredServers), when the path goes anyway.
//
// owner: { endpoint, server, platform?, createEndpointServer(), onEndpointRecovered?() }
function recoverMissingEndpoint(owner, { label = 'unix-endpoint', fileSystem = fs } = {}) {
  const platform = owner.platform || process.platform;
  if (platform === 'win32' || !owner.server || !owner.endpoint) return Promise.resolve(false);
  if (owner.endpointRecovery) return owner.endpointRecovery;
  if (!endpointMissing(owner.endpoint, fileSystem)) return Promise.resolve(false);
  const previous = owner.server;
  const server = owner.createEndpointServer();
  owner.endpointRecovery = new Promise(resolve => {
    const finish = recovered => {
      owner.endpointRecovery = null;
      resolve(recovered);
    };
    server.once('error', error => {
      reportRecoverableError(`${label}-endpoint-recover`, error);
      finish(false);
    });
    server.listen(owner.endpoint, () => {
      if (owner.server !== previous) {
        // Disposed meanwhile: the path is not wanted any more.
        runBestEffort(`${label}-endpoint-recover-close`, () => server.close());
        finish(false);
        return;
      }
      owner.retiredServers = [...(owner.retiredServers || []), previous];
      owner.server = server;
      runBestEffort(`${label}-endpoint-recovered`, () => owner.onEndpointRecovered?.(server));
      finish(true);
    });
  });
  return owner.endpointRecovery;
}

function closeRetiredServers(owner, label = 'unix-endpoint') {
  for (const server of owner.retiredServers || []) {
    runBestEffort(`${label}-retired-server-close`, () => server.close());
  }
  owner.retiredServers = [];
}

module.exports = { ENDPOINT_CHECK_MS, endpointMissing, recoverMissingEndpoint, closeRetiredServers };
