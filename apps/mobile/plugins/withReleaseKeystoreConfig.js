const { withAppBuildGradle } = require("expo/config-plugins");

const RELEASE_SIGNING_GUARD = `
// Fail loudly if any release build task runs without production upload keystore credentials.
gradle.taskGraph.whenReady { taskGraph ->
    def hasReleaseTask = taskGraph.allTasks.any { task ->
        task.project == project && task.name.toLowerCase().contains("release")
    }
    if (hasReleaseTask) {
        def requiredVars = [
            "WERESUME_UPLOAD_STORE_FILE",
            "WERESUME_UPLOAD_STORE_PASSWORD",
            "WERESUME_UPLOAD_KEY_ALIAS",
            "WERESUME_UPLOAD_KEY_PASSWORD"
        ]
        def missing = requiredVars.findAll { key ->
            def val = System.getenv(key) ?: findProperty(key)
            return !val || val.toString().trim().isEmpty()
        }
        if (!missing.isEmpty()) {
            throw new GradleException(
                "Release signing credentials are missing: " + missing.join(", ") +
                ". Set all four WERESUME_UPLOAD_* environment variables or Gradle properties. " +
                "Release builds must not fall back to debug.keystore."
            )
        }
        def storePath = (System.getenv("WERESUME_UPLOAD_STORE_FILE") ?: findProperty("WERESUME_UPLOAD_STORE_FILE")).toString().trim()
        if (!file(storePath).exists()) {
            throw new GradleException(
                "WERESUME_UPLOAD_STORE_FILE does not point to an existing keystore file. " +
                "Release builds require a valid production keystore."
            )
        }
    }
}`;

/**
 * Configures Android release signing from external environment variables
 * (WERESUME_UPLOAD_STORE_FILE, WERESUME_UPLOAD_STORE_PASSWORD,
 * WERESUME_UPLOAD_KEY_ALIAS, WERESUME_UPLOAD_KEY_PASSWORD) without embedding credentials,
 * and ensures release builds never silently fall back to debug.keystore.
 */
module.exports = function withReleaseKeystoreConfig(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== "groovy") return cfg;
    let contents = cfg.modResults.contents;

    if (!contents.includes("WERESUME_UPLOAD_STORE_FILE")) {
      const releaseBlock = `
        release {
            def storePath = System.getenv("WERESUME_UPLOAD_STORE_FILE") ?: findProperty("WERESUME_UPLOAD_STORE_FILE")
            def storePass = System.getenv("WERESUME_UPLOAD_STORE_PASSWORD") ?: findProperty("WERESUME_UPLOAD_STORE_PASSWORD")
            def aliasName = System.getenv("WERESUME_UPLOAD_KEY_ALIAS") ?: findProperty("WERESUME_UPLOAD_KEY_ALIAS")
            def keyPass = System.getenv("WERESUME_UPLOAD_KEY_PASSWORD") ?: findProperty("WERESUME_UPLOAD_KEY_PASSWORD")
            if (storePath && storePass && aliasName && keyPass) {
                storeFile file(storePath)
                storePassword storePass
                keyAlias aliasName
                keyPassword keyPass
            }
        }`;

      contents = contents.replace(
        /signingConfigs\s*\{\s*debug\s*\{[\s\S]*?\}\s*\}/,
        (match) => match.slice(0, -1) + releaseBlock + "\n    }",
      );
    }

    // Never allow release buildType to fall back to signingConfigs.debug
    contents = contents.replace(
      /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.release\.storeFile\s*\?\s*signingConfigs\.release\s*:\s*signingConfigs\.debug/,
      `$1signingConfig signingConfigs.release`,
    );
    contents = contents.replace(
      /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/,
      `$1signingConfig signingConfigs.release`,
    );

    if (!contents.includes("gradle.taskGraph.whenReady")) {
      contents = `${contents.trimEnd()}\n${RELEASE_SIGNING_GUARD}\n`;
    }

    cfg.modResults.contents = contents;
    return cfg;
  });
};
