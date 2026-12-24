'use strict';

const { call, tableField, fieldsOf, sampleRecord } = require('../lib/common');

module.exports = {
  key: 'updated_record',
  noun: 'Record',
  display: { label: 'Updated Record', description: 'Triggers each time a record in a table you pick is changed.' },
  operation: {
    inputFields: [tableField],
    perform: (z, bundle) => call(z, bundle, 'GET', '/records', { table: bundle.inputData.table, event: 'changed' }),
    outputFields: [fieldsOf('output')],
    sample: { ...sampleRecord, id: `${sampleRecord.record_id}:2026-12-19T18:00:00.000Z`, updated_at: '2026-12-19T18:00:00.000Z' },
  },
};
