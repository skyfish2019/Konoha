const assert = require('assert');
const { titleOf } = require('./title');
assert.strictEqual(titleOf('<head><title>\n Hello &amp; World </title>'), 'Hello & World');
assert.strictEqual(titleOf('<p>x</p>'), null);
assert.strictEqual(titleOf('<title> </title>'), null);
console.log('title ok');
