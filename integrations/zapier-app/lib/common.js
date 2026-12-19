'use strict';

/** The live app. A test copy (staging, a preview) puts its own address in the connection. */
const LIVE = 'https://app.tailorwaves.com';

const baseUrl = (bundle) => {
  const s = ((bundle.authData && bundle.authData.server) || '').trim().replace(/\/+$/, '');
  return s && /^https:\/\/[a-z0-9.-]+$/i.test(s) ? s : LIVE;
};

const api = (bundle, path) => `${baseUrl(bundle)}/api/zapier${path}`;

/** GET or send JSON; errors already carry Tailor Waves' own message (see afterResponse in index.js). */
async function call(z, bundle, method, path, params, body) {
  const res = await z.request({ method, url: api(bundle, path), params, ...(body ? { body } : {}) });
  return res.data;
}

/** The Table dropdown every generic step starts with. */
const tableField = {
  key: 'table',
  label: 'Table',
  required: true,
  dynamic: 'tables.id.label',
  altersDynamicFields: true,
  helpText: 'Which list in Tailor Waves: Enquiries, Bookings, Clients, Quotes, or any other.',
};

/** A table's fields, as Tailor Waves describes them for Zapier. */
const fieldsOf = (mode) => async (z, bundle) => {
  const table = bundle.inputData && bundle.inputData.table;
  if (!table) return [];
  return call(z, bundle, 'GET', '/fields', { table, mode });
};

/** Output fields for a fixed table (enquiries, bookings). */
const outputOf = (table) => async (z, bundle) => call(z, bundle, 'GET', '/fields', { table, mode: 'output' });

/** Everything a step filled in except our own settings, sent as the record's fields. */
const recordFields = (inputData, skip) => {
  const out = {};
  for (const [k, v] of Object.entries(inputData || {})) if (!skip.includes(k)) out[k] = v;
  return out;
};

const sampleRecord = {
  id: '6f1c2d6e-0000-4000-8000-000000000001',
  record_id: '6f1c2d6e-0000-4000-8000-000000000001',
  created_at: '2026-12-19T17:00:00.000Z',
  updated_at: '2026-12-19T17:00:00.000Z',
};

module.exports = { LIVE, baseUrl, api, call, tableField, fieldsOf, outputOf, recordFields, sampleRecord };
