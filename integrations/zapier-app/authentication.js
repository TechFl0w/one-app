'use strict';

const { api } = require('./lib/common');

module.exports = {
  type: 'custom',
  fields: [
    {
      key: 'api_key',
      label: 'Tailor Waves key',
      type: 'password',
      required: true,
      helpText: 'In Tailor Waves, open Settings › Integrations › Zapier and press **Make a Zapier key**. It starts with `one_`.',
    },
    {
      key: 'server',
      label: 'Tailor Waves address',
      type: 'string',
      required: false,
      helpText: 'Leave this empty. Only fill it in for a Tailor Waves test copy: the address shown on its Zapier page.',
    },
  ],
  connectionLabel: '{{bundle.inputData.business}}',
};

// The test request needs the address the person gave, so it's a function, not a fixed URL.
module.exports.test = async (z, bundle) => {
  const res = await z.request({ url: api(bundle, '/me') });
  return res.data;
};
