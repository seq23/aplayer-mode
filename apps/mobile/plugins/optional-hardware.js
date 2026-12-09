// Camera and microphone are optional hardware (Play dropped 456 devices that lack one, Dec 2026).
// CAMERA and RECORD_AUDIO make Play assume the camera and microphone are required unless the manifest
// says otherwise, so every camera/microphone feature is declared android:required="false".
// Listed FIRST in app.json plugins: Expo runs manifest mods last-listed first, so this one runs last
// and also turns off any required feature another plugin added.
const { withAndroidManifest } = require('expo/config-plugins');
const { makeOptional } = require('./optional-hardware-core.js');

module.exports = (config) => withAndroidManifest(config, (c) => { c.modResults = makeOptional(c.modResults); return c; });
