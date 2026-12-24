'use strict';

const { call } = require('../lib/common');

/** Hidden: feeds the Status dropdown (the choices of the picked status field). */
module.exports = {
  key: 'status_options',
  noun: 'Status',
  display: { label: 'Statuses', description: 'Lists the choices of a status field.', hidden: true },
  operation: {
    perform: async (z, bundle) => {
      if (!bundle.inputData.table || !bundle.inputData.field) return [];
      const fields = await call(z, bundle, 'GET', '/fields', { table: bundle.inputData.table, mode: 'status' });
      const field = fields.find((f) => f.id === bundle.inputData.field);
      return field ? field.options.map((o) => ({ id: o.id, label: o.label })) : [];
    },
    sample: { id: 'opt_accepted', label: 'Accepted' },
  },
};
