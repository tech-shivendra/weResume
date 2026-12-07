import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isSafeApiUrlForRuntime, normalizeApiBaseUrl, resolveApiTimeoutMs } from "./apiUrlSafety";

const mobileRoot = path.resolve(__dirname, "../..");

function readMobileFile(relPath: string): string {
  return fs.readFileSync(path.join(mobileRoot, relPath), "utf8");
}

describe("Phase 5 Stage 2 — Android Production Build & Signing Hardening", () => {
  it("enforces Render HTTPS production URL across preview, production-apk, and production profiles without localhost or LAN IPs", () => {
    const easJson = JSON.parse(readMobileFile("eas.json")) as {
      build: Record<
        string,
        {
          distribution?: string;
          developmentClient?: boolean;
          android?: { buildType?: string };
          env?: Record<string, string>;
        }
      >;
    };

    const releaseProfiles = ["preview", "production-apk", "production"] as const;
    for (const profile of releaseProfiles) {
      const cfg = easJson.build[profile];
      expect(cfg, `Missing EAS profile ${profile}`).toBeDefined();
      if (!cfg) continue;
      expect(cfg.developmentClient).not.toBe(true);
      expect(cfg.env?.EXPO_PUBLIC_API_URL).toBe("https://weresume-api-us.onrender.com/api/v1");
      expect(cfg.env?.EXPO_PUBLIC_API_URL).not.toMatch(/localhost|127\.0\.0\.1|10\.0\.2\.2|172\.|192\.168\./);
      expect(cfg.env?.EXPO_PUBLIC_SUPABASE_URL).toMatch(/^https:\/\/.+\.supabase\.co$/);
      expect(cfg.env?.EXPO_PUBLIC_SUPABASE_ANON_KEY).toBeTruthy();
      expect(JSON.stringify(cfg)).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY|GEMINI_API_KEY|GITHUB_CLIENT_SECRET|LINKEDIN_CLIENT_SECRET|CREDENTIALS_ENCRYPTION_KEY/);
    }

    const productionApk = easJson.build["production-apk"];
    const productionProfile = easJson.build.production;
    expect(productionApk?.android?.buildType).toBe("apk");
    expect(productionApk?.distribution).toBe("internal");
    expect(productionApk?.env?.NODE_ENV).toBe("production");
    expect(productionProfile?.android?.buildType).toBe("app-bundle");
  });

  it("validates app.json identity, version, deep link scheme, icons, and plugins without embedded secrets", () => {
    const rawAppJson = readMobileFile("app.json");
    const appJson = JSON.parse(rawAppJson) as {
      expo: {
        name: string;
        version: string;
        scheme: string;
        android: { package: string; versionCode: number; blockedPermissions?: string[] };
        plugins: string[];
      };
    };

    expect(appJson.expo.name).toBe("weResume");
    expect(appJson.expo.version).toBe("2.0.0");
    expect(appJson.expo.scheme).toBe("weresume");
    expect(appJson.expo.android.package).toBe("com.nova.careerintelligence");
    expect(appJson.expo.android.versionCode).toBe(2);
    expect(appJson.expo.android.blockedPermissions).toContain("android.permission.SYSTEM_ALERT_WINDOW");
    expect(appJson.expo.plugins).toContain("./plugins/withAndroidCleartextTraffic.js");
    expect(appJson.expo.plugins).toContain("./plugins/withReleaseKeystoreConfig.js");
    expect(appJson.expo.plugins).toContain("./plugins/withProductionGradleConfig.js");
    expect(rawAppJson).not.toMatch(/SERVICE_ROLE|GEMINI_API_KEY|CLIENT_SECRET|KEY_PASSWORD|STORE_PASSWORD/);
  });

  it("prevents release builds from falling back to debug.keystore while preserving debug signing", () => {
    const pluginSource = readMobileFile("plugins/withReleaseKeystoreConfig.js");
    expect(pluginSource).toContain("signingConfig signingConfigs.release");
    expect(pluginSource).not.toContain("signingConfigs.release.storeFile ? signingConfigs.release : signingConfigs.debug");
    expect(pluginSource).toContain("WERESUME_UPLOAD_STORE_FILE");
    expect(pluginSource).toContain("WERESUME_UPLOAD_STORE_PASSWORD");
    expect(pluginSource).toContain("WERESUME_UPLOAD_KEY_ALIAS");
    expect(pluginSource).toContain("WERESUME_UPLOAD_KEY_PASSWORD");
    expect(pluginSource).toContain("gradle.taskGraph.whenReady");

    const buildGradlePath = path.join(mobileRoot, "android/app/build.gradle");
    if (fs.existsSync(buildGradlePath)) {
      const gradle = fs.readFileSync(buildGradlePath, "utf8");
      expect(gradle).toContain("signingConfig signingConfigs.release");
      expect(gradle).toContain("signingConfig signingConfigs.debug");
      expect(gradle).not.toContain("signingConfigs.release.storeFile ? signingConfigs.release : signingConfigs.debug");
      expect(gradle).toContain("gradle.taskGraph.whenReady");
    }
  });

  it("disables cleartext HTTP traffic and dev-client network inspector for production builds", () => {
    const cleartextPlugin = readMobileFile("plugins/withAndroidCleartextTraffic.js");
    expect(cleartextPlugin).toContain('android:usesCleartextTraffic');
    expect(cleartextPlugin).toContain('allowCleartext ? "true" : "false"');

    const gradlePropsPlugin = readMobileFile("plugins/withProductionGradleConfig.js");
    expect(gradlePropsPlugin).toContain("EX_DEV_CLIENT_NETWORK_INSPECTOR");
    expect(gradlePropsPlugin).toContain('"false"');

    const manifestPath = path.join(mobileRoot, "android/app/src/main/AndroidManifest.xml");
    if (fs.existsSync(manifestPath)) {
      const manifest = fs.readFileSync(manifestPath, "utf8");
      expect(manifest).toContain('android:usesCleartextTraffic="false"');
      expect(manifest).toContain('<data android:scheme="weresume"/>');
    }

    const gradlePropsPath = path.join(mobileRoot, "android/gradle.properties");
    if (fs.existsSync(gradlePropsPath)) {
      const props = fs.readFileSync(gradlePropsPath, "utf8");
      expect(props).toContain("EX_DEV_CLIENT_NETWORK_INSPECTOR=false");
      expect(props).toContain("hermesEnabled=true");
      expect(props).toContain("newArchEnabled=true");
      expect(props).toContain("android.enableMinifyInReleaseBuilds=true");
    }
  });

  it("rejects insecure HTTP, localhost, and LAN IPs in production API URL validation and removes LAN hints from UI modal", () => {
    expect(isSafeApiUrlForRuntime("https://weresume-api-us.onrender.com/api/v1", false)).toBe(true);
    expect(isSafeApiUrlForRuntime("http://weresume-api-us.onrender.com/api/v1", false)).toBe(false);
    expect(isSafeApiUrlForRuntime("http://localhost:4000", false)).toBe(false);
    expect(isSafeApiUrlForRuntime("http://172.17.0.247:4000", false)).toBe(false);
    expect(isSafeApiUrlForRuntime("http://192.168.1.10:4000", false)).toBe(false);
    expect(isSafeApiUrlForRuntime("https://localhost:4000", false)).toBe(false);
    expect(isSafeApiUrlForRuntime("http://localhost:4000", true)).toBe(true);
    expect(normalizeApiBaseUrl("https://weresume-api-us.onrender.com/")).toBe(
      "https://weresume-api-us.onrender.com/api/v1",
    );
    expect(resolveApiTimeoutMs("https://weresume-api-us.onrender.com/api/v1", 2500)).toBe(75_000);
    expect(resolveApiTimeoutMs("http://localhost:4000/api/v1", 2500)).toBe(2500);

    const modalSrc = readMobileFile("src/components/ApiServerModal.tsx");
    expect(modalSrc).not.toContain("172.17.0.247");
    expect(modalSrc).toContain("Production builds require an https:// API server URL.");
  });
});
