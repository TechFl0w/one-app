'use strict';

const { call, outputOf, sampleRecord } = require('../lib/common');

module.exports = {
  key: 'new_booking',
  noun: 'Booking',
  display: {
    label: 'New Booking',
    description: 'Triggers when a booking is made, online or in Tailor Waves.',
  },
  operation: {
    perform: (z, bundle) => call(z, bundle, 'GET', '/records', { table: '@bookings', event: 'new' }),
    outputFields: [outputOf('@bookings')],
    sample: { ...sampleRecord, fld_client__name: 'Kim Lee', fld_status: 'Booked' },
  },
};
