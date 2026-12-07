const { withGradleProperties } = require("expo/config-plugins");

/**
 * Ensures development-only dev-client network inspector flags stay disabled in
 * generated Android Gradle properties for release cleanliness.
 */
module.exports = function withProductionGradleConfig(config) {
  return withGradleProperties(config, (cfg) => {
    const props = cfg.modResults;
    const idx = props.findIndex(
      (item) => item.type === "property" && item.key === "EX_DEV_CLIENT_NETWORK_INSPECTOR",
    );
    if (idx >= 0) {
      props[idx].value = "false";
    } else {
      props.push({
        type: "property",
        key: "EX_DEV_CLIENT_NETWORK_INSPECTOR",
        value: "false",
      });
    }
    return cfg;
  });
};
