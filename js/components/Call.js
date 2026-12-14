import { openMic, prefs, savePrefs } from "../prefs.js";

// public address-discovery servers; sound, video and screens go straight between the people in the call
const ICE_SERVERS = [{ urls: "stun:stun.cloudflare.com:3478" }, { urls: "stun:stun.l.google.com:19302" }];
const RING_MS = 40000;
// the three lines of every connection, in this order
const AUDIO = 0;
const CAMERA = 1;
const SCREEN = 2;

const ICONS = {
    mic: "M12 14a3 3 0 0 0 3-3V5a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11z",
    camera: "M4 6h12a1 1 0 0 1 1 1v3.5l4-4v11l-4-4V17a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z",
    screen: "M3 4h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-7v2h3v2H7v-2h3v-2H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zm9 3-4 4h3v4h2v-4h3z",
    hangup: "M12 9c-1.6 0-3.15.25-4.6.72v3.1a1 1 0 0 1-.56.9c-.98.49-1.87 1.12-2.66 1.85a1 1 0 0 1-1.4-.02L.3 13.07a1 1 0 0 1 0-1.41C3.34 8.78 7.46 7 12 7s8.66 1.78 11.7 4.66a1 1 0 0 1 0 1.41l-2.48 2.48a1 1 0 0 1-1.4.02 11.6 11.6 0 0 0-2.67-1.85 1 1 0 0 1-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z",
    phone: "M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.24 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1.02z",
    down: "M7 10l5 5 5-5z",
    up: "M7 14l5-5 5 5z",
    full: "M4 4h6v2H6v4H4zm10 0h6v6h-2V6h-4zM4 14h2v4h4v2H4zm14 0h2v6h-6v-2h4z",
    slash: "M4 3l17 17-1.4 1.4L2.6 4.4z",
};

/** An icon drawn in the text colour; "off" strikes it through. */
const Icon = {
    props: { name: String, off: Boolean },
    data: () => ({ icons: ICONS }),
    template: `<svg class="dc-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path :d="icons[name]"></path><path v-if="off" :d="icons.slash" stroke="var(--icon-gap, #1a1b1e)" stroke-width="1.5"></path></svg>`,
};

/**
 * Voice, video and screen sharing, laid out like Discord's call view.
 * A direct call connects two people; a group call connects everyone who joins to everyone else.
 */
