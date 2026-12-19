'use strict';

const { call, outputOf, sampleRecord } = require('../lib/common');

module.exports = {
  key: 'new_enquiry',
  noun: 'Enquiry',
  display: {
    label: 'New Enquiry',
    description: 'Triggers when a website form, quote request or contact message comes in.',
  },
  operation: {
    perform: (z, bundle) => call(z, bundle, 'GET', '/records', { table: '@enquiries', event: 'new' }),
    outputFields: [outputOf('@enquiries')],
    sample: { ...sampleRecord, fld_eq_name: 'Kim Lee', fld_eq_email: 'kim@example.com', fld_eq_message: 'Do you have time next week?', fld_eq_status: 'New' },
  },
};
