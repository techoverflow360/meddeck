"use strict";

module.exports = function looseEnvify(environment) {
  const values = environment || process.env;
  return function replaceEnvironment(source) {
    return String(source).replace(/process\.env\.([A-Za-z_][A-Za-z0-9_]*)/g, (match, name) => (
      Object.prototype.hasOwnProperty.call(values, name) ? JSON.stringify(values[name]) : match
    ));
  };
};
