/**
 * Lets the in-app language choice decide the iOS layout direction.
 *
 * expo-localization's `supportsRTL` writes `ExpoLocalization_supportsRTL` to Info.plist, and on
 * every iOS launch its native module then calls `forceRTL(<device locale is RTL>)`. That overwrites
 * the `forceRTL` the app stores when the user picks Arabic or Persian in Account → Language, so the
 * layout stayed left-to-right on an English-language iPhone even after a restart.
 *
 * Without the key, React Native decides: `isRTL = forceRTL || (allowRTL && app language is RTL)`.
 * An Arabic- or Persian-language iPhone is RTL from the first launch (CFBundleLocalizations lists
 * ar/fa), and the in-app choice (src/i18n applyDirection → allowRTL/forceRTL) wins after a restart.
 * Android is unaffected: there the plugin only sets allowRTL and never resets forceRTL.
 */
const { withInfoPlist } = require('expo/config-plugins');

module.exports = function withInAppLayoutDirection(config) {
  return withInfoPlist(config, (cfg) => {
    delete cfg.modResults.ExpoLocalization_supportsRTL;
    delete cfg.modResults.ExpoLocalization_forcesRTL;
    return cfg;
  });
};
