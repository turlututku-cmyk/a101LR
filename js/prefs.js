// Voice and video choices from Settings, used by calls. Kept in this computer's storage.
const KEY = "a101lr-av";
const DEFAULTS = { mic: "", camera: "", speaker: "", micVolume: 100, outVolume: 100, profile: "isolation", echo: true, noise: true, gain: true };

export function prefs() {
    try {
        return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
    } catch {
        return { ...DEFAULTS };
    }
}

export function savePrefs(changes) {
    const next = { ...prefs(), ...changes };
    try {
        localStorage.setItem(KEY, JSON.stringify(next));
    } catch {}
    return next;
}

/** What to ask the microphone for, according to the chosen input profile. */
export function micConstraints(p = prefs()) {
    const processing =
        p.profile === "isolation" ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
        : p.profile === "studio" ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
        : { echoCancellation: p.echo, noiseSuppression: p.noise, autoGainControl: p.gain };
    return { ...processing, ...(p.mic ? { deviceId: { ideal: p.mic } } : {}) };
}

/** Opens the microphone with the chosen volume. stop() releases everything. */
export async function openMic() {
    const p = prefs();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: micConstraints(p) });
    const raw = stream.getAudioTracks()[0];
    if (p.micVolume === 100) return { track: raw, stop: () => raw.stop() };
    const context = new AudioContext();
    const volume = context.createGain();
    volume.gain.value = p.micVolume / 100;
    const out = context.createMediaStreamDestination();
    context.createMediaStreamSource(stream).connect(volume).connect(out);
    return {
        track: out.stream.getAudioTracks()[0],
        stop: () => {
            raw.stop();
            context.close();
        },
    };
}
