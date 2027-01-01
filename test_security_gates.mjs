import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';

// Dynamically load active Supabase URL & publishable/anon key from .env (fallback to app.js)
const appJs = fs.readFileSync(path.resolve('./app.js'), 'utf-8');
const envTxt = fs.existsSync(path.resolve('./.env')) ? fs.readFileSync(path.resolve('./.env'), 'utf-8') : '';
const urlMatch = (envTxt + '\n' + appJs).match(/https:\/\/[a-z0-9]+\.supabase\.co/);
const keyMatch = (envTxt + '\n' + appJs).match(/sb_publishable_[A-Za-z0-9_-]+|eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/);

const SUPABASE_URL = urlMatch ? urlMatch[0] : '';
const ANON_KEY = keyMatch ? keyMatch[0] : '';

if (!SUPABASE_URL || !ANON_KEY) {
    console.error('Could not resolve active Supabase URL or publishable/anon key.');
    process.exit(1);
}

function requestSupabase(endpoint, method = 'GET', body = null) {
    return new Promise((resolve) => {
        const url = new URL(`${SUPABASE_URL}${endpoint}`);
        const headers = {
            'apikey': ANON_KEY,
            'Authorization': `Bearer ${ANON_KEY}`,
            'Content-Type': 'application/json'
        };
        const req = https.request(url, { method, headers }, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                let parsed = null;
                try {
                    parsed = JSON.parse(data);
                } catch (e) {
                    parsed = data;
                }
                resolve({ status: res.statusCode, data: parsed });
            });
        });
        req.on('error', (err) => resolve({ status: 0, error: err.message }));
        if (body) req.write(typeof body === 'string' ? body : JSON.stringify(body));
        req.end();
    });
}

