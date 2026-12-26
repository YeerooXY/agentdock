'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { compileSchema, schemaProblems } = require('../electron/tool-schema.cjs');

const problems = (schema, value) => { const validate = compileSchema(schema); return validate(value) ? '' : schemaProblems(validate.errors); };
const item = { type: 'object', additionalProperties: false, properties: { title: { type: 'string' }, file: { type: 'string' } }, required: ['title'] };
const schema = { type: 'object', additionalProperties: false, properties: { question: { type: 'string' }, size: { enum: ['small', 'large'] }, items: { type: 'array', items: item } }, required: ['question'] };

test('a refused call names what is wrong and what there is instead', () => {
  assert.equal(problems(schema, { question: 'Which one?', items: [{ title: 'Light', file: 'light.png' }] }), '');
  assert.equal(problems(schema, { question: 'Which one?', items: [{ title: 'Light', image: 'light.png' }] }), '/items/0 has no field "image", only title, file');
  assert.equal(problems(schema, {}), "arguments must have required property 'question' (question)");
  assert.equal(problems(schema, { question: 'Which one?', size: 'huge' }), '/size must be equal to one of the allowed values: small, large');
  assert.equal(problems({ type: 'object', additionalProperties: false }, { id: 1 }), 'arguments has no field "id"');
  assert.equal(problems({ $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object', properties: { pair: { type: 'array', prefixItems: [{ type: 'number' }] } } }, { pair: ['one'] }), '/pair/0 must be number');
});
