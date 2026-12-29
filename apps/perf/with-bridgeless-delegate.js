const { withAppDelegate } = require("expo/config-plugins");

// Expo 58 still generates the legacy bridge override removed by RN 0.89.
module.exports = (config) =>
  withAppDelegate(config, (config) => {
    config.modResults.contents = config.modResults.contents.replace(
      / {2}override func sourceURL\(for bridge: RCTBridge\) -> URL\? \{[^}]*\}\n\n/,
      "",
    );
    return config;
  });
