import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const rulesText = fs.readFileSync(rulesPath, 'utf-8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf-8'));

test('Firestore Rules: enforces default-deny catch-all, email_verified, and Eight Pillars invariants', () => {
  assert.match(rulesText, /rules_version\s*=\s*'2';/);
  assert.match(rulesText, /match\s*\/\{document=\*\*\}\s*\{\s*allow read, write:\s*if false;/);
  assert.match(rulesText, /request\.auth\.token\.email_verified\s*==\s*true/);
  assert.match(rulesText, /function isValidId\(id\)/);
  assert.match(rulesText, /function isValidInspectionRecord\(data\)/);
  assert.match(rulesText, /incoming\(\)\.ownerId\s*==\s*request\.auth\.uid/);
  assert.match(rulesText, /incoming\(\)\.createdAt\s*==\s*request\.time/);
  assert.match(rulesText, /incoming\(\)\.updatedAt\s*==\s*request\.time/);
  assert.match(rulesText, /incoming\(\)\.ownerId\s*==\s*existing\(\)\.ownerId/);
  assert.match(rulesText, /incoming\(\)\.createdAt\s*==\s*existing\(\)\.createdAt/);
  assert.match(rulesText, /affectedKeys\(\)\.hasOnly/);
  assert.match(rulesText, /match\s+\/admins\/\{adminUid\}[\s\S]*allow create, update, delete:\s*if false;/);
});

test('Firestore Blueprint: matches all collections secured in firestore.rules', () => {
  const collectionPaths = Object.keys(blueprint.firestore);
  assert.ok(collectionPaths.includes('/inspection_records/{recordId}'));
  assert.ok(collectionPaths.includes('/admins/{adminUid}'));
  assert.ok(collectionPaths.includes('/settings/{settingId}'));
  assert.ok(collectionPaths.includes('/raw_materials/{materialId}'));
  assert.ok(collectionPaths.includes('/inventory_periods/{monthId}'));

  const schemaProps = blueprint.entities.InspectionRecord.properties;
  assert.equal(schemaProps.observaciones.maxLength, 500);
  assert.equal(schemaProps.barco.maxLength, 100);
  assert.ok(rulesText.includes(`data.observaciones.size() <= ${schemaProps.observaciones.maxLength}`));
  assert.ok(rulesText.includes(`data.barco.size() <= ${schemaProps.barco.maxLength}`));
  assert.match(rulesText, /match\s+\/raw_materials\/\{materialId\}[\s\S]*allow get, list:\s*if isAdmin\(\);/);
  assert.match(rulesText, /match\s+\/inventory_periods\/\{monthId\}[\s\S]*allow get, list:\s*if isAdmin\(\);/);
});
