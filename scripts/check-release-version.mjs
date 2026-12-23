// Checks that a release tag matches mobile/android/app/build.gradle before
// building and publishing an APK. The Android updater compares the release tag
// with the APK's versionName, so they must agree.
//   node scripts/check-release-version.mjs v1.2
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const gradlePath = path.join(root, 'mobile', 'android', 'app', 'build.gradle');
const gradle = readFileSync(gradlePath, 'utf8');
const versionName = gradle.match(/versionName\s+["']([^"']+)["']/)?.[1];
const versionCode = gradle.match(/versionCode\s+(\d+)/)?.[1];
if (!versionName || !versionCode) {
  throw new Error(`Could not read versionCode/versionName from ${gradlePath}.`);
}
const tag = process.argv[2]?.trim();
if (!tag) throw new Error('Usage: node scripts/check-release-version.mjs <tag>');
if (!/^v\d+(?:\.\d+){0,3}$/.test(tag)) {
  throw new Error(`Release tag "${tag}" must look like v1.2 or v1.2.0.`);
}
if (tag.slice(1) !== versionName) {
  throw new Error(
    `Release tag "${tag}" does not match versionName "${versionName}". ` +
      'Raise versionName (and versionCode) in mobile/android/app/build.gradle first.',
  );
}
if (Number(versionCode) <= 0) {
  throw new Error(`versionCode must be a positive integer, got "${versionCode}".`);
}
console.log(`Release ${tag} matches versionName ${versionName} (versionCode ${versionCode}).`);
