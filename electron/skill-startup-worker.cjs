'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const { SkillPacks } = require('./skill-packs.cjs');

const { root, agents, preferences, profiles = [], update, ...options } = workerData;
const skills = new SkillPacks(root, { ...options, getAgents: () => agents, getPreferences: () => preferences, getProfiles: () => profiles });
parentPort.postMessage(skills.scanStartup(update));
