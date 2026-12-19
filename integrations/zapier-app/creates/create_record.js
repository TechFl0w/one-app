'use strict';

const { call, tableField, fieldsOf, recordFields, sampleRecord } = require('../lib/common');

module.exports = {
  key: 'create_record',
  noun: 'Record',
  display: { label: 'Create Record', description: 'Adds a record to a table you pick: a client, an enquiry, a job and so on.' },
  operation: {
    inputFields: [tableField, fieldsOf('create')],
    perform: (z, bundle) => call(z, bundle, 'POST', '/records', { table: bundle.inputData.table }, recordFields(bundle.inputData, ['table'])),
    outputFields: [fieldsOf('output')],
    sample: sampleRecord,
  },
};
