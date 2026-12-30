/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: 'widget',
  name: 'VercelGlanceWidget',
  displayName: 'Vercel Glance Widget',
  // Leading dot appends to the app's bundle identifier, so this stays correct
  // if the app is ever rebranded or re-registered under another id.
  bundleIdentifier: '.widget',
  // WidgetKit's containerBackground and the accessory families the widget
  // declares are iOS 17 APIs; the app itself still targets 16.4.
  deploymentTarget: '17.0',
  frameworks: ['SwiftUI', 'WidgetKit'],
  entitlements: {
    // Both entitlements must stay byte-identical to the app target's, or the
    // extension reads an empty App Group / Keychain and reports a signed-in
    // user as signed out. Mirroring app.json rather than restating the values
    // is what keeps them identical.
    'com.apple.security.application-groups':
      config.ios.entitlements['com.apple.security.application-groups'],
    'keychain-access-groups': config.ios.entitlements['keychain-access-groups'],
  },
});
