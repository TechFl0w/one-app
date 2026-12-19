'use strict';

const authentication = require('./authentication');
const triggers = [
  require('./triggers/new_enquiry'),
  require('./triggers/new_booking'),
  require('./triggers/record_status'),
  require('./triggers/new_record'),
  require('./triggers/updated_record'),
  require('./triggers/tables'),
  require('./triggers/status_fields'),
  require('./triggers/status_options'),
  require('./triggers/write_fields'),
];
const creates = [require('./creates/create_record'), require('./creates/update_record')];
const searches = [require('./searches/find_record')];

const byKey = (list) => Object.fromEntries(list.map((x) => [x.key, x]));

/** Every request carries the business's key. */
const addKey = (request, z, bundle) => {
  request.headers = request.headers || {};
  if (bundle.authData && bundle.authData.api_key) request.headers.Authorization = `Bearer ${bundle.authData.api_key.trim()}`;
  request.headers.Accept = 'application/json';
  return request;
};

/** Tailor Waves explains every refusal in `message`: show that, not a status code. */
const explain = (response, z) => {
  if (response.status < 400) return response;
  let message = '';
  try {
    message = (response.data && response.data.message) || JSON.parse(response.content).message || '';
  } catch (e) {
    message = '';
  }
  message = message || `Tailor Waves answered ${response.status}.`;
  if (response.status === 401) throw new z.errors.Error(message, 'AuthenticationError', 401);
  if (response.status === 429) throw new z.errors.ThrottledError(message, 60);
  throw new z.errors.Error(message, 'TailorWavesError', response.status);
};

module.exports = {
  version: require('./package.json').version,
  platformVersion: require('zapier-platform-core').version,
  authentication,
  beforeRequest: [addKey],
  afterResponse: [explain],
  triggers: byKey(triggers),
  creates: byKey(creates),
  searches: byKey(searches),
};