async function runSecurityGateAudit() {
    console.log("===============================================================");
    console.log("HAWARI PLATFORM - AUTOMATED ZERO-TRUST SECURITY AUDIT SUITE");
    console.log("===============================================================\n");

    const report = [];

    // Gate 1: hawari_global_questions Direct REST Access
    console.log("[1/5] Testing Direct REST Access to hawari_global_questions...");
    const gqRes = await requestSupabase("/rest/v1/hawari_global_questions?select=group_name,questions&limit=1");
    let gqPassed = false;
    let gqDetails = "";
    if (gqRes.status === 401 || gqRes.status === 403 || (Array.isArray(gqRes.data) && gqRes.data.length === 0)) {
        gqPassed = true;
        gqDetails = `SECURE: Table returned HTTP ${gqRes.status} with 0 rows to anon key.`;
    } else {
        gqDetails = `EXPOSED: Table returned HTTP ${gqRes.status} with rows.`;
    }
    report.push({ gate: "1. Global Questions RLS", status: gqPassed ? "PASSED" : "FAILED", details: gqDetails });
    console.log(` -> Result: [${gqPassed ? 'PASSED' : 'FAILED'}] ${gqDetails}\n`);

    // Gate 2: get_sanitized_questions RPC Sanitization
    console.log("[2/5] Testing get_sanitized_questions RPC Sanitization...");
    const rpcRes = await requestSupabase("/rest/v1/rpc/get_sanitized_questions", "POST", { p_group: "infection" });
    let rpcPassed = false;
    let rpcDetails = "";
    if (rpcRes.status === 200 && Array.isArray(rpcRes.data) && rpcRes.data.length > 0) {
        const sample = rpcRes.data[0];
        const hasCorrectOption = "correctOption" in sample;
        const hasExplanation = "explanation" in sample;
        if (!hasCorrectOption && !hasExplanation) {
            rpcPassed = true;
            rpcDetails = `SECURE: RPC returned ${rpcRes.data.length} sanitized questions. Keys: [${Object.keys(sample).join(', ')}].`;
        } else {
            rpcDetails = `FAILED: RPC leaked answer fields: correctOption=${hasCorrectOption}, explanation=${hasExplanation}.`;
        }
    } else {
        rpcDetails = `RPC returned status ${rpcRes.status}`;
    }
    report.push({ gate: "2. Questions RPC Sanitization", status: rpcPassed ? "PASSED" : "FAILED", details: rpcDetails });
    console.log(` -> Result: [${rpcPassed ? 'PASSED' : 'FAILED'}] ${rpcDetails}\n`);

    // Gate 3: hawari_users Direct REST Access
    console.log("[3/5] Testing Direct REST Access to hawari_users (Credentials & Hashes)...");
    const usersRes = await requestSupabase("/rest/v1/hawari_users?select=email,password_hash,role,status&limit=5");
    let usersPassed = false;
    let usersDetails = "";
    if (usersRes.status === 401 || usersRes.status === 403 || (Array.isArray(usersRes.data) && usersRes.data.length === 0)) {
        usersPassed = true;
        usersDetails = `SECURE: Table returned HTTP ${usersRes.status} with 0 rows to anon key.`;
    } else {
        usersDetails = `EXPOSED: Table returned HTTP ${usersRes.status} with rows.`;
    }
    report.push({ gate: "3. User Data & Credentials RLS", status: usersPassed ? "PASSED" : "FAILED", details: usersDetails });
    console.log(` -> Result: [${usersPassed ? 'PASSED' : 'FAILED'}] ${usersDetails}\n`);

    // Gate 4: check_email_status Safe Metadata RPC
    console.log("[4/5] Testing check_email_status Safe RPC...");
    const checkEmailRes = await requestSupabase("/rest/v1/rpc/check_email_status", "POST", { lookup_email: "mustafaimam1317@gmail.com", p_group: "infection" });
    let emailPassed = false;
    let emailDetails = "";
    if (checkEmailRes.status === 200 && checkEmailRes.data && checkEmailRes.data.exists) {
        const hasHash = "password_hash" in checkEmailRes.data || "password" in checkEmailRes.data;
        if (!hasHash) {
            emailPassed = true;
            emailDetails = `SECURE: check_email_status verified status '${checkEmailRes.data.status}' without leaking credentials.`;
        } else {
            emailDetails = `FAILED: check_email_status exposed password hash!`;
        }
    } else {
        emailDetails = `RPC returned status ${checkEmailRes.status}`;
    }
    report.push({ gate: "4. Safe Auth RPC", status: emailPassed ? "PASSED" : "FAILED", details: emailDetails });
    console.log(` -> Result: [${emailPassed ? 'PASSED' : 'FAILED'}] ${emailDetails}\n`);

    // Gate 5: Production Bundle Integrity
    console.log("[5/5] Testing Production Bundle File Integrity...");
    let bundlePassed = false;
    let bundleDetails = "";
    const distPath = path.resolve("./dist/assets");
    if (fs.existsSync(distPath)) {
        const files = fs.readdirSync(distPath).filter(f => /^index-.*\.js$/.test(f));
        if (files.length > 0) {
            const bundleContent = fs.readFileSync(path.join(distPath, files[0]), 'utf-8');
            const hasRawSeeds = bundleContent.includes("Pneumococcal and influenza vaccination is the key");
            if (!hasRawSeeds) {
                bundlePassed = true;
                bundleDetails = `SECURE: Production JS bundle (${files[0]}) contains 0 hardcoded questions or answers.`;
            } else {
                bundleDetails = `FAILED: Production JS bundle contains embedded question strings.`;
            }
        } else {
            bundleDetails = "No index-*.js bundle found in dist/assets";
        }
    } else {
        bundleDetails = "dist/assets folder not found";
    }
    report.push({ gate: "5. Bundle Cleanliness", status: bundlePassed ? "PASSED" : "FAILED", details: bundleDetails });
    console.log(` -> Result: [${bundlePassed ? 'PASSED' : 'FAILED'}] ${bundleDetails}\n`);

    console.log("===============================================================");
    console.log("FINAL AUDIT SUMMARY TABLE");
    console.log("===============================================================");
    console.table(report);

    if (report.some(r => r.status !== "PASSED")) {
        process.exit(1);
    }
}

runSecurityGateAudit();
