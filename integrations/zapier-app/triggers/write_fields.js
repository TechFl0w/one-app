'use strict';

const { call } = require('../lib/common');

/** Hidden: feeds the "Look in" dropdown of Find record (fields a record can be found by). */
module.exports = {
  key: 'write_fields',
  noun: 'Field',
  display: { label: 'Fields', description: 'Lists the fields of a table.', hidden: true },
  operation: {
    perform: async (z, bundle) => {
      if (!bundle.inputData.table) return [];
      const fields = await call(z, bundle, 'GET', '/fields', { table: bundle.inputData.table, mode: 'update' });
      return fields.map((f) => ({ id: f.key, label: f.label }));
    },
    sample: { id: 'fld_email', label: 'Email' },
  },
};
