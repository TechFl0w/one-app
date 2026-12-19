'use strict';

const { call } = require('../lib/common');

/** Hidden: feeds the Table dropdown. */
module.exports = {
  key: 'tables',
  noun: 'Table',
  display: { label: 'Tables', description: 'Lists the tables of your business.', hidden: true },
  operation: {
    perform: (z, bundle) => call(z, bundle, 'GET', '/tables'),
    sample: { id: 'tbl_enquiry_inbox', label: 'Enquiries' },
  },
};
