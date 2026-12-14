import { micConstraints, prefs, savePrefs } from "../prefs.js";

const BARS = 40;

/** Full-screen settings, laid out like Discord's. */
export default {
    props: {
        app: { type: Boolean, default: false },
        username: { type: String, default: "" },
        me: { type: Object, default: null },
        avatar: { type: String, default: "" },
        hue: { type: Number, default: 200 },
        notifyOn: { type: Boolean, default: false },
        soundMuted: { type: Boolean, default: false },
        textSize: { type: Number, default: 15 },
    },
    emits: ["close", "edit-profile", "logout", "codes", "toggle-notify", "toggle-sound", "text-size"],
    template: `
        <div class="dc-settings" role="dialog" aria-label="Settings" tabindex="-1" @keydown.esc="$emit('close')">
            <nav class="dc-set-nav">
                <div class="dc-set-me">
                    <span class="dc-set-avatar" :style="{ background: 'hsl(' + hue + ', 45%, 55%)' }"><img v-if="avatar" :src="avatar" alt=""><b v-else>{{ (username || '?').charAt(0).toUpperCase() }}</b></span>
                    <span><b>{{ username || 'Guest' }}</b><small>{{ username ? 'Signed in' : 'Not logged in' }}</small></span>
                </div>
                <template v-for="group in groups" :key="group.title">
                    <p>{{ group.title }}</p>
                    <button v-for="s in group.items" :key="s.id" type="button" :class="{ active: section === s.id }" @click="open(s.id)">{{ s.label }}</button>
                </template>
                <button v-if="username" type="button" class="danger" @click="$emit('logout')">Log out</button>
            </nav>

            <div class="dc-set-main">
                <div class="dc-set-head">
                    <b>{{ title }}</b>
                    <button type="button" title="Close (Esc)" @click="$emit('close')">&#10005;</button>
                </div>
                <div class="dc-set-body">
                    <template v-if="section === 'account'">
                        <h2>My Account</h2>
                        <template v-if="username">
                            <p>Username: <b>{{ username }}</b></p>
                            <p v-if="me && me.created" class="dc-set-hint">Member since {{ new Date(me.created).toLocaleDateString() }}</p>
                            <button type="button" class="dc-btn" @click="$emit('edit-profile')">Edit profile</button>
                        </template>
                        <p v-else class="dc-set-hint">Log in from the chat to see your account.</p>
                    </template>

                    <template v-else-if="section === 'voice'">
                        <h2>Voice</h2>
                        <p v-if="deviceError" class="dc-set-error">{{ deviceError }}</p>
                        <div class="dc-set-two">
                            <label>Microphone
                                <select :value="p.mic" @change="set({ mic: $event.target.value })">
                                    <option value="">System default</option>
                                    <option v-for="d in mics" :key="d.id" :value="d.id">{{ d.label }}</option>
                                </select>
                            </label>
                            <label>Speaker
                                <select :value="p.speaker" @change="set({ speaker: $event.target.value })">
                                    <option value="">System default</option>
                                    <option v-for="d in speakers" :key="d.id" :value="d.id">{{ d.label }}</option>
                                </select>
                            </label>
                            <label>Microphone volume: {{ p.micVolume }}%
                                <input type="range" min="0" max="200" :value="p.micVolume" @input="set({ micVolume: Number($event.target.value) })">
                            </label>
                            <label>Speaker volume: {{ p.outVolume }}%
                                <input type="range" min="0" max="100" :value="p.outVolume" @input="set({ outVolume: Number($event.target.value) })">
                            </label>
                        </div>
                        <div class="dc-set-test">
                            <button type="button" class="dc-btn" @click="testing ? stopTest() : testMic()">{{ testing ? 'Stop test' : 'Mic test' }}</button>
                            <div class="dc-meter" role="meter" aria-label="Microphone level"><i v-for="n in bars" :key="n" :class="{ on: n <= level }"></i></div>
                        </div>
                        <h3>Input profile</h3>
                        <label v-for="o in profiles" :key="o.id" class="dc-radio">
                            <input type="radio" name="profile" :checked="p.profile === o.id" @change="set({ profile: o.id })">
                            <span><b>{{ o.name }}</b><small>{{ o.text }}</small></span>
                        </label>
                        <template v-if="p.profile === 'custom'">
                            <label v-for="t in toggles" :key="t.id" class="dc-switchrow">
                                <span><b>{{ t.name }}</b><small>{{ t.text }}</small></span>
                                <input type="checkbox" class="dc-toggle" :checked="p[t.id]" @change="set({ [t.id]: $event.target.checked })">
                            </label>
                        </template>
                        <p class="dc-set-hint">Changes apply from your next call.</p>
                    </template>

                    <template v-else-if="section === 'camera'">
                        <h2>Camera</h2>
                        <p v-if="deviceError" class="dc-set-error">{{ deviceError }}</p>
                        <label>Camera
                            <select :value="p.camera" @change="set({ camera: $event.target.value })">
                                <option value="">System default</option>
                                <option v-for="d in cameras" :key="d.id" :value="d.id">{{ d.label }}</option>
                            </select>
                        </label>
                        <div class="dc-set-preview"><video v-show="previewing" ref="preview" autoplay muted playsinline></video></div>
                        <button type="button" class="dc-btn" @click="previewing ? stopPreview() : startPreview()">{{ previewing ? 'Stop preview' : 'Test video' }}</button>
                    </template>

                    <template v-else-if="section === 'notifications'">
                        <h2>Notifications</h2>
                        <label class="dc-switchrow">
                            <span><b>Desktop notifications</b><small>Direct messages, mentions and calls while you are elsewhere.</small></span>
                            <input type="checkbox" class="dc-toggle" :checked="notifyOn" @change="$emit('toggle-notify')">
                        </label>
                        <label class="dc-switchrow">
                            <span><b>Ping sound</b><small>A short sound for new messages that concern you.</small></span>
                            <input type="checkbox" class="dc-toggle" :checked="!soundMuted" @change="$emit('toggle-sound')">
                        </label>
                    </template>

                    <template v-else-if="section === 'appearance'">
                        <h2>Appearance</h2>
                        <label>Message text size: {{ textSize }}px
                            <input type="range" min="12" max="22" :value="textSize" @input="$emit('text-size', Number($event.target.value))">
                        </label>
                        <p class="dc-msg-text dc-set-sample">This is how messages will look.</p>
                    </template>

                    <template v-else-if="section === 'keys'">
                        <h2>Keybinds</h2>
                        <p v-for="k in keys" :key="k[0]" class="dc-set-key"><kbd>{{ k[0] }}</kbd> {{ k[1] }}</p>
                    </template>

                    <template v-else-if="section === 'app'">
                        <h2>App</h2>
                        <template v-if="host">
                            <label class="dc-switchrow">
                                <span><b>Start with Windows</b><small>Opens hidden next to the clock when you sign in to Windows.</small></span>
                                <input type="checkbox" class="dc-toggle" :checked="host.startup" @change="tell('startup', $event.target.checked)">
                            </label>
                            <label class="dc-switchrow">
                                <span><b>Close to the tray</b><small>Clicking X keeps the chat running next to the clock.</small></span>
                                <input type="checkbox" class="dc-toggle" :checked="host.tray" @change="tell('tray', $event.target.checked)">
                            </label>
                            <label class="dc-switchrow">
                                <span><b>Always on top</b><small>Keeps the chat above other windows.</small></span>
                                <input type="checkbox" class="dc-toggle" :checked="host.top" @change="tell('top', $event.target.checked)">
                            </label>
                            <p class="dc-set-hint">a101 Chat {{ host.version }}</p>
                        </template>
                        <p v-else class="dc-set-hint">Install the newest a101 Chat program to change these here.</p>
                    </template>

                    <template v-else-if="section === 'nitro'">
                        <h2>Nitro</h2>
                        <p>Have a code? Redeem it for Nitro.</p>
                        <button type="button" class="dc-btn" @click="$emit('codes')">{{ me && me.role === 'a101' ? 'Nitro codes' : 'Redeem code' }}</button>
                    </template>
                </div>
            </div>
        </div>
    `,
    data: () => ({
        section: "account",
        p: prefs(),
        mics: [],
        speakers: [],
        cameras: [],
        deviceError: "",
        testing: false,
        level: 0,
        bars: BARS,
        previewing: false,
        host: null,
        profiles: [
            { id: "isolation", name: "Voice isolation", text: "Cuts noise and echo, so mostly your voice comes through." },
            { id: "studio", name: "Studio", text: "The plain microphone, with no processing." },
            { id: "custom", name: "Custom", text: "Choose each setting yourself." },
        ],
        toggles: [
            { id: "noise", name: "Noise suppression", text: "Removes background noise." },
            { id: "echo", name: "Echo cancellation", text: "Stops your speakers being picked up again." },
            { id: "gain", name: "Automatic input level", text: "Evens out quiet and loud speech." },
        ],
        keys: [
            ["Ctrl + K", "Jump to a channel or person"],
            ["Enter", "Send a message"],
            ["Esc", "Close settings or the jump box"],
            ["Ctrl + + / -", "Zoom in or out"],
            ["F5", "Reload the app"],
        ],
    }),
    computed: {
        groups() {
            const user = [{ id: "account", label: "My Account" }, { id: "nitro", label: "Nitro" }];
            // voice, camera and shortcuts belong to the app's calls and keys, so the website leaves them out
            const appOnly = (items) => (this.app ? items : []);
            const experience = [
                ...appOnly([{ id: "voice", label: "Voice" }, { id: "camera", label: "Camera" }]),
                { id: "notifications", label: "Notifications" },
                { id: "appearance", label: "Appearance" },
                ...appOnly([{ id: "keys", label: "Keybinds" }, { id: "app", label: "App" }]),
            ];
            return [{ title: "User", items: user }, { title: "Experience", items: experience }];
        },
        title() {
            return this.groups.flatMap((g) => g.items).find((s) => s.id === this.section)?.label || "Settings";
        },
    },
    mounted() {
        this.$el.focus();
        // the Windows program keeps a few settings of its own and talks to the page about them
        const bridge = window.chrome?.webview;
        if (this.app && bridge) {
            this.onHost = (e) => {
                if (e.data?.type === "host") this.host = e.data;
            };
            bridge.addEventListener("message", this.onHost);
            bridge.postMessage("get");
        }
    },
    beforeUnmount() {
        this.stopTest();
        this.stopPreview();
        if (this.onHost) window.chrome.webview.removeEventListener("message", this.onHost);
    },
    methods: {
        set(changes) {
            this.p = savePrefs(changes);
            if (this.testing) this.testMic();
            if (this.previewing) this.startPreview();
        },
        tell(key, on) {
            window.chrome.webview.postMessage(`${key}=${on ? 1 : 0}`);
        },
        async open(section) {
            this.stopTest();
            this.stopPreview();
            this.section = section;
            this.deviceError = "";
            if (section === "voice" || section === "camera") await this.loadDevices(section === "camera");
        },
        /** Device names are only shown after the browser engine has been allowed to use one. */
        async loadDevices(video) {
            try {
                let all = await navigator.mediaDevices.enumerateDevices();
                if (!all.some((d) => d.kind === (video ? "videoinput" : "audioinput") && d.label)) {
                    const stream = await navigator.mediaDevices.getUserMedia(video ? { video: true } : { audio: true });
                    stream.getTracks().forEach((t) => t.stop());
                    all = await navigator.mediaDevices.enumerateDevices();
                }
                const named = (kind, word) => all.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== "default").map((d, i) => ({ id: d.deviceId, label: d.label || `${word} ${i + 1}` }));
                this.mics = named("audioinput", "Microphone");
                this.speakers = named("audiooutput", "Speaker");
                this.cameras = named("videoinput", "Camera");
            } catch {
                this.deviceError = video ? "No camera could be opened." : "No microphone could be opened.";
            }
        },
        async testMic() {
            this.stopTest();
            this.testing = true;
            try {
                const stream = await navigator.mediaDevices.getUserMedia({ audio: micConstraints(this.p) });
                if (!this.testing) return stream.getTracks().forEach((t) => t.stop());
                this.testStream = stream;
                this.context = new AudioContext();
                const analyser = this.context.createAnalyser();
                analyser.fftSize = 512;
                this.context.createMediaStreamSource(stream).connect(analyser);
                const data = new Float32Array(analyser.fftSize);
                this.meter = setInterval(() => {
                    analyser.getFloatTimeDomainData(data);
                    const loud = Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length) * (this.p.micVolume / 100);
                    this.level = Math.min(BARS, Math.round(loud * 160));
                }, 80);
            } catch {
                this.testing = false;
                this.deviceError = "No microphone could be opened.";
            }
        },
        stopTest() {
            this.testing = false;
            clearInterval(this.meter);
            this.testStream?.getTracks().forEach((t) => t.stop());
            this.testStream = null;
            this.context?.close();
            this.context = null;
            this.level = 0;
        },
        async startPreview() {
            this.stopPreview();
            this.previewing = true;
            try {
                const stream = await navigator.mediaDevices.getUserMedia({ video: this.p.camera ? { deviceId: { ideal: this.p.camera } } : true });
                if (!this.previewing) return stream.getTracks().forEach((t) => t.stop());
                this.previewStream = stream;
                this.$refs.preview.srcObject = stream;
            } catch {
                this.previewing = false;
                this.deviceError = "No camera could be opened.";
            }
        },
        stopPreview() {
            this.previewing = false;
            this.previewStream?.getTracks().forEach((t) => t.stop());
            this.previewStream = null;
        },
    },
};
