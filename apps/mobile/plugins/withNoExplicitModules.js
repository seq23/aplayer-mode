// Xcode 26's explicit-module dependency scan cannot find WebRTC/WebRTC.h from @livekit/react-native's header
// (preview run 47514092262, 5 Dec 2026: "could not build module 'livekit_react_native'"). Turning explicit modules
// off for the app and every pod restores the implicit-module build the WebRTC pod expects.
const { withXcodeProject, withPodfile } = require("expo/config-plugins");

const MARK = "# withNoExplicitModules";

module.exports = function withNoExplicitModules(config) {
  config = withXcodeProject(config, (c) => {
    const configs = c.modResults.pbxXCBuildConfigurationSection();
    for (const key of Object.keys(configs)) {
      const bs = configs[key] && configs[key].buildSettings;
      if (!bs) continue;
      bs.CLANG_ENABLE_EXPLICIT_MODULES = "NO";
      bs.SWIFT_ENABLE_EXPLICIT_MODULES = "NO";
    }
    return c;
  });
  return withPodfile(config, (c) => {
    if (c.modResults.contents.includes(MARK)) return c;
    c.modResults.contents = c.modResults.contents.replace(
      /post_install do \|installer\|/,
      `post_install do |installer|\n    ${MARK}\n    installer.pods_project.targets.each do |t|\n      t.build_configurations.each do |bc|\n        bc.build_settings['CLANG_ENABLE_EXPLICIT_MODULES'] = 'NO'\n        bc.build_settings['SWIFT_ENABLE_EXPLICIT_MODULES'] = 'NO'\n      end\n    end`
    );
    return c;
  });
};
