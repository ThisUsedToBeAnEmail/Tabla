#!/usr/bin/env node
/* tabla-shot.js - pictures of a page of this directory, from a headless Chrome.
 *
 *     node bin/tabla-shot.js --out DIR [--page demo/index.html] [--widths 1280,390]
 *                            [--themes light,dark] [--query lang=fr] [--eval SCRIPT]
 *                            [--wait MS] [--console]
 *
 * One PNG for each width and theme, named <page>-<theme>-<width>.png. --eval runs in the
 * page before the picture is taken (open a menu, sort a column) and its value is printed.
 * Chrome is found at $CHROME, then in the usual places. Node 22 or later.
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

const out = opt('out');
if (!out || flag('help')) {
    console.log(fs.readFileSync(__filename, 'utf8').split("'use strict'")[0].replace(/^#!.*\n/, '').replace(/^\/\* ?| ?\*\/\s*$|^ \* ?/gm, ''));
    process.exit(out ? 0 : 2);
}
fs.mkdirSync(out, { recursive: true });

function findChrome() {
    if (process.env.CHROME) { return process.env.CHROME; }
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
    '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png'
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
if (!CHROME) { console.error('tabla-shot: no Chrome found. Set CHROME to the browser to run.'); process.exit(2); }
if (typeof WebSocket === 'undefined') { console.error('tabla-shot: Node 22 or later is needed (the built-in WebSocket).'); process.exit(2); }

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tabla-shot-'));
const chrome = spawn(CHROME, [
    '--headless=new', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, '--window-size=1280,900', 'about:blank'
].concat(process.env.TABLA_TEST_NO_SANDBOX ? ['--no-sandbox'] : []), { stdio: ['ignore', 'ignore', 'pipe'] });

let server = null;
let finished = false;
const killer = setTimeout(() => { console.error('tabla-shot: gave up after 120 s'); finish(2); }, 120000);
function finish(code) {
    if (finished) { return; }
    finished = true;
    clearTimeout(killer);
    try { chrome.kill(); } catch (e) { /* gone */ }
    try { if (server) { server.close(); } } catch (e) { /* closed */ }
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* in use */ }
    process.exit(code);
}

let buffer = '';
let started = false;
chrome.stderr.on('data', data => {
    buffer += data.toString();
    const found = buffer.match(/DevTools listening on (ws:\/\/\S+)/);
    if (found && !started) {
        started = true;
        main(found[1]).then(finish, error => { console.error('tabla-shot:', error); finish(2); });
    }
});
chrome.on('error', error => { console.error('tabla-shot: Chrome did not start: ' + error.message); finish(2); });

async function main(wsUrl) {
    const served = await serve();
    server = served.server;
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

    let id = 0;
    const pending = new Map();
    let consoleLines = [];
    ws.onmessage = event => {
        const msg = JSON.parse(event.data);
        if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
        if (msg.method === 'Runtime.consoleAPICalled') {
            consoleLines.push(msg.params.type + ': ' + msg.params.args.map(a => a.value !== undefined ? String(a.value) : (a.description || a.type)).join(' ').slice(0, 300));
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
    const target = targets.result.targetInfos.find(t => t.type === 'page');
    const sid = (await send('Target.attachToTarget', { targetId: target.targetId, flatten: true })).result.sessionId;
    await send('Page.enable', {}, sid);
    await send('Runtime.enable', {}, sid);
    await send('Emulation.setFocusEmulationEnabled', { enabled: true }, sid);
    const evaluate = async expression => {
        const reply = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sid);
        if (reply.result && reply.result.exceptionDetails) {
            return 'threw: ' + ((reply.result.exceptionDetails.exception && reply.result.exceptionDetails.exception.description) || reply.result.exceptionDetails.text);
        }
        return reply.result && reply.result.result ? reply.result.result.value : undefined;
    };

    const page = opt('page', 'demo/index.html');
    const widths = opt('widths', '1280,390').split(',').map(Number);
    const themes = opt('themes', 'light,dark').split(',');
    const extra = opt('query', '');
    let errors = 0;

    for (const theme of themes) {
        for (const width of widths) {
            await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 900 }, sid);
            await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme === 'dark' ? 'dark' : 'light' }] }, sid);
            consoleLines = [];
            const url = served.base + '/' + page + (page.includes('?') ? '&' : '?') + 'theme=' + theme + (extra ? '&' + extra : '');
            await send('Page.navigate', { url }, sid);
            await new Promise(resolve => setTimeout(resolve, Number(opt('wait', '1200'))));
            if (opt('eval')) {
                console.log('eval ' + theme + ' ' + width + ': ' + await evaluate(opt('eval')));
                await new Promise(resolve => setTimeout(resolve, 400));
            }
            const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !flag('viewport') }, sid);
            const name = path.basename(path.dirname(page)) + '-' + theme + '-' + width + (opt('name') ? '-' + opt('name') : '') + '.png';
            if (shot.result && shot.result.data) {
                fs.writeFileSync(path.join(out, name), Buffer.from(shot.result.data, 'base64'));
                console.log('wrote ' + path.join(out, name));
            } else {
                console.log('no picture for ' + name);
                errors++;
            }
            const bad = consoleLines.filter(line => /^(error|uncaught|warning)/.test(line));
            errors += bad.filter(line => /^(error|uncaught)/.test(line)).length;
            if (flag('console') || bad.length) {
                (flag('console') ? consoleLines : bad).forEach(line => console.log('  ' + line));
            }
        }
    }
    ws.close();
    return errors ? 1 : 0;
}
