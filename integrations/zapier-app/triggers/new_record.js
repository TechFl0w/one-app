'use strict';

const { call, tableField, fieldsOf, sampleRecord } = require('../lib/common');

module.exports = {
  key: 'new_record',
  noun: 'Record',
  display: { label: 'New Record', description: 'Triggers when a record is added to a table you pick (clients, quotes, jobs and so on).' },
  operation: {
    inputFields: [tableField],
    perform: (z, bundle) => call(z, bundle, 'GET', '/records', { table: bundle.inputData.table, event: 'new' }),
    outputFields: [fieldsOf('output')],
    sample: sampleRecord,
  },
};
