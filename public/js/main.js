import { createChat } from './chat.js';
import { canShareScreen, watchSpeaking } from './media.js';
import { Session } from './session.js';
import { $, formatDuration, normalizeCode, storage } from './utils.js';

const session = new Session();
const chat = createChat(session);
const on = (type, handler) => session.addEventListener(type, ({ detail }) => handler(detail));
const click = (id, handler) => $(id).addEventListener('click', handler);

let myId = null;
let phase = 'idle';
let callTimer = null;
let stopSpeakingWatch = null;
let toastTimer = null;

function toast(text) {
    const box = $('toast');
    box.textContent = text;
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (box.hidden = true), 3500);
}

function openDialog(id, open) {
    const dialog = $(id);
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
}

function play(element) {
    element.play().catch((error) => {
        // Only a real autoplay block needs a tap; swapping streams also rejects (AbortError).
        if (error.name === 'NotAllowedError') $('unblock').hidden = false;
    });
}

function setSpeaking(speaking) {
    $('avatar').toggleAttribute('data-speaking', speaking);
}

/** Screen wins the stage; the partner's camera then shrinks into a corner. */
function layoutStage() {
    const screen = !$('remoteScreen').hidden;
    const hasVideo = screen || !$('remoteCamera').hidden;
    $('remoteCamera').toggleAttribute('data-mini', screen);
    $('fullscreenBtn').hidden = !hasVideo;
    $('person').toggleAttribute('data-compact', hasVideo);
    $('askShare').toggleAttribute('data-corner', hasVideo);
    $('askShare').hidden = screen || phase !== 'connected';
    if (!hasVideo && document.fullscreenElement) document.exitFullscreen();
}

function startTimer() {
    const startedAt = Date.now();
    const tick = () => ($('status').textContent = formatDuration(Math.floor((Date.now() - startedAt) / 1000)));
    tick();
    callTimer = setInterval(tick, 1000);
}

function resetCallView() {
    clearInterval(callTimer);
    stopSpeakingWatch?.();
    stopSpeakingWatch = null;
    setSpeaking(false);
    $('remoteAudio').srcObject = null;
    $('remoteMuted').hidden = true;
    $('unblock').hidden = true;
    openDialog('shareAsk', false);
    chat.reset();
}

function renderPhase({ phase: next, remoteId }) {
    phase = next;
    const inCall = next === 'calling' || next === 'connected';
    $('lobby').hidden = inCall;
    $('call').hidden = !inCall;
    openDialog('incoming', next === 'ringing');

    if (next === 'idle') return resetCallView();
    if (next !== 'connected') $('toast').hidden = true;
    $('peerName').textContent = remoteId;
    $('callerId').textContent = remoteId;
    $('status').textContent = 'در حال تماس…';
    const connected = next === 'connected';
    $('screenBtn').disabled = $('cameraBtn').disabled = !connected;
    $('chatBtn').disabled = !connected;
    $('askShare').hidden = !connected;
    if (connected) startTimer();
}

on('phase', renderPhase);
on('notice', ({ text }) => toast(text));
on('share-request', () => (canShareScreen ? openDialog('shareAsk', true) : toast('دستگاه شما اشتراک صفحه ندارد')));
on('remote-mute', ({ muted }) => ($('remoteMuted').hidden = !muted));

on('online', ({ id }) => {
    myId = id;
    $('myId').textContent = id ?? '······';
    $('onlineText').textContent = id ? 'آنلاین' : 'در حال اتصال…';
    $('onlineDot').toggleAttribute('data-online', Boolean(id));
    for (const button of [$('callBtn'), $('copyBtn'), $('shareLinkBtn')]) button.disabled = !id;
});

on('mic', ({ muted }) => {
    const button = $('micBtn');
    button.setAttribute('aria-pressed', muted);
    button.setAttribute('aria-label', muted ? 'وصل کردن میکروفون' : 'قطع میکروفون');
    $('micLabel').textContent = muted ? 'بی‌صدا' : 'میکروفون';
    $('micIcon').setAttribute('href', muted ? '#i-mic-off' : '#i-mic');
});

