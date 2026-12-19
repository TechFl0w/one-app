'use strict';

const { call, tableField, fieldsOf, sampleRecord } = require('../lib/common');

module.exports = {
  key: 'find_record',
  noun: 'Record',
  display: { label: 'Find Record', description: 'Finds a record by one of its fields, like a client by email.' },
  operation: {
    inputFields: [
      tableField,
      { key: 'field', label: 'Look in', required: true, dynamic: 'write_fields.id.label', helpText: 'The field to match, like Email.' },
      { key: 'value', label: 'Value', required: true },
    ],
    perform: (z, bundle) => call(z, bundle, 'GET', '/search', { table: bundle.inputData.table, field: bundle.inputData.field, value: bundle.inputData.value }),
    outputFields: [fieldsOf('output')],
    sample: sampleRecord,
  },
};
