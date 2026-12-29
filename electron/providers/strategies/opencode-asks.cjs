'use strict';
// What OpenCode asks the person, in the form that the phone shows, and the way back for the answer.
const TEXT = 8000, ANSWER = 4000;
const clip = (value, most) => { const text = String(value ?? ''); return text.length > most ? `${text.slice(0, most)}…` : text; };
const TITLES = { bash: 'Run this command?', edit: 'Change this file?', read: 'Read this?', external_directory: 'Use files outside the project?', webfetch: 'Open this page?',
  websearch: 'Search the web for this?', task: 'Start this helper?', doom_loop: 'It repeats the same step. Go on?' };

/** The report of a question or of a wish to use a tool, as an open request. `says` is the text of a notification. */
function openAsk({ id, questions, permission = 'a tool', patterns = [], metadata, always = [] }) {
  if (!questions) {
    const text = metadata?.command || [patterns.join('\n'), metadata?.diff].filter(Boolean).join('\n\n');
    return { id, says: `Wants to use ${permission}`, title: TITLES[permission] || `Use ${permission}?`, text: clip(text, TEXT), always: clip(always.join(', '), 300) };
  }
  return { id, says: questions[0]?.question, questions: questions.map(({ question, header, options = [], multiple, custom }) => ({ question: clip(question, TEXT), header: clip(header, 60),
    multiple: multiple === true, typed: custom !== false, options: options.map(({ label, description }) => ({ label: clip(label, 300), description: clip(description, 1000) })) })) };
}

/** Checks an answer from the phone and returns where it goes and what is sent there. */
function answerTo({ id, questions }, { answers, reply }) {
  const place = `${questions ? 'question' : 'permission'}/${encodeURIComponent(id)}`;
  if (!questions) {
    if (!['once', 'always', 'reject'].includes(reply)) throw new Error('Choose one of the answers.');
    return [`${place}/reply`, { reply }];
  }
  if (reply === 'cancel') return [`${place}/reject`, {}];
  const fits = Array.isArray(answers) && answers.length === questions.length && questions.every(({ options, multiple, typed }, index) => {
    const given = answers[index];
    return Array.isArray(given) && (multiple ? given.length <= options.length + 1 : given.length === 1)
      && given.every(text => typeof text === 'string' && text.trim() && text.length <= ANSWER && (typed || options.some(({ label }) => label === text)));
  });
  if (!fits) throw new Error('Answer every question first.');
  return [`${place}/reply`, { answers }];
}
module.exports = { openAsk, answerTo };
