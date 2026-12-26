'use strict';
// What a refused web request means for the person, without its status code.
function httpProblem(service, status) {
  if (status === 401 || status === 403) return `${service} refused the key. Check it in Settings, Models and keys.`;
  if (status === 402) return `${service} reports no credit left on this account.`;
  if (status === 404) return `${service} does not know this model or address. Check both in Settings, Models and keys.`;
  if (status === 429) return `${service} is limiting requests on this account. Wait before trying again.`;
  if (status >= 500) return `${service} has a problem on its side. Try again later.`;
  return `${service} refused the request. Check the model and the request.`;
}
module.exports = { httpProblem };
