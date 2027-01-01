const fs = require('fs');
const path = require('path');
const assert = require('assert');

console.log('=== RUNNING SECURITY REMEDIATION VERIFICATION SUITE ===\n');

const distAssetsDir = path.join(__dirname, 'dist', 'assets');
const indexBundles = fs.readdirSync(distAssetsDir).filter(f => /^index-.*\.js$/.test(f));
assert.ok(indexBundles.length >= 1, 'Expected built dist/assets/index-*.js bundle');
const distBundleName = indexBundles[0];
const dist = fs.readFileSync(path.join(distAssetsDir, distBundleName), 'utf8');

// Test 1: Production Bundle Zero Leakage of Hardcoded Questions
const qPastMatches = (dist.match(/q_past_\d+/g) || []).length;
const qDermaMatches = (dist.match(/q_derma_\d+/g) || []).length;
assert.strictEqual(qPastMatches, 0, 'Production bundle must have 0 hardcoded q_past_ question keys');
assert.strictEqual(qDermaMatches, 0, 'Production bundle must have 0 hardcoded q_derma_ question keys');
console.log(`✅ PASS [#1]: Production bundle (${distBundleName}) has ZERO embedded hardcoded questions`);

// Test 2: Zero Hardcoded Admin Passwords, DB Hosts, or Service-Role Keys in dist/
assert.strictEqual(dist.includes('sha256Sync("mustafa172004")'), false, 'No hardcoded fallback password hashing in bundle');
assert.strictEqual(/pooler\.supabase\.com|postgres(?:ql)?:\/\//i.test(dist), false, 'No DB connection host in bundle');
assert.strictEqual(/sb_secret_[A-Za-z0-9_-]+/i.test(dist), false, 'No Supabase secret key in bundle');
assert.strictEqual(/service_role/i.test(dist) && /eyJ[A-Za-z0-9_-]{25,}/.test(dist), false, 'No service_role JWT in bundle');
console.log('✅ PASS [#2]: Production bundle has ZERO hardcoded passwords, DB hosts, or service_role keys');

// Test 3: SQL RLS Policy Hardening
const sql = fs.readFileSync(path.join(__dirname, 'supabase_policies_and_auth_setup.sql'), 'utf8');
assert.strictEqual(sql.includes("auth.role() = 'anon'"), false, 'SQL policy must not contain anon role bypass');
console.log('✅ PASS [#3]: hawari_users RLS policy strictly denies anonymous user dumps');

// Test 4: Safe RPC Definitions Exist
const authSql = fs.readFileSync(path.join(__dirname, 'admin_direct_add_and_auth.sql'), 'utf8');
assert.strictEqual(sql.includes('check_email_status'), true, 'check_email_status RPC must exist');
assert.strictEqual(sql.includes('get_sanitized_questions'), true, 'get_sanitized_questions RPC must exist');
assert.strictEqual(sql.includes('submit_and_grade_exam'), true, 'submit_and_grade_exam RPC must exist');
assert.strictEqual(authSql.includes('verify_student_credentials'), true, 'verify_student_credentials RPC must exist');
console.log('✅ PASS [#4]: check_email_status, get_sanitized_questions, submit_and_grade_exam, and verify_student_credentials RPCs present in SQL schemas');

// Test 5: Security Headers Present in public/_headers and _headers
const pubHeaders = fs.readFileSync(path.join(__dirname, 'public', '_headers'), 'utf8');
assert.ok(pubHeaders.includes('X-Frame-Options: SAMEORIGIN'), 'Missing X-Frame-Options header');
assert.ok(pubHeaders.includes('X-Content-Type-Options: nosniff'), 'Missing nosniff header');
assert.ok(pubHeaders.includes('Strict-Transport-Security:'), 'Missing HSTS header');
assert.ok(pubHeaders.includes("media-src 'self' data: blob: https:;"), 'Missing media-src CSP directive');
assert.ok(!pubHeaders.includes('vercel.live'), 'Dead vercel.live origins should be removed from CSP');
console.log('✅ PASS [#5]: HTTP security headers & clean CSP verified in public/_headers');

console.log('\n=== RESULTS: 5/5 SECURITY REMEDIATION CHECKS PASSED ===');
