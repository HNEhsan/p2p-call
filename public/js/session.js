import { getCamera, getMicrophone, getScreen, stopStream } from './media.js';
import { randomCode, storage } from './utils.js';

const RING_TIMEOUT_MS = 30_000;
const RECONNECT_MS = 3_000;
const MAX_MESSAGE_LENGTH = 1000;
const VIDEO_KINDS = ['camera', 'screen'];
const VIDEO_ERRORS = { camera: 'دوربین در دسترس نیست', screen: 'اشتراک صفحه ممکن نشد' };

const PEER_OPTIONS = {
    host: location.hostname,
    port: Number(location.port) || 443,
    path: '/peerjs',
    secure: true,
    // LAN only: host candidates are enough, no external STUN needed.
    config: { iceServers: [] },
};

/**
 * One-to-one call. A data connection carries control messages and chat, one
 * media connection carries voice, and each video source (camera, screen) uses
 * its own one-way media connection, so it can start and stop on its own.
 *
 * Events: online, phase, notice, mic, local-video, remote-audio,
 * remote-video, remote-mute, chat, share-request.
 */
export class Session extends EventTarget {
    phase = 'idle'; // idle | calling | ringing | connected
    remoteId = null;
    #peer = null;
    #control = null;
    #voice = null;
    #mic = null;
    #outgoing = {}; // kind -> { stream, call }
    #incoming = {}; // kind -> call
    #opening = new Set(); // kinds waiting for a permission prompt or picker
    #facing = 'user';
    #ringTimer = null;
    #accepting = null;

