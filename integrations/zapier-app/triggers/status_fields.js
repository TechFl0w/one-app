'use strict';

const { call } = require('../lib/common');

/** Hidden: feeds the Status field dropdown (status and choice fields of the picked table). */
module.exports = {
  key: 'status_fields',
  noun: 'Status field',
  display: { label: 'Status fields', description: 'Lists the status fields of a table.', hidden: true },
  operation: {
    perform: async (z, bundle) => {
      if (!bundle.inputData.table) return [];
      const fields = await call(z, bundle, 'GET', '/fields', { table: bundle.inputData.table, mode: 'status' });
      return fields.map((f) => ({ id: f.id, label: f.label }));
    },
    sample: { id: 'fld_status', label: 'Status' },
  },
};
