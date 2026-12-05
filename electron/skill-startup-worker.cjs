'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const { SkillPacks } = require('./skill-packs.cjs');

const { root, agents, preferences, update, ...options } = workerData;
const skills = new SkillPacks(root, { ...options, getAgents: () => agents, getPreferences: () => preferences });
parentPort.postMessage(skills.scanStartup(update));