    start(id = storage.get('code') || randomCode()) {
        this.#peer = new Peer(id, PEER_OPTIONS);
        this.#peer.on('open', (openId) => {
            storage.set('code', openId);
            this.#emit('online', { id: openId });
        });
        this.#peer.on('connection', (conn) => this.#onControl(conn));
        this.#peer.on('call', (call) => this.#onMediaCall(call));
        this.#peer.on('disconnected', () => this.#reconnect());
        this.#peer.on('error', (error) => this.#onPeerError(error));
    }

    async call(remoteId) {
        if (this.phase !== 'idle' || !this.#peer?.open) return;
        if (remoteId === this.#peer.id) return this.#notice('این کد خودتان است');

        this.remoteId = remoteId;
        this.#setPhase('calling');
        const mic = await this.#openMic();
        if (!mic) return;

        const control = this.#peer.connect(remoteId, { reliable: true });
        this.#bindControl(control);
        control.on('open', () => {
            if (this.#control !== control) return;
            this.#bindVoice(this.#peer.call(remoteId, mic, { metadata: { kind: 'voice' } }));
        });
        this.#ringTimer = setTimeout(() => this.hangUp('پاسخی دریافت نشد'), RING_TIMEOUT_MS);
    }

    async accept() {
        if (this.phase !== 'ringing' || !this.#voice) return;
        const voice = this.#voice;
        if (this.#accepting === voice) return; // double tap while the mic prompt is open
        this.#accepting = voice;
        clearTimeout(this.#ringTimer);
        const mic = await this.#openMic();
        if (!mic) return;
        voice.answer(mic);
        this.#send({ type: 'accept' });
        this.#connected();
    }

    reject() {
        this.#send({ type: 'reject' });
        this.#reset();
    }

    hangUp(notice) {
        this.#send({ type: 'bye' });
        this.#reset(notice);
    }

    toggleMic() {
        const track = this.#mic?.stream.getAudioTracks()[0];
        if (!track || !this.#mic.hasMic) return this.#notice('به میکروفون دسترسی ندارید');
        track.enabled = !track.enabled;
        this.#emit('mic', { muted: !track.enabled });
        this.#send({ type: 'mute', muted: !track.enabled });
    }

    async toggleVideo(kind) {
        if (this.#outgoing[kind]) return this.stopVideo(kind);
        if (this.phase !== 'connected' || this.#opening.has(kind)) return;

        const control = this.#control;
        this.#opening.add(kind);
        let stream;
        try {
            stream = await (kind === 'camera' ? getCamera(this.#facing) : getScreen());
        } catch (error) {
            // Closing the screen picker is not an error; a blocked camera is worth explaining.
            if (kind === 'camera' || error.name !== 'NotAllowedError') this.#notice(VIDEO_ERRORS[kind]);
            return;
        } finally {
            this.#opening.delete(kind);
        }
        // The call may have ended while the prompt was open.
        if (this.#control !== control) return stopStream(stream);

        const call = this.#peer.call(this.remoteId, stream, { metadata: { kind } });
        this.#outgoing[kind] = { stream, call };
        this.#watchEnd(kind, stream);
        this.#emit('local-video', { kind, stream, facing: this.#facing });
    }

    stopVideo(kind) {
        const video = this.#outgoing[kind];
        if (!video) return;
        delete this.#outgoing[kind];
        stopStream(video.stream);
        video.call.close();
        this.#send({ type: 'video-stop', kind });
        this.#emit('local-video', { kind, stream: null });
    }

    /** Switches between front and back camera without restarting the video connection. */
    async flipCamera() {
        const video = this.#outgoing.camera;
        if (!video || this.#opening.has('camera')) return;
        this.#opening.add('camera');
        const facing = this.#facing === 'user' ? 'environment' : 'user';
        try {
            stopStream(video.stream); // many phones cannot open both cameras at once
            const stream = await getCamera(facing);
            if (this.#outgoing.camera !== video) return stopStream(stream);
            const sender = video.call.peerConnection.getSenders().find((s) => s.track?.kind === 'video');
            await sender.replaceTrack(stream.getVideoTracks()[0]);
            video.stream = stream;
            this.#facing = facing;
            this.#watchEnd('camera', stream);
            this.#emit('local-video', { kind: 'camera', stream, facing });
        } catch (error) {
            console.warn('camera switch failed:', error.name);
            this.stopVideo('camera');
            this.#notice('تعویض دوربین ممکن نشد');
        } finally {
            this.#opening.delete('camera');
        }
    }

    #watchEnd(kind, stream) {
        stream.getVideoTracks()[0].addEventListener('ended', () => {
            if (this.#outgoing[kind]?.stream === stream) this.stopVideo(kind);
        });
    }

    requestScreen() {
        this.#send({ type: 'screen-request' });
        this.#notice('درخواست ارسال شد');
    }

    sendChat(text) {
        const message = text.trim().slice(0, MAX_MESSAGE_LENGTH);
        if (!message || this.phase !== 'connected') return false;
        this.#send({ type: 'chat', text: message });
        this.#emit('chat', { text: message, own: true });
        return true;
    }

    async #openMic() {
        const control = this.#control;
        const phase = this.phase;
        const mic = await getMicrophone();
        if (this.phase !== phase || this.#control !== control) {
            mic.release();
            return null;
        }
        this.#mic = mic;
        if (!mic.hasMic) this.#notice('میکروفون در دسترس نیست؛ فقط می‌شنوید');
        this.#emit('mic', { muted: !mic.hasMic });
        return mic.stream;
    }

    #onControl(conn) {
        if (this.phase !== 'idle') {
            conn.on('open', () => {
                conn.send({ type: 'busy' });
                setTimeout(() => conn.close(), 500);
            });
            return;
        }
        this.remoteId = conn.peer;
        this.#bindControl(conn);
        // Reserve the line now; the UI rings once the voice offer arrives, so "accept" always works.
        this.phase = 'ringing';
        this.#ringTimer = setTimeout(() => this.#reset('تماس بی‌پاسخ'), RING_TIMEOUT_MS);
    }

    #bindControl(conn) {
        this.#control = conn;
        const isCurrent = () => this.#control === conn;
        conn.on('data', (data) => isCurrent() && this.#onMessage(data));
        conn.on('close', () => isCurrent() && this.#reset('تماس پایان یافت'));
        conn.on('error', () => isCurrent() && this.#reset('ارتباط قطع شد'));
    }

    #onMessage(data) {
        const connected = this.phase === 'connected';
        switch (data?.type) {
            case 'accept':
                if (this.phase === 'calling') this.#connected();
                break;
            case 'reject':
                this.#reset('تماس رد شد');
                break;
            case 'busy':
                this.#reset('طرف مقابل مشغول است');
                break;
            case 'bye':
                this.#reset('تماس پایان یافت');
                break;
            case 'mute':
                this.#emit('remote-mute', { muted: Boolean(data.muted) });
                break;
            case 'chat':
                if (connected && typeof data.text === 'string') {
                    this.#emit('chat', { text: data.text.slice(0, MAX_MESSAGE_LENGTH), own: false });
                }
                break;
            case 'screen-request':
                if (connected && !this.#outgoing.screen) this.#emit('share-request');
                break;
            case 'video-stop':
                if (VIDEO_KINDS.includes(data.kind)) this.#clearIncoming(data.kind);
                break;
        }
    }

    #onMediaCall(call) {
        const fromPartner = call.peer === this.remoteId;
        const kind = call.metadata?.kind;

        if (fromPartner && kind === 'voice' && this.phase === 'ringing' && !this.#voice) {
            this.#bindVoice(call);
            this.#setPhase('ringing');
        } else if (fromPartner && VIDEO_KINDS.includes(kind) && this.phase === 'connected') {
            this.#clearIncoming(kind);
            this.#incoming[kind] = call;
            call.on('stream', (stream) => {
                if (this.#incoming[kind] === call) this.#emit('remote-video', { kind, stream });
            });
            call.answer();
        } else {
            call.close();
        }
    }

    #bindVoice(call) {
        this.#voice = call;
        call.on('stream', (stream) => this.#voice === call && this.#emit('remote-audio', { stream }));
        call.on('close', () => this.#voice === call && this.#reset('تماس پایان یافت'));
        call.on('error', () => this.#voice === call && this.#reset('خطا در تماس صوتی'));
    }

    #connected() {
        clearTimeout(this.#ringTimer);
        this.#setPhase('connected');
    }

    #clearIncoming(kind) {
        const call = this.#incoming[kind];
        if (!call) return;
        delete this.#incoming[kind];
        call.close();
        this.#emit('remote-video', { kind, stream: null });
    }

    #reset(notice) {
        if (this.phase === 'idle') return;
        clearTimeout(this.#ringTimer);
        for (const kind of VIDEO_KINDS) {
            this.stopVideo(kind);
            this.#clearIncoming(kind);
        }
        this.#facing = 'user';
        this.#mic?.release();

        const control = this.#control;
        const voice = this.#voice;
        this.#control = this.#voice = this.#mic = this.remoteId = null;
        voice?.close();
        // Give a pending "bye"/"reject" message time to leave before closing.
        setTimeout(() => control?.close(), 300);

        this.#setPhase('idle');
        if (notice) this.#notice(notice);
    }

    #send(message) {
        if (this.#control?.open) this.#control.send(message);
    }

    #reconnect() {
        this.#emit('online', { id: null });
        setTimeout(() => {
            if (!this.#peer.destroyed && this.#peer.disconnected) this.#peer.reconnect();
        }, RECONNECT_MS);
    }

    #onPeerError(error) {
        console.warn('peer error:', error.type);
        if (error.type === 'peer-unavailable') return this.#reset('کاربری با این کد آنلاین نیست');
        if (!this.#peer.destroyed) return; // "disconnected" handles recovery

        this.#emit('online', { id: null });
        const nextId = error.type === 'unavailable-id' ? randomCode() : undefined;
        setTimeout(() => this.start(nextId), nextId ? 0 : RECONNECT_MS);
    }

    #setPhase(phase) {
        this.phase = phase;
        this.#emit('phase', { phase, remoteId: this.remoteId });
    }

    #notice(text) {
        this.#emit('notice', { text });
    }

    #emit(type, detail = {}) {
        this.dispatchEvent(new CustomEvent(type, { detail }));
    }
}