const LOCAL_VIDEO = {
    camera: { video: 'localCamera', tile: 'cameraTile', button: 'cameraBtn', label: 'cameraLabel', idle: 'دوربین' },
    screen: { video: 'localScreen', tile: 'screenTile', button: 'screenBtn', label: 'screenLabel', idle: 'اشتراک' },
};

on('local-video', ({ kind, stream, facing }) => {
    const ui = LOCAL_VIDEO[kind];
    const active = Boolean(stream);
    $(ui.video).srcObject = stream;
    $(ui.tile).hidden = !active;
    $(ui.button).setAttribute('aria-pressed', active);
    $(ui.label).textContent = active ? 'توقف' : ui.idle;
    // Mirror only the front camera, like a phone's selfie view.
    if (kind === 'camera') $(ui.video).classList.toggle('-scale-x-100', facing === 'user');
    if (kind === 'screen' && active) openDialog('shareAsk', false);
});

on('remote-audio', ({ stream }) => {
    const audio = $('remoteAudio');
    audio.srcObject = stream;
    play(audio);
    stopSpeakingWatch?.();
    stopSpeakingWatch = watchSpeaking(stream, setSpeaking);
});

on('remote-video', ({ kind, stream }) => {
    const video = $(kind === 'camera' ? 'remoteCamera' : 'remoteScreen');
    video.srcObject = stream;
    video.hidden = !stream;
    layoutStage();
    if (stream) play(video);
});

$('codeInput').addEventListener('input', (event) => {
    event.target.value = normalizeCode(event.target.value);
});

$('callForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const code = $('codeInput').value;
    if (code.length !== 6) return toast('کد ۶ رقمی را کامل وارد کنید');
    session.call(code);
});

async function copy(text, message) {
    try {
        await navigator.clipboard.writeText(text);
        toast(message);
    } catch {
        toast('کپی نشد؛ کد را دستی بفرستید');
    }
}

click('copyBtn', () => copy(myId, 'کد کپی شد'));
click('shareLinkBtn', () => {
    const url = `${location.origin}/?call=${myId}`;
    if (!navigator.share) return copy(url, 'لینک دعوت کپی شد');
    navigator.share({ url }).catch(() => {});
});

click('acceptBtn', () => session.accept());
click('rejectBtn', () => session.reject());
click('hangupBtn', () => session.hangUp());
click('micBtn', () => session.toggleMic());
click('cameraBtn', () => session.toggleVideo('camera'));
click('screenBtn', () => session.toggleVideo('screen'));
click('flipBtn', () => session.flipCamera());
click('stopShareBtn', () => session.stopVideo('screen'));
click('askShare', () => session.requestScreen());
click('shareYes', () => {
    openDialog('shareAsk', false);
    session.toggleVideo('screen');
});
click('shareNo', () => openDialog('shareAsk', false));
click('unblock', () => {
    $('unblock').hidden = true;
    play($('remoteAudio'));
    for (const id of ['remoteCamera', 'remoteScreen']) if ($(id).srcObject) play($(id));
});
click('fullscreenBtn', () => {
    const video = $($('remoteScreen').hidden ? 'remoteCamera' : 'remoteScreen');
    if (video.requestFullscreen) video.requestFullscreen();
    else video.webkitEnterFullscreen?.(); // iOS Safari
});

// Escape must not silently dismiss an incoming call.
$('incoming').addEventListener('cancel', (event) => event.preventDefault());
window.addEventListener('pagehide', () => session.phase !== 'idle' && session.hangUp());

// Phone browsers cannot capture the screen, so the button is not offered there.
$('screenControl').hidden = !canShareScreen;
if (!window.isSecureContext) toast('برای تماس باید با HTTPS وارد شوید');

// Invite link: https://host/?call=123456 pre-fills the code.
const invited = normalizeCode(new URLSearchParams(location.search).get('call') ?? '');
if (invited && invited !== storage.get('code')) $('codeInput').value = invited;

session.start();
