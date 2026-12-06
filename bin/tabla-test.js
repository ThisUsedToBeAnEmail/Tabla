#!/usr/bin/env node
/* tabla-test.js - the tests of test/ in a headless Chrome.
 *
 *     node bin/tabla-test.js [--files table,pagination] [--filter NAME]
 *                            [--width 1280] [--scheme light|dark]
 *                            [--timeout SECONDS] [--json FILE] [--console]
 *
 * Serves this directory on 127.0.0.1, opens test/index.html?autorun=1 over the DevTools
 * protocol and waits for the run to finish. Prints each failure and one summary line.
 * Exit status 0 when every test passed, 1 when one failed, 2 when the run did not start
 * or finish. Chrome is found at $CHROME, then in the usual places. Node 22 or later
 * (the built-in WebSocket). Nothing is installed.
 */
'use strict';
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const opt = (name, fallback) => {
    const at = args.indexOf('--' + name);
    return at >= 0 && args[at + 1] && !args[at + 1].startsWith('--') ? args[at + 1] : fallback;
};
const flag = name => args.includes('--' + name);

if (flag('help')) {
    console.log(fs.readFileSync(__filename, 'utf8').split("'use strict'")[0].replace(/^#!.*\n/, '').replace(/^\/\* ?| ?\*\/\s*$|^ \* ?/gm, ''));
    process.exit(0);
}

function findChrome() {
    const named = process.env.CHROME;
    if (named) { return named; }
    const places = [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Chromium.app/Contents/MacOS/Chromium',
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
    ];
    for (const place of places) {
        if (fs.existsSync(place)) { return place; }
    }
    for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome']) {
        const found = spawnSync(process.platform === 'win32' ? 'where' : 'which', [name], { encoding: 'utf8' });
        if (found.status === 0 && found.stdout.trim()) { return found.stdout.trim().split('\n')[0]; }
    }
    return null;
}

const TYPES = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.md': 'text/plain; charset=utf-8'
};

function serve() {
    const server = http.createServer((req, res) => {
        const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '');
        let file = path.resolve(ROOT, rel);
        if (file !== ROOT && !file.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end(); return; }
        if (fs.existsSync(file) && fs.statSync(file).isDirectory()) { file = path.join(file, 'index.html'); }
        fs.readFile(file, (err, body) => {
            if (err) { res.writeHead(404); res.end(); return; }
            res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
            res.end(body);
        });
    });
    return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, base: 'http://127.0.0.1:' + server.address().port })));
}

const CHROME = findChrome();
if (!CHROME) {
    console.error('tabla-test: no Chrome found. Set CHROME to the browser to run.');
    process.exit(2);
}
if (typeof WebSocket === 'undefined') {
    console.error('tabla-test: this Node has no built-in WebSocket. Node 22 or later runs the tests.');
    process.exit(2);
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tabla-test-'));
const width = Number(opt('width', '1280'));
const chrome = spawn(CHROME, [
    '--headless=new', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, '--window-size=' + width + ',900', 'about:blank'
].concat(process.env.TABLA_TEST_NO_SANDBOX ? ['--no-sandbox'] : []), { stdio: ['ignore', 'ignore', 'pipe'] });

let server = null;
let finished = false;
const limit = Number(opt('timeout', '600')) * 1000;
const killer = setTimeout(() => { console.error('tabla-test: no result after ' + (limit / 1000) + ' s'); finish(2); }, limit);

function finish(code) {
    if (finished) { return; }
    finished = true;
    clearTimeout(killer);
    try { chrome.kill(); } catch (e) { /* gone */ }
    try { if (server) { server.close(); } } catch (e) { /* closed */ }
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* in use: the system clears it */ }
    process.exit(code);
}

let buffer = '';
let started = false;
chrome.stderr.on('data', data => {
    buffer += data.toString();
    const found = buffer.match(/DevTools listening on (ws:\/\/\S+)/);
    if (found && !started) {
        started = true;
        main(found[1]).then(finish, error => { console.error('tabla-test:', error); finish(2); });
    }
});
chrome.on('error', error => { console.error('tabla-test: Chrome did not start: ' + error.message); finish(2); });
chrome.on('exit', () => { if (!started) { console.error('tabla-test: Chrome left before it could be driven'); finish(2); } });

