// The RAM that the local model may take, as a slider: in a new console and in Settings.
import { escapeHtml as e } from './html-escape.js';

// The speed is an estimate, so it gets a round number.
const rough = speed => speed < 20 ? speed : speed < 100 ? Math.round(speed / 5) * 5 : Math.round(speed / 10) * 10;
/** What an amount means. `free` and `fits` are there while the model is off. */
function words(gb, { steps, free, fits = gb }) {
  if (!fits) return [`Only ${free} GB are free. Close other programs to start it.`];
  const gets = Math.min(gb, fits), speed = rough(steps.find(([amount]) => amount === gets)[1]);
  return [`About ${speed} tokens a second`, free === undefined ? 'Counts from the next start' : gb > fits ? `Only ${fits} GB fit now` : `${free - gb} GB stay free`];
}
const lines = (memory, gb) => words(gb, memory).map(text => `<span>${e(text)}</span>`).join('');
const spoken = (memory, gb) => [`${gb} GB`, ...words(gb, memory)].join(', ');
const place = ({ steps }, gb) => steps.length > 1 ? (gb - steps[0][0]) / (steps.at(-1)[0] - steps[0][0]) : 1;

export function memorySlider(memory, gb = memory.gb) {
  const { steps } = memory;
  return `<div class="memory-choice"><label class="star-scale">RAM <output aria-hidden="true">${gb} GB</output><input type="range" name="localMemory" data-local-memory min="${steps[0][0]}" max="${steps.at(-1)[0]}" step="${steps.length > 1 ? steps[1][0] - steps[0][0] : 1}" value="${gb}" style="--at:${place(memory, gb)}" aria-valuetext="${e(spoken(memory, gb))}"></label><p class="memory-words">${lines(memory, gb)}</p></div>`;
}
/** Another amount or newer numbers. The slider itself stays, so it does not slip out of the hand. */
export function followMemory(input, memory, gb) {
  const box = input.closest('.memory-choice');
  input.value = gb; input.style.setProperty('--at', place(memory, gb)); input.setAttribute('aria-valuetext', spoken(memory, gb));
  box.querySelector('output').textContent = `${gb} GB`; box.querySelector('.memory-words').innerHTML = lines(memory, gb);
}
