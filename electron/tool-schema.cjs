'use strict';
// Checks an agent's tool call against the tool's schema and says what is wrong with it.
const Ajv = require('ajv'), Ajv2020 = require('ajv/dist/2020');
const options = { strict: false, allErrors: false, verbose: true };
const ajv = new Ajv(options), ajv2020 = new Ajv2020(options);

const compileSchema = schema => (schema?.$schema?.includes('json-schema.org/draft/2020-12/') ? ajv2020 : ajv).compile(schema);
const list = values => values.slice(0, 40).join(', ');

/** Names the wrong field and the ones there are, so an agent can correct its call at once. */
function schemaProblems(errors) {
  return errors.map(({ instancePath, message, params, parentSchema }) => {
    const place = instancePath || 'arguments';
    if (params.additionalProperty !== undefined) {
      const fields = list(Object.keys(parentSchema?.properties || {}));
      return `${place} has no field "${String(params.additionalProperty).slice(0, 80)}"${fields ? `, only ${fields}` : ''}`;
    }
    return `${place} ${message}${params.missingProperty ? ` (${params.missingProperty})` : ''}${Array.isArray(params.allowedValues) ? `: ${list(params.allowedValues)}` : ''}`;
  }).join('; ');
}
module.exports = { compileSchema, schemaProblems };
