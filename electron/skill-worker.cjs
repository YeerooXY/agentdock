'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const { SkillPacks } = require('./skill-packs.cjs');

const { method, args, packs, root, agents, preferences, profiles, ...options } = workerData;
const skills = new SkillPacks(root, { ...options, getAgents: () => agents, getPreferences: () => preferences, getProfiles: () => profiles });
skills.cache = packs;
parentPort.postMessage(skills[method](...args));