async function main(wsUrl) {
    const served = await serve();
    server = served.server;

    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

    let id = 0;
    const pending = new Map();
    const consoleLines = [];
    ws.onmessage = event => {
        const msg = JSON.parse(event.data);
        if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
        if (msg.method === 'Runtime.consoleAPICalled') {
            const text = msg.params.args.map(a => a.value !== undefined ? String(a.value) : (a.description || a.type)).join(' ');
            consoleLines.push(msg.params.type + ': ' + text.slice(0, 300));
        }
        if (msg.method === 'Runtime.exceptionThrown') {
            const detail = msg.params.exceptionDetails;
            consoleLines.push('uncaught: ' + ((detail.exception && detail.exception.description) || detail.text).slice(0, 300));
        }
    };
    const send = (method, params, sessionId) => new Promise(resolve => {
        const msg = { id: ++id, method, params: params || {} };
        if (sessionId) { msg.sessionId = sessionId; }
        pending.set(msg.id, resolve);
        ws.send(JSON.stringify(msg));
    });

    const targets = await send('Target.getTargets');
    const page = targets.result.targetInfos.find(t => t.type === 'page');
    const sid = (await send('Target.attachToTarget', { targetId: page.targetId, flatten: true })).result.sessionId;
    await send('Page.enable', {}, sid);
    await send('Runtime.enable', {}, sid);
    // a headless page is never the focused window, and focus events would not fire without this
    await send('Emulation.setFocusEmulationEnabled', { enabled: true }, sid);
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 900 }, sid);
    if (opt('scheme')) {
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: opt('scheme') }] }, sid);
    }

    const evaluate = async expression => {
        const reply = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sid);
        return reply.result && reply.result.result ? reply.result.result.value : undefined;
    };
    // a question sent while a heavy page loads can go unanswered: give up on it and ask again
    const probe = (expression, ms) => Promise.race([evaluate(expression), new Promise(resolve => setTimeout(() => resolve(undefined), ms || 3000))]);

    const query = ['autorun=1'];
    if (opt('files')) { query.push('files=' + encodeURIComponent(opt('files'))); }
    if (opt('filter')) { query.push('filter=' + encodeURIComponent(opt('filter'))); }
    await send('Page.navigate', { url: served.base + '/test/index.html?' + query.join('&') }, sid);

    const until = Date.now() + limit - 5000;
    let done = false;
    while (Date.now() < until) {
        await new Promise(resolve => setTimeout(resolve, 500));
        if (await probe('typeof TablaTest !== "undefined" && TablaTest.isComplete()')) { done = true; break; }
    }

    if (flag('console')) {
        console.log('console: ' + consoleLines.length + ' lines' + (consoleLines.length ? '\n  ' + consoleLines.join('\n  ') : ''));
    }

    if (!done) {
        const where = await probe('JSON.stringify({ ready: window.TABLA_TEST_READY, harness: typeof TablaTest, tabla: typeof Tabla, results: typeof TablaTest !== "undefined" ? (function(r) { var last = r.tests && r.tests.length ? r.tests[r.tests.length - 1] : null; return { passed: r.passed, failed: r.failed, total: r.total, last: last ? last.suite + " > " + last.name : null }; })(TablaTest.getResults()) : null })', 10000);
        console.log('tabla-test: the run did not finish: ' + where);
        consoleLines.filter(line => /^(error|uncaught)/.test(line)).slice(0, 20).forEach(line => console.log('  ' + line));
        ws.close();
        return 2;
    }

    const results = JSON.parse(await evaluate('JSON.stringify((function() { var r = TablaTest.getResults(); delete r.tests; r.notLoaded = window.TABLA_TEST_LOAD_ERRORS || []; return r; })())'));
    for (const failure of results.failures) {
        console.log('FAIL ' + failure.suite + ' > ' + failure.test + ': ' + failure.error);
    }
    for (const file of results.notLoaded) {
        console.log('FAIL test/' + file + ' did not load');
    }
    console.log(`tabla-test: ${results.passed} passed, ${results.failed} failed, ${results.skipped} skipped, ${results.total} in all, ${Math.round(results.duration / 100) / 10} s`);
    if (opt('json')) {
        results.failures.forEach(failure => { delete failure.stack; });
        fs.writeFileSync(opt('json'), JSON.stringify(results, null, 1));
    }
    ws.close();
    return results.failed || results.notLoaded.length || !results.total ? 1 : 0;
}
