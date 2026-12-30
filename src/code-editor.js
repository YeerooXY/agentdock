// Two versions of a file as one text: what is gone in red, what is new in green, and one line for a long part that is the same.
import { EditorView, basicSetup } from 'codemirror';
import { EditorState } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { LanguageDescription, syntaxHighlighting, HighlightStyle } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { languages } from '@codemirror/language-data';
import { Change, presentableDiff, uncollapseUnchanged, unifiedMergeView } from '@codemirror/merge';

/** Lines that are new or gone as a whole. They stay where Git found them: the merge view would move them by a line. What
 *  it draws in them is empty, so that they have the colour of their line and nothing stands out. */
class Lines extends Change { offset(a, b) { return b === undefined ? this : new Change(this.fromA + a, this.fromA + a, this.fromB + b, this.fromB + b); } }

/** The lines that Git found, and in a line that was only altered the words that differ. */
export const changes = places => (a, b) => {
  const starts = text => { const all = [0]; for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) all.push(at + 1); return line => all[line] ?? text.length; };
  const inA = starts(a), inB = starts(b);
  return places.flatMap(([lineA, countA, lineB, countB]) => {
    // A place without lines names the line before it.
    const from = [countA ? lineA - 1 : lineA, countB ? lineB - 1 : lineB], [fromA, toA, fromB, toB] = [inA(from[0]), inA(from[0] + countA), inB(from[1]), inB(from[1] + countB)], whole = new Lines(fromA, toA, fromB, toB);
    if (!countA || !countB || toA - fromA > 20_000 || toB - fromB > 20_000) return whole;
    const words = presentableDiff(a.slice(fromA, toA), b.slice(fromB, toB), { scanLimit: 500, timeout: 50 });
    const same = toA - fromA - words.reduce((sum, word) => sum + word.toA - word.fromA, 0);
    return same * 2 < Math.max(toA - fromA, toB - fromB) ? whole : words.map(word => new Change(word.fromA + fromA, word.toA + fromA, word.fromB + fromB, word.toB + fromB));
  });
};
/** The mouse opens one of the folded parts, Enter the ones in sight. */
const unfold = view => { const folded = [...view.dom.querySelectorAll('.cm-collapsedLines')]; view.dispatch({ effects: folded.map(line => uncollapseUnchanged.of(view.posAtDOM(line))) }); return folded.length > 0; };

export async function comparison(parent, { file, before, after, places }) {
  const language = LanguageDescription.matchFilename(languages, file);
  const extensions = [keymap.of([{ key: 'Enter', run: unfold }]), basicSetup, EditorState.readOnly.of(true), EditorView.editable.of(false), EditorView.lineWrapping,
    EditorView.contentAttributes.of({ tabindex: '0', 'aria-label': 'Changed lines. Enter shows the lines between them', 'aria-readonly': 'true' }),
    EditorView.theme({
      '&': { height: '100%', backgroundColor: '#0b0d16', color: '#e0e4f3', fontSize: '14px' },
      '.cm-scroller': { overflow: 'auto', fontFamily: 'Cascadia Code, Consolas, monospace' },
      '.cm-content': { caretColor: '#e0e4f3' }, '.cm-gutters': { backgroundColor: '#101421', color: '#a0abc9', border: 'none' },
      '.cm-activeLine,.cm-activeLineGutter': { backgroundColor: 'transparent' }, '&.cm-focused :is(.cm-activeLine:not(.cm-changedLine),.cm-activeLineGutter)': { backgroundColor: '#192336' },
      '&.cm-focused .cm-selectionBackground,.cm-selectionBackground,::selection': { backgroundColor: '#334c79 !important' },
      '&.cm-merge-b .cm-changedLine': { backgroundColor: '#12301f' }, '.cm-deletedChunk': { backgroundColor: '#381723' },
      '&.cm-merge-b .cm-changedText': { background: '#25683f', borderRadius: '3px' }, '&.cm-merge-b .cm-deletedChunk .cm-deletedText': { background: '#7b2c42', borderRadius: '3px' },
      '&.cm-merge-b .cm-changedLineGutter': { background: '#7bd3a3' }, '&.cm-merge-b .cm-deletedLineGutter': { background: '#ff9aa5' },
      '.cm-collapsedLines': { minHeight: '30px', display: 'flex', alignItems: 'center', background: '#1a2136', color: '#b9c3de' }, '.cm-collapsedLines:hover': { background: '#26304d' }, '.cm-collapsedLines:before,.cm-collapsedLines:after': { content: 'none' },
      '.cm-searchMatch': { backgroundColor: '#67562a' }, '.cm-panels': { backgroundColor: '#161b2a', color: '#e0e4f3' },
    }, { dark: true }), syntaxHighlighting(HighlightStyle.define([
      { tag: [tags.keyword, tags.modifier, tags.operatorKeyword], color: '#d4baff' },
      { tag: [tags.string, tags.regexp], color: '#b9e8c8' },
      { tag: [tags.number, tags.bool, tags.null], color: '#ffd2a6' },
      { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: '#a5d4ff' },
      { tag: [tags.typeName, tags.className, tags.tagName], color: '#a2e3e2' },
      { tag: tags.comment, color: '#aab5cf', fontStyle: 'italic' },
      { tag: [tags.variableName, tags.propertyName, tags.operator, tags.punctuation], color: '#e0e4f3' },
    ])), unifiedMergeView({ original: before, mergeControls: false, collapseUnchanged: { margin: 3, minSize: 6 }, highlightChanges: true, syntaxHighlightDeletions: true, diffConfig: { override: changes(places) } })];
  if (language) { try { extensions.push(await language.load()); } catch { /* Plain text remains readable offline. */ } }
  return new EditorView({ parent, state: EditorState.create({ doc: after, extensions }) });
}
