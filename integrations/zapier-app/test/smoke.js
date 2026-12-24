'use strict';

/**
 * Runs the app through Zapier's own runtime against a Tailor Waves server, the way Zapier would.
 * TW_KEY=one_… TW_SERVER=https://… [TW_WRITE=no] node test/smoke.js
 */
const zapier = require('zapier-platform-core');
const App = require('../index');

const appTester = zapier.createAppTester(App);
const authData = { api_key: process.env.TW_KEY, server: process.env.TW_SERVER || '' };
const bundle = (inputData = {}) => ({ authData, inputData });
const short = (x) => JSON.stringify(x).slice(0, 300);

async function main() {
  if (!authData.api_key) throw new Error('Set TW_KEY to a key from Settings › Integrations › Zapier.');
  const me = await appTester(App.authentication.test, bundle());
  console.log('connection', short(me));
  const tables = await appTester(App.triggers.tables.operation.perform, bundle());
  console.log('tables', tables.map((t) => t.label).join(', '));
  for (const key of ['new_enquiry', 'new_booking']) {
    try {
      const items = await appTester(App.triggers[key].operation.perform, bundle());
      console.log(key, items.length, items[0] ? short(items[0]) : '');
    } catch (e) {
      console.log(key, 'error:', e.message);
    }
  }
  const table = tables[0] && tables[0].id;
  const fields = await appTester(App.creates.create_record.operation.inputFields[1], bundle({ table }));
  console.log('create fields for', table, fields.map((f) => f.label).join(', '));
  if (process.env.TW_WRITE === 'no') return;
  const made = await appTester(App.creates.create_record.operation.perform, bundle({ table: '@enquiries', 'Name': 'Zapier Test', 'Email': 'zapier.test@example.com', 'Message': 'Made by the Zapier smoke test.' }));
  console.log('created', short(made));
  const found = await appTester(App.searches.find_record.operation.perform, bundle({ table: '@enquiries', field: 'fld_eq_email', value: 'ZAPIER.TEST@example.com' }));
  console.log('found', found.length);
  const changed = await appTester(App.creates.update_record.operation.perform, bundle({ table: '@enquiries', record_id: made.record_id, fld_eq_status: 'opt_eq_replied' }));
  console.log('updated', short(changed));
  const status = await appTester(App.triggers.record_status.operation.perform, bundle({ table: '@enquiries', field: 'fld_eq_status', option: 'opt_eq_replied' }));
  console.log('status trigger', status.length);
}

main().catch((e) => {
  console.error('failed:', e.message);
  process.exit(1);
});
