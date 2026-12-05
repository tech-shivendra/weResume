const { withAppBuildGradle } = require("expo/config-plugins");

/**
 * Configures Android release signing from external environment variables
 * (WERESUME_UPLOAD_STORE_FILE, WERESUME_UPLOAD_STORE_PASSWORD,
 * WERESUME_UPLOAD_KEY_ALIAS, WERESUME_UPLOAD_KEY_PASSWORD) without embedding credentials.
 */
module.exports = function withReleaseKeystoreConfig(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== "groovy") return cfg;
    let contents = cfg.modResults.contents;
    if (contents.includes("WERESUME_UPLOAD_STORE_FILE")) return cfg;

    const releaseBlock = `
        release {
            def storePath = System.getenv("WERESUME_UPLOAD_STORE_FILE") ?: findProperty("WERESUME_UPLOAD_STORE_FILE")
            if (storePath) {
                storeFile file(storePath)
                storePassword System.getenv("WERESUME_UPLOAD_STORE_PASSWORD") ?: findProperty("WERESUME_UPLOAD_STORE_PASSWORD")
                keyAlias System.getenv("WERESUME_UPLOAD_KEY_ALIAS") ?: findProperty("WERESUME_UPLOAD_KEY_ALIAS")
                keyPassword System.getenv("WERESUME_UPLOAD_KEY_PASSWORD") ?: findProperty("WERESUME_UPLOAD_KEY_PASSWORD")
            }
        }`;

    contents = contents.replace(
      /signingConfigs\s*\{\s*debug\s*\{[\s\S]*?\}\s*\}/,
      (match) => match.slice(0, -1) + releaseBlock + "\n    }",
    );

    contents = contents.replace(
      /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/,
      `$1signingConfig signingConfigs.release.storeFile ? signingConfigs.release : signingConfigs.debug`,
    );

    cfg.modResults.contents = contents;
    return cfg;
  });
};
