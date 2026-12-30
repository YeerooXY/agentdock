'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const { compareSource } = require('./knowledge-delta-proof.cjs');
const { inventoryRepository } = require('./repo-inventory.cjs');
const { SourceSnapshots, safeRead } = require('./source-snapshots.cjs');

const { root, record, folder } = workerData;
parentPort.postMessage(compareSource({ record, folder, sources: new SourceSnapshots(root), inventory: inventoryRepository, safeRead }));
