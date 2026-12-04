const { withAndroidManifest } = require("expo/config-plugins");

/**
 * Allows Android release/preview APKs to reach local/LAN HTTP API servers during testing.
 */
module.exports = function withAndroidCleartextTraffic(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    if (app) {
      app.$["android:usesCleartextTraffic"] = "true";
    }
    return cfg;
  });
};
