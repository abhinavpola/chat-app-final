"use strict";

const crypto = require("node:crypto");
const { createRequire } = require("node:module");
const path = require("node:path");
const { transformSync } = require("oxc-transform-react");
const oxcPkg = require("oxc-transform-react/package.json");

const UPSTREAM_ENV = "CHAT_OXC_UPSTREAM_TRANSFORMER";
const ELIGIBLE_EXT = /\.(?:tsx?|jsx?)$/;

let cachedUpstream = null;

function resolveUpstream(projectRoot) {
  if (cachedUpstream !== null) return cachedUpstream;
  const fromEnv = process.env[UPSTREAM_ENV];
  if (typeof fromEnv === "string" && fromEnv.length > 0) {
    cachedUpstream = require(fromEnv);
    return cachedUpstream;
  }
  const req = createRequire(path.join(projectRoot || process.cwd(), "package.json"));
  cachedUpstream = req("@expo/metro-config/build/babel-transformer");
  return cachedUpstream;
}

function shouldRunOxc(filename, options) {
  if (typeof filename !== "string" || filename.includes("node_modules")) return false;
  if (!ELIGIBLE_EXT.test(filename)) return false;
  const custom = options && options.customTransformOptions;
  if (custom && String(custom.reactCompiler) === "false") return false;
  if (custom && (custom.environment === "react-server" || custom.environment === "node")) {
    return false;
  }
  return Boolean(custom && String(custom.reactCompiler) === "true");
}

function transform(params) {
  const upstream = resolveUpstream(params.options && params.options.projectRoot);
  if (!shouldRunOxc(params.filename, params.options)) {
    return upstream.transform(params);
  }

  const isDev = Boolean(params.options && params.options.dev);
  const result = transformSync(params.filename, params.src, {
    reactCompiler: { target: "19" },
    jsx: isDev ? "preserve" : { runtime: "automatic" },
  });

  if (result.fatal) {
    const details = result.errors.map((e) => e.message).join("\n");
    throw new Error(`oxc-transform-react failed on ${params.filename}: ${details}`);
  }

  const nextOptions = {
    ...params.options,
    customTransformOptions: {
      ...(params.options && params.options.customTransformOptions),
      reactCompiler: "false",
    },
  };

  return upstream.transform({
    ...params,
    src: result.code,
    options: nextOptions,
  });
}

function getCacheKey(...args) {
  const upstream = resolveUpstream();
  const hash = crypto.createHash("sha256");
  hash.update(`metro-oxc-react:${oxcPkg.version}`);
  if (typeof upstream.getCacheKey === "function") {
    hash.update(String(upstream.getCacheKey(...args)));
  }
  return hash.digest("hex");
}

function withOxcReact(config) {
  const existing = config.transformer && config.transformer.babelTransformerPath;
  if (typeof existing === "string" && existing.length > 0 && existing !== __filename) {
    process.env[UPSTREAM_ENV] = existing;
  }
  return {
    ...config,
    transformer: {
      ...config.transformer,
      babelTransformerPath: __filename,
    },
  };
}

module.exports = { transform, getCacheKey, withOxcReact };
