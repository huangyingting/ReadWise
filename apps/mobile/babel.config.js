// A project-wide config (not .babelrc) so Babel also transforms the shared
// contract package that lives outside this app's directory.
module.exports = function (api) {
  api.cache(true);
  return {
    presets: ["babel-preset-expo"],
  };
};
