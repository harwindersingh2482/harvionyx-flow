// Single source of truth for the product identity shown to users.
// Internal identifiers (appId, helper binary names, HARVIONYX_* environment
// variables, the window.flow bridge) deliberately keep their earlier names so
// that upgrades and saved data keep working. See docs/REBRAND_NOTES.md.
const BRAND = Object.freeze({
  productName: 'Syllorbit',
  attribution: 'by Harvionyx',
  publisher: 'Harvionyx',
  website: 'https://harvionyx.com',
  tagline: 'Your voice, in motion.',
  pronunciation: 'Sil-or-bit',
  description: 'Dictate, write and control your computer with your voice.',
  // Names this product shipped under before 1.0.0.
  legacyProductName: 'Harvionyx Flow',
  legacyDataFolders: Object.freeze(['harvionyx-flow', 'Harvionyx Flow']),
  dataFolder: 'Syllorbit',
  backupExtension: 'syllorbit-backup',
});

module.exports = { BRAND };
