const { withAndroidManifest } = require("expo/config-plugins");

/**
 * Disables cleartext HTTP in production release manifests unless
 * WERESUME_ALLOW_CLEARTEXT_HTTP="true" is explicitly set for local LAN debugging.
 */
module.exports = function withAndroidCleartextTraffic(config) {
  const allowCleartext = process.env.WERESUME_ALLOW_CLEARTEXT_HTTP === "true";
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    if (app) {
      app.$["android:usesCleartextTraffic"] = allowCleartext ? "true" : "false";
    }
    return cfg;
  });
};
