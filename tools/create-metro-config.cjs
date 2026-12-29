const { createRequire } = require("node:module");
const path = require("node:path");
const { withOxcReact } = require("./metro-oxc-react.cjs");

const monorepoRoot = path.resolve(__dirname, "..");

function createMetroConfig(projectRoot) {
  const projectRequire = createRequire(path.join(projectRoot, "package.json"));
  const { getDefaultConfig } = projectRequire("expo/metro-config");
  const { withTtsc } = projectRequire("@ttsc/metro");
  const config = getDefaultConfig(projectRoot);
  config.watchFolders = [monorepoRoot];
  config.resolver.nodeModulesPaths = [
    path.resolve(projectRoot, "node_modules"),
    path.resolve(monorepoRoot, "node_modules"),
  ];
  config.resolver.unstable_enablePackageExports = true;
  return withTtsc(withOxcReact(config));
}

module.exports = createMetroConfig;
