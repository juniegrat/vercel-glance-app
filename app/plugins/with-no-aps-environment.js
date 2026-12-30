const { withEntitlementsPlist } = require('expo/config-plugins');

/**
 * Strips `aps-environment` from the app target's entitlements.
 *
 * expo-notifications adds it unconditionally, and Apple rejects the Push
 * Notifications capability on free personal teams — provisioning then fails
 * before anything compiles, so a device build is impossible with the key
 * present. It was removed by hand from the checked-in entitlements for exactly
 * this reason; regenerating the project put it straight back, which is what
 * made `npx expo prebuild` unusable here.
 *
 * Push alerts via the Cloudflare Worker do not function without this
 * entitlement. Delete this plugin once the account is on the paid Developer
 * Program — that is the whole fix, nothing else needs changing.
 *
 * Must stay LAST in the plugins array so it runs after the entitlement is added.
 */
module.exports = function withNoApsEnvironment(config) {
  return withEntitlementsPlist(config, (cfg) => {
    delete cfg.modResults['aps-environment'];
    return cfg;
  });
};
