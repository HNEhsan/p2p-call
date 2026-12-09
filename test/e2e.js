// Two real browsers against a running server: node test/e2e.js (needs Playwright + Chromium).
const assert = require('node:assert');
const { chromium, devices } = require('playwright');

const URL = process.env.APP_URL || 'https://localhost:3000';
const SHOTS = process.env.SHOTS;

(async () => {
    const browser = await chromium.launch({
        args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
    });
    const errors = [];
    const open = async (options) => {
        const context = await browser.newContext({ ignoreHTTPSErrors: true, ...options });
        // Headless Chromium has no screen picker, so a canvas stands in for the screen.
        await context.addInitScript(() => {
            navigator.mediaDevices.getDisplayMedia = async () => {
                const canvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 });
                const g = canvas.getContext('2d');
                setInterval(() => {
                    g.fillStyle = '#334155'; g.fillRect(0, 0, 1280, 720);
                    g.fillStyle = '#fff'; g.font = '64px sans-serif'; g.fillText('SHARED SCREEN ' + Date.now(), 80, 360);
                }, 100);
                return canvas.captureStream(10);
            };
        });
        const page = await context.newPage();
        page.on('pageerror', (e) => errors.push(e.message));
        page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
        await page.goto(URL);
        await page.waitForSelector('#onlineDot[data-online]');
        return page;
    };
    const shot = (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });
    const step = (name) => console.log('PASS', name);

    const phone = await open(devices['Pixel 7']);
    const desk = await open({ viewport: { width: 1280, height: 800 } });
    const code = async (p) => (await p.textContent('#myId')).trim();
    const dial = async (from, to) => {
        await from.fill('#codeInput', await code(to));
        await from.click('#callBtn');
    };
    const idle = (p) => p.waitForSelector('#lobby', { state: 'visible' });
    await shot(phone, '1-lobby-phone');
    await shot(desk, '1-lobby-desk');

    await dial(phone, desk);
    await desk.waitForSelector('#incoming[open]');
    await desk.click('#rejectBtn');
    await idle(phone); await idle(desk);
    step('reject');

    await dial(phone, desk);
    await desk.waitForSelector('#incoming[open]');
    await phone.click('#hangupBtn');
    await desk.waitForSelector('#incoming', { state: 'hidden' });
    step('caller cancels while ringing');

    await phone.waitForTimeout(500);
    await dial(phone, desk);
    await desk.waitForSelector('#incoming[open]');
    await shot(desk, '2-incoming');
    await desk.click('#acceptBtn');
    for (const p of [phone, desk]) {
        await p.waitForSelector('#screenBtn:not([disabled])');
        await p.waitForFunction(() => document.getElementById('remoteAudio').currentTime > 0.5);
    }
    step('two-way voice');
    await shot(phone, '3-call-phone');

    const third = await open({});
    await dial(third, desk);
    await third.waitForSelector('#toast:has-text("مشغول")');
    step('third caller gets busy');

    await desk.click('#micBtn');
    await phone.waitForSelector('#remoteMuted', { state: 'visible' });
    await desk.click('#micBtn');
    await phone.waitForSelector('#remoteMuted', { state: 'hidden' });
    step('mute indicator');

    await phone.click('#askShare');
    await desk.waitForSelector('#shareAsk[open]');
    await desk.click('#shareYes');
    await phone.waitForFunction(() => document.getElementById('remoteScreen').videoWidth > 0);
    step('request and receive screen');
    await shot(phone, '4-screen-phone');
    await shot(desk, '4-sharing-desk');
    await desk.click('#stopShareBtn');
    await phone.waitForSelector('#remoteScreen', { state: 'hidden' });
    await desk.click('#screenBtn');
    await phone.waitForSelector('#remoteScreen', { state: 'visible' });
    await desk.click('#screenBtn');
    await phone.waitForSelector('#remoteScreen', { state: 'hidden' });
    step('stop and restart share');

    const evil = '<img src=x onerror="window.pwned=1">';
    await desk.click('#chatBtn');
    await desk.fill('#chatInput', evil);
    await desk.press('#chatInput', 'Enter');
    await phone.waitForSelector('#unread', { state: 'visible' });
    await phone.click('#chatBtn');
    assert.strictEqual(await phone.textContent('#messages li'), evil);
    assert.strictEqual(await phone.evaluate(() => window.pwned), undefined);
    await phone.fill('#chatInput', 'سلام دایی، صدا و تصویر خوبه');
    await phone.press('#chatInput', 'Enter');
    step('chat both ways, HTML is not executed');
    await shot(phone, '5-chat-phone');
    await shot(desk, '5-chat-desk');
    await phone.click('#chatClose');

    await desk.click('#hangupBtn');
    await idle(phone); await idle(desk);
    step('hang up');

    await dial(desk, phone);
    await phone.waitForSelector('#incoming[open]');
    await phone.click('#acceptBtn');
    await phone.waitForSelector('#screenBtn:not([disabled])');
    assert.strictEqual(await phone.locator('#messages li').count(), 0);
    await desk.close({ runBeforeUnload: true });
    await idle(phone);
    step('second call is clean; closing tab ends it');

    await phone.fill('#codeInput', '۰۰۰۰۰۱');
    assert.strictEqual(await phone.inputValue('#codeInput'), '000001');
    await phone.click('#callBtn');
    await phone.waitForSelector('#toast:has-text("آنلاین نیست")');
    await idle(phone);
    step('Persian digits and unknown code');

    await phone.setViewportSize({ width: 320, height: 568 });
    assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    step('no horizontal overflow at 320px');

    const noMic = await open({});
    await noMic.evaluate(() => {
        navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('', 'NotFoundError'));
    });
    const other = await open({});
    await dial(noMic, other);
    await other.waitForSelector('#incoming[open]');
    await other.dblclick('#acceptBtn');
    await noMic.waitForSelector('#screenBtn:not([disabled])');
    await noMic.waitForSelector('#micBtn[aria-pressed="true"]');
    await noMic.click('#hangupBtn');
    await idle(other);
    step('listen-only call without a microphone; double tap on accept');

    console.log('errors:', errors);
    assert.deepStrictEqual(errors, []);
    await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
