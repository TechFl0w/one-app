'use strict';

const { call, tableField, fieldsOf, recordFields, sampleRecord } = require('../lib/common');

module.exports = {
  key: 'update_record',
  noun: 'Record',
  display: { label: 'Update Record', description: 'Changes the fields you fill in on a record. Fields left empty stay as they are.' },
  operation: {
    inputFields: [
      tableField,
      { key: 'record_id', label: 'Record ID', required: true, helpText: 'The record’s Tailor Waves ID, from a trigger or a Find Record step.' },
      fieldsOf('update'),
    ],
    perform: (z, bundle) =>
      call(z, bundle, 'PATCH', `/records/${encodeURIComponent(bundle.inputData.record_id)}`, { table: bundle.inputData.table }, recordFields(bundle.inputData, ['table', 'record_id'])),
    outputFields: [fieldsOf('output')],
    sample: sampleRecord,
  },
};