export default {
    components: { Icon },
    props: {
        /** send(to, signal) and room(action, group): both false when the live connection is down */
        send: { type: Function, required: true },
        room: { type: Function, required: true },
        me: { type: String, default: "" },
        avatarOf: { type: Function, required: true },
        hueOf: { type: Function, required: true },
    },
    emits: ["ring", "people"],
    template: `
        <div v-if="state === 'incoming'" class="dc-ring" role="dialog" aria-label="Incoming call">
            <span class="dc-ring-avatar" :style="{ background: colour(from) }"><img v-if="avatarOf(from)" :src="avatarOf(from)" alt=""><b v-else>{{ initial(from) }}</b></span>
            <b>{{ kind === 'group' ? title : from }}</b>
            <small>{{ kind === 'group' ? from + ' started a call' : video ? 'Incoming video call' : 'Incoming voice call' }}</small>
            <div class="dc-ring-actions">
                <button type="button" class="dc-round answer" title="Answer" @click="accept"><Icon name="phone"></Icon></button>
                <button type="button" class="dc-round hang" title="Decline" @click="decline"><Icon name="hangup"></Icon></button>
            </div>
        </div>

        <div v-else-if="state === 'ended'" class="dc-ring" role="status"><small>{{ message }}</small></div>

        <div v-else-if="state && mini" class="dc-mini">
            <button type="button" class="dc-mini-title" title="Back to the call" @click="mini = false"><b>{{ title }}</b><small>{{ label }}</small></button>
            <button type="button" class="dc-round" :class="{ off: muted }" title="Mute" @click="toggleMute"><Icon name="mic" :off="muted"></Icon></button>
            <button type="button" class="dc-round hang" title="Leave call" @click="hangUp"><Icon name="hangup"></Icon></button>
        </div>

        <div v-else-if="state" class="dc-call" role="dialog" aria-label="Call" @click="menu = ''">
            <div class="dc-call-top"><Icon name="phone"></Icon> <b>{{ title }}</b> <small>{{ label }}</small></div>
            <p v-if="notice" class="dc-call-notice">{{ notice }}</p>

            <div class="dc-tiles" :class="{ many: tiles.length > 4 }">
                <div v-for="t in tiles" :key="t.key" class="dc-tile" :class="{ talking: talking[t.name] && !t.screen, screen: t.screen, waiting: t.waiting }" :style="t.picture ? {} : { background: colour(t.name) }">
                    <video v-if="t.picture" :ref="(el) => show(el, t)" autoplay playsinline muted></video>
                    <span v-else class="dc-tile-avatar"><img v-if="avatarOf(t.name)" :src="avatarOf(t.name)" alt=""><b v-else>{{ initial(t.name) }}</b></span>
                    <span v-if="t.screen" class="dc-tile-badge"><span v-if="t.info">{{ t.info }}</span><i>LIVE</i></span>
                    <span class="dc-tile-name">
                        <Icon v-if="t.screen" name="screen"></Icon>
                        <Icon v-else-if="t.muted" name="mic" :off="true"></Icon>
                        {{ t.name }}<template v-if="t.waiting"> &middot; {{ state === 'calling' ? 'ringing' : 'connecting' }}</template>
                    </span>
                </div>
            </div>

            <div class="dc-call-bar" @click.stop>
                <button type="button" class="dc-bar-side" title="Hide the call and keep chatting" @click="mini = true"><Icon name="down"></Icon></button>
                <div class="dc-bar-group">
                    <button type="button" :class="{ off: muted }" :title="muted ? 'Unmute' : 'Mute'" @click="toggleMute"><Icon name="mic" :off="muted"></Icon></button>
                    <button type="button" class="dc-bar-more" title="Choose microphone" @click="openMenu('mic')"><Icon name="up"></Icon></button>
                    <button type="button" :class="{ off: !cameraOn }" :title="cameraOn ? 'Turn camera off' : 'Turn camera on'" @click="toggleCamera"><Icon name="camera" :off="!cameraOn"></Icon></button>
                    <button type="button" class="dc-bar-more" title="Choose camera" @click="openMenu('camera')"><Icon name="up"></Icon></button>
                    <div v-if="menu" class="dc-bar-menu">
                        <button v-for="d in devices" :key="d.id" type="button" :class="{ active: d.id === chosen[menu] }" @click="pick(menu, d.id)">{{ d.label }}</button>
                        <span v-if="!devices.length">No {{ menu === 'mic' ? 'microphone' : 'camera' }} found.</span>
                    </div>
                </div>
                <div class="dc-bar-group">
                    <button type="button" :class="{ live: sharing }" :title="sharing ? 'Stop sharing your screen' : 'Share your screen'" @click="toggleScreen"><Icon name="screen"></Icon></button>
                </div>
                <button type="button" class="dc-bar-hang" title="Leave call" @click="hangUp"><Icon name="hangup"></Icon></button>
                <button type="button" class="dc-bar-side right" title="Full screen" @click="fullScreen"><Icon name="full"></Icon></button>
            </div>
        </div>
    `,
    data: () => ({
        state: "", // "", calling, incoming, active, ended
        kind: "direct",
        title: "",
        from: "",
        video: false,
        mini: false,
        muted: false,
        cameraOn: false,
        sharing: false,
        screenInfo: "",
        seconds: 0,
        message: "",
        notice: "",
        menu: "",
        devices: [],
        chosen: { mic: "", camera: "" },
        peers: [], // { name, connected, muted, camera, screen, info, tick }
        talking: {},
    }),
    computed: {
        label() {
            if (this.state === "calling") return "Calling...";
            if (this.kind === "group" && !this.peers.length) return "Waiting for others to join";
            if (this.kind === "direct" && !this.peers.some((p) => p.connected)) return "Connecting...";
            return `${Math.floor(this.seconds / 60)}:${String(this.seconds % 60).padStart(2, "0")}`;
        },
        /** Shared screens first, then everyone's tile (me, then the others). */
        tiles() {
            const screens = [];
            const people = [];
            if (this.sharing) screens.push({ key: "s:me", name: this.me, screen: true, picture: "screen", own: true, info: this.screenInfo });
            people.push({ key: "me", name: this.me, muted: this.muted, picture: this.cameraOn ? "camera" : "", own: true, tick: 0 });
            for (const p of this.peers) {
                if (p.screen) screens.push({ key: `s:${p.name}`, name: p.name, screen: true, picture: "screen", info: p.info, tick: p.tick });
                people.push({ key: p.name, name: p.name, muted: p.muted, picture: p.camera ? "camera" : "", waiting: !p.connected, tick: p.tick });
            }
            return [...screens, ...people];
        },
    },
    created() {
        this.links = {}; // name -> connection and media; kept out of Vue's reactivity
        this.meters = {};
    },
    beforeUnmount() {
        if (this.busy()) this.leave();
        this.cleanUp();
    },
    methods: {
        busy() {
            return !!this.state && this.state !== "ended";
        },
        colour(name) {
            return `hsl(${this.hueOf(name || "?")}, 45%, 62%)`;
        },
        initial: (name) => (name || "?").charAt(0).toUpperCase(),
        signal(to, data) {
            return this.send(to, { ...data, callId: this.callId, ...(this.kind === "group" ? { group: this.group } : {}) });
        },
        reset(kind, title) {
            this.cleanUp();
            Object.assign(this, { kind, title, from: "", mini: false, muted: false, cameraOn: false, sharing: false, seconds: 0, message: "", notice: "", menu: "", peers: [], talking: {} });
            this.links = {};
            this.meters = {};
            this.offer = null;
            this.group = "";
        },

        // ---------- starting and answering ----------
        async start(user, video) {
            if (this.busy()) return;
            this.reset("direct", user);
            this.callId = crypto.randomUUID();
            this.state = "calling";
            const id = this.callId;
            if (!(await this.openMedia(video))) return;
            const link = this.addPeer(user);
            this.outgoing(link);
            const offer = await link.pc.createOffer();
            await link.pc.setLocalDescription(offer);
            if (this.callId !== id || !this.busy()) return;
            if (!this.signal(user, { kind: "offer", sdp: offer.sdp, video })) return this.end("Not connected to the chat server. Try again in a moment.");
            this.ringTimer = setTimeout(() => {
                this.signal(user, { kind: "hangup" });
                this.end("No answer.");
            }, RING_MS);
        },
        /** Start or join a group's call. The others already in it are then connected one by one. */
        async join(group, title, video) {
            if (this.busy() && this.state !== "incoming") return;
            this.reset("group", title);
            this.group = group;
            this.callId = crypto.randomUUID();
            this.state = "active";
            const id = this.callId;
            if (!(await this.openMedia(video))) return;
            if (this.callId !== id) return;
            if (!this.room("join", group)) return this.end("Not connected to the chat server. Try again in a moment.");
            this.startClock();
        },
        async accept() {
            clearTimeout(this.ringTimer);
            if (this.kind === "group") return this.join(this.group, this.title, false);
            const { from, offer, video, callId } = this;
            this.state = "active";
            if (!(await this.openMedia(video))) {
                this.send(from, { kind: "reject", callId });
                return;
            }
            const link = this.addPeer(from);
            await this.answer(link, offer);
            this.startClock();
        },
        decline() {
            if (this.kind === "direct") this.signal(this.from, { kind: "reject" });
            this.end("");
        },
        leave() {
            if (this.kind === "group") this.room("leave", this.group);
            else if (this.state === "incoming") this.signal(this.from, { kind: "reject" });
            else this.signal(this.title, { kind: "hangup" });
        },
        hangUp() {
            this.leave();
            this.end("");
        },

        // ---------- media ----------
        /** Asks for the microphone (and camera). False when refused or the call was dropped meanwhile. */
        async openMedia(video) {
            const id = this.callId;
            const { mic, camera } = prefs();
            this.chosen = { mic, camera };
            let input;
            try {
                input = await openMic();
            } catch {
                if (this.callId === id) this.end("Could not use your microphone. Allow it and try again.");
                return false;
            }
            if (this.callId !== id || !this.busy()) {
                input.stop();
                return false;
            }
            this.useMic(input);
            if (video) await this.cameraStart();
            return this.callId === id;
        },
        useMic(input) {
            this.micStop?.();
            this.micStop = input.stop;
            this.mic = input.track;
            this.mic.enabled = !this.muted;
            this.replaceAll(AUDIO, this.mic);
            this.watchVoice(this.me, this.mic);
        },
        async cameraStart() {
            const id = this.callId;
            try {
                const device = this.chosen.camera ? { deviceId: { ideal: this.chosen.camera } } : true;
                const stream = await navigator.mediaDevices.getUserMedia({ video: device });
                if (this.callId !== id || !this.busy()) return stream.getTracks().forEach((t) => t.stop());
                this.cam?.stop();
                this.cam = stream.getVideoTracks()[0];
                this.camStream = new MediaStream([this.cam]);
                this.cameraOn = true;
                this.replaceAll(CAMERA, this.cam);
            } catch {
                this.notice = "Could not use your camera.";
            }
        },
        async toggleCamera() {
            if (this.cameraOn) {
                this.cam?.stop();
                this.cam = null;
                this.cameraOn = false;
                this.replaceAll(CAMERA, null);
            } else await this.cameraStart();
            this.tellState();
        },
        async toggleScreen() {
            if (this.sharing) return this.screenStop();
            const id = this.callId;
            try {
                const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false });
                if (this.callId !== id || !this.busy()) return stream.getTracks().forEach((t) => t.stop());
                this.display = stream.getVideoTracks()[0];
                this.displayStream = new MediaStream([this.display]);
                const { height, frameRate } = this.display.getSettings();
                this.screenInfo = height ? `${height}P ${Math.round(frameRate || 30)} FPS` : "";
                this.display.onended = () => this.screenStop();
                this.sharing = true;
                this.replaceAll(SCREEN, this.display);
                this.tellState();
            } catch {
                // the picker was closed
            }
        },
        screenStop() {
            this.display?.stop();
            this.display = null;
            this.sharing = false;
            this.replaceAll(SCREEN, null);
            this.tellState();
        },
        toggleMute() {
            this.muted = !this.muted;
            if (this.mic) this.mic.enabled = !this.muted;
            this.tellState();
        },
        async openMenu(which) {
            if (this.menu === which) return (this.menu = "");
            const all = await navigator.mediaDevices.enumerateDevices();
            const kind = which === "mic" ? "audioinput" : "videoinput";
            this.devices = all.filter((d) => d.kind === kind && d.deviceId).map((d, i) => ({ id: d.deviceId, label: d.label || `${which === "mic" ? "Microphone" : "Camera"} ${i + 1}` }));
            this.menu = which;
        },
        async pick(which, id) {
            this.chosen = { ...this.chosen, [which]: id };
            savePrefs({ [which]: id });
            this.menu = "";
            if (which === "camera") {
                await this.cameraStart();
                return this.tellState();
            }
            try {
                const input = await openMic();
                if (!this.busy()) return input.stop();
                this.useMic(input);
            } catch {
                this.notice = "Could not use that microphone.";
            }
        },
        fullScreen() {
            if (document.fullscreenElement) document.exitFullscreen();
            else document.querySelector(".dc-call")?.requestFullscreen();
        },
        /** Puts the right picture into a tile's video element. */
        show(el, tile) {
            if (!el) return;
            const link = this.links[tile.name];
            const stream = tile.own ? (tile.screen ? this.displayStream : this.camStream) : tile.screen ? link?.screen : link?.camera;
            if (stream && el.srcObject !== stream) {
                el.srcObject = stream;
                el.play?.().catch(() => {});
            }
        },

        // ---------- connections ----------
        addPeer(name) {
            this.removePeer(name);
            const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
            const link = { name, pc, pending: [], channel: pc.createDataChannel("state", { negotiated: true, id: 0 }) };
            this.$emit("people", [name]);
            this.links[name] = link;
            this.peers.push({ name, connected: false, muted: false, camera: false, screen: false, info: "", tick: 0 });
            pc.onicecandidate = (e) => {
                if (e.candidate) this.signal(name, { kind: "ice", candidate: e.candidate.toJSON() });
            };
            pc.ontrack = (e) => {
                const line = pc.getTransceivers().indexOf(e.transceiver);
                const stream = new MediaStream([e.track]);
                if (line === AUDIO) {
                    link.sound = new Audio();
                    link.sound.srcObject = stream;
                    const { outVolume, speaker } = prefs();
                    link.sound.volume = Math.min(outVolume, 100) / 100;
                    if (speaker) link.sound.setSinkId?.(speaker).catch(() => {});
                    link.sound.play().catch(() => {});
                    this.watchVoice(name, e.track);
                } else if (line === CAMERA) link.camera = stream;
                else link.screen = stream;
                this.update(name, {});
            };
            link.channel.onopen = () => this.tellState(link);
            link.channel.onmessage = (e) => {
                try {
                    const s = JSON.parse(e.data);
                    this.update(name, { muted: !!s.muted, camera: !!s.camera, screen: !!s.screen, info: String(s.info || "").slice(0, 20) });
                } catch {}
            };
            pc.onconnectionstatechange = () => {
                if (this.links[name] !== link) return;
                if (pc.connectionState === "connected") {
                    clearTimeout(this.ringTimer);
                    if (this.state === "calling") this.state = "active";
                    this.startClock();
                    this.update(name, { connected: true });
                } else if (pc.connectionState === "failed") {
                    if (this.kind === "direct") {
                        this.signal(name, { kind: "hangup" });
                        this.end("The call could not connect on this network.");
                    } else {
                        this.removePeer(name);
                        this.notice = `Could not connect to ${name} on this network.`;
                    }
                }
            };
            return link;
        },
        /** The side that makes the offer creates the three lines. */
        outgoing(link) {
            const audio = link.pc.addTransceiver(this.mic, { direction: "sendrecv" });
            const camera = link.pc.addTransceiver("video", { direction: "sendrecv" });
            const screen = link.pc.addTransceiver("video", { direction: "sendrecv" });
            link.lines = [audio, camera, screen];
            if (this.cam) camera.sender.replaceTrack(this.cam);
            if (this.display) screen.sender.replaceTrack(this.display);
        },
        /** The other side fills in the lines the offer brought. */
        async answer(link, sdp) {
            await link.pc.setRemoteDescription({ type: "offer", sdp });
            link.lines = link.pc.getTransceivers();
            const mine = [this.mic, this.cam, this.display];
            for (let i = 0; i < link.lines.length; i++) {
                link.lines[i].direction = "sendrecv";
                if (mine[i]) await link.lines[i].sender.replaceTrack(mine[i]);
            }
            await this.addPending(link);
            const answer = await link.pc.createAnswer();
            await link.pc.setLocalDescription(answer);
            this.signal(link.name, { kind: "answer", sdp: answer.sdp });
        },
        async addPending(link) {
            for (const candidate of link.pending.splice(0)) await link.pc.addIceCandidate(candidate).catch(() => {});
        },
        replaceAll(line, track) {
            for (const link of Object.values(this.links)) link.lines?.[line]?.sender.replaceTrack(track).catch(() => {});
        },
        tellState(only) {
            const state = JSON.stringify({ muted: this.muted, camera: this.cameraOn, screen: this.sharing, info: this.screenInfo });
            for (const link of only ? [only] : Object.values(this.links)) if (link.channel.readyState === "open") link.channel.send(state);
        },
        update(name, changes) {
            const peer = this.peers.find((p) => p.name === name);
            if (peer) Object.assign(peer, changes, { tick: peer.tick + 1 });
        },
        removePeer(name) {
            const link = this.links[name];
            if (!link) return;
            delete this.links[name];
            link.pc.close();
            link.sound?.pause();
            this.meters[name]?.source.disconnect();
            delete this.meters[name];
            this.peers = this.peers.filter((p) => p.name !== name);
        },

        // ---------- green outline on whoever is talking ----------
        watchVoice(name, track) {
            this.ears ||= new AudioContext();
            this.ears.resume?.();
            this.meters[name]?.source.disconnect();
            const source = this.ears.createMediaStreamSource(new MediaStream([track]));
            const analyser = this.ears.createAnalyser();
            analyser.fftSize = 512;
            source.connect(analyser);
            this.meters[name] = { source, analyser, data: new Float32Array(analyser.fftSize) };
            this.listener ||= setInterval(() => {
                const talking = {};
                for (const [who, m] of Object.entries(this.meters)) {
                    m.analyser.getFloatTimeDomainData(m.data);
                    const loud = Math.sqrt(m.data.reduce((sum, v) => sum + v * v, 0) / m.data.length) > 0.02;
                    talking[who] = loud && !(who === this.me && this.muted);
                }
                if (Object.keys(talking).some((who) => talking[who] !== this.talking[who])) this.talking = talking;
            }, 150);
        },

        // ---------- messages from the server ----------
        /** A set-up message from one person. */
        async receive({ from, signal }) {
            if (signal.kind === "offer") {
                if (signal.group) {
                    // someone joining the group call I am in
                    if (this.kind !== "group" || signal.group !== this.group || this.state !== "active") return;
                    return this.answer(this.addPeer(from), signal.sdp);
                }
                if (this.busy()) return this.send(from, { kind: "busy", callId: signal.callId });
                this.reset("direct", from);
                this.callId = signal.callId;
                this.from = from;
                this.video = !!signal.video;
                this.offer = signal.sdp;
                this.state = "incoming";
                this.$emit("ring", from);
                this.ringTimer = setTimeout(() => this.end("Missed call."), RING_MS);
                return;
            }
            if (!this.busy()) return;
            const group = this.kind === "group";
            if (group ? signal.group !== this.group : signal.callId !== this.callId) return;
            const link = this.links[from];
            if (signal.kind === "answer" && link && !link.pc.remoteDescription) {
                clearTimeout(this.ringTimer);
                if (this.state === "calling") this.state = "active";
                await link.pc.setRemoteDescription({ type: "answer", sdp: signal.sdp });
                await this.addPending(link);
            } else if (signal.kind === "ice" && link) {
                if (link.pc.remoteDescription) await link.pc.addIceCandidate(signal.candidate).catch(() => {});
                else link.pending.push(signal.candidate);
            } else if (group) return;
            else if (signal.kind === "hangup") this.end("Call ended.");
            else if (signal.kind === "reject") this.end("Call declined.");
            else if (signal.kind === "busy") this.end(`${this.title} is in another call.`);
            else if (signal.kind === "unavailable") this.end(`${this.title} does not have the app open.`);
            else if (signal.kind === "denied") this.end(signal.error || "You can't call this user.");
            else if (signal.kind === "elsewhere" && this.state === "incoming") this.end("Answered on another device.");
        },
        /** Who is coming and going in group calls. */
        async receiveRoom({ action, group, user, peers, from, name, error }) {
            if (action === "ringing") {
                if (this.busy()) return;
                this.reset("group", name || "Group call");
                this.group = group;
                this.from = from;
                this.state = "incoming";
                this.$emit("ring", from);
                this.ringTimer = setTimeout(() => this.end(""), RING_MS);
                return;
            }
            if (this.kind !== "group" || group !== this.group || !this.busy()) return;
            if (action === "joined") {
                for (const peer of peers) {
                    const link = this.addPeer(peer);
                    this.outgoing(link);
                    const offer = await link.pc.createOffer();
                    await link.pc.setLocalDescription(offer);
                    this.signal(peer, { kind: "offer", sdp: offer.sdp });
                }
            } else if (action === "exit") this.removePeer(user);
            else if (action === "denied") this.end(error || "You can't join this call.");
        },
        /** The live connection came back: rejoin the group call, the server forgot us. */
        reconnected() {
            if (this.kind !== "group" || this.state !== "active") return;
            Object.keys(this.links).forEach((name) => this.removePeer(name));
            this.room("join", this.group);
        },

        startClock() {
            this.clock ||= setInterval(() => this.seconds++, 1000);
        },
        cleanUp() {
            clearTimeout(this.ringTimer);
            clearTimeout(this.hideTimer);
            clearInterval(this.clock);
            clearInterval(this.listener);
            this.clock = this.listener = null;
            Object.keys(this.links || {}).forEach((name) => this.removePeer(name));
            this.micStop?.();
            this.micStop = null;
            this.cam?.stop();
            this.display?.stop();
            this.mic = this.cam = this.display = this.camStream = this.displayStream = null;
            this.ears?.close?.();
            this.ears = null;
            this.meters = {};
            if (document.fullscreenElement) document.exitFullscreen();
        },
        /** Stops the call; a message stays on screen for a few seconds. */
        end(message) {
            this.cleanUp();
            this.message = message;
            this.state = message ? "ended" : "";
            if (message) this.hideTimer = setTimeout(() => (this.state = ""), 4000);
        },
    },
};
