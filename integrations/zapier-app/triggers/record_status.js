'use strict';

const { call, tableField, fieldsOf, sampleRecord } = require('../lib/common');

module.exports = {
  key: 'record_status',
  noun: 'Record',
  display: {
    label: 'Record Reaches a Status',
    description: 'Triggers when a record gets the status you pick, like a quote marked Accepted or an invoice marked Paid.',
  },
  operation: {
    inputFields: [
      tableField,
      { key: 'field', label: 'Status field', required: true, dynamic: 'status_fields.id.label', altersDynamicFields: true },
      { key: 'option', label: 'Status', required: true, dynamic: 'status_options.id.label' },
    ],
    perform: (z, bundle) =>
      call(z, bundle, 'GET', '/records', { table: bundle.inputData.table, event: 'status', field: bundle.inputData.field, option: bundle.inputData.option }),
    outputFields: [fieldsOf('output')],
    sample: { ...sampleRecord, id: `${sampleRecord.record_id}:fld_status:opt_accepted`, fld_status: 'Accepted' },
  },
};
