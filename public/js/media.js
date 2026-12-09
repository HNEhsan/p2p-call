export const canShareScreen = Boolean(navigator.mediaDevices?.getDisplayMedia);

export const stopStream = (stream) => stream?.getTracks().forEach((track) => track.stop());

/**
 * Returns the microphone stream. Without a usable mic it returns a silent
 * track, so the call still connects in listen-only mode.
 */
export async function getMicrophone() {
    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        return { stream, hasMic: true, release: () => stopStream(stream) };
    } catch (error) {
        console.warn('microphone unavailable:', error.name);
        const context = new AudioContext();
        const { stream } = context.createMediaStreamDestination();
        const release = () => {
            stopStream(stream);
            context.close();
        };
        return { stream, hasMic: false, release };
    }
}

export const getScreen = () =>
    navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30 } }, audio: true });

/** facing: "user" (front) or "environment" (back); desktops ignore it. */
export const getCamera = (facing) =>
    navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } },
    });

/** Calls onChange(true|false) when the stream starts or stops carrying speech. Returns a disposer. */
export function watchSpeaking(stream, onChange) {
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(stream).connect(analyser);

    const samples = new Uint8Array(analyser.fftSize);
    let speaking = false;
    const timer = setInterval(() => {
        analyser.getByteTimeDomainData(samples);
        const peak = samples.reduce((max, v) => Math.max(max, Math.abs(v - 128)), 0);
        if (peak > 8 !== speaking) onChange((speaking = !speaking));
    }, 150);

    return () => {
        clearInterval(timer);
        context.close();
    };
}
