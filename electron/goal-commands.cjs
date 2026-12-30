'use strict';
// What a person can do with "Keep going", the same on the PC and the phone.
function goalCommands(getGoals) {
  const act = (method, part) => async payload => {
    const goals = getGoals();
    if (!goals) throw new Error('Keep going is unavailable on this PC.');
    if (payload === null || typeof payload !== 'object') throw new Error('Choose a console first.');
    return await (part ? goals[part] : goals)[method](payload) ?? true;
  };
  return { 'goals.start': act('start'), 'goals.answer': act('answer'), 'goals.retry': act('retry'), 'goals.edit': act('edit'), 'goals.checker': act('chooseChecker'), 'goals.begin': act('begin'),
    'goals.pause': act('pauseGoal'), 'goals.resume': act('resume'), 'goals.approve': act('approve'), 'goals.change': act('change'), 'goals.close': act('close'),
    'goals.time': act('choose', 'time'), 'goals.files': act('list', 'changes'), 'goals.file': act('file', 'changes') };
}
const mobileGoals = getGoals => Object.fromEntries(Object.entries(goalCommands(() => getGoals?.())).map(([method, run]) => [method, (_client, payload) => run(payload)]));
module.exports = { goalCommands, mobileGoals };
