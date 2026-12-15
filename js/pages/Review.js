import { store } from "../main.js";

const API = "/api/chat/records";

/** The list owner looks at submitted records here. Accepting one puts it on the list right away. */
export default {
    template: `
        <main class="page-account page-review">
            <div class="review-card">
                <h1>Review submissions</h1>
                <p v-if="!store.isStaff">Only the list owner can see this page.</p>
                <template v-else>
                    <div class="review-bar">
                        <span class="review-count">{{ records.length }} submission(s)</span>
                        <div class="review-tabs">
                            <button v-for="s in statuses" :key="s" type="button" :class="{ active: status === s }" @click="open(s)">
                                {{ s }}<template v-if="s === 'pending' && store.pending"> ({{ store.pending }})</template>
                            </button>
                        </div>
                        <button type="button" class="review-btn" @click="open(status)">Refresh</button>
                    </div>
                    <p v-if="error" class="account-error">{{ error }}</p>
                    <p v-if="loaded && !records.length" class="review-empty">Nothing here.</p>
                    <div v-for="r in records" :key="r.id" class="review-item" :class="r.status">
                        <div class="review-text">
                            <b>{{ r.user }} &middot; {{ r.levelName }} &middot; {{ r.percent }}%</b>
                            <span v-if="r.newLevel">New level, not on the list yet &middot; GD ID {{ r.newLevel.id }} &middot; by {{ r.newLevel.creator }}</span>
                            <a :href="r.link" target="_blank" rel="noopener noreferrer">{{ r.link }}</a>
                            <span>{{ r.device }} &middot; {{ r.hz }}Hz &middot; {{ new Date(r.time).toLocaleString() }} &middot; {{ r.status }}</span>
                            <span v-if="r.note">Note: {{ r.note }}</span>
                            <span v-if="r.status === 'accepted' && !r.newLevel">Live on the list now.</span>
                            <span v-if="r.status === 'accepted' && r.newLevel">Accepted. It goes live once the level is added to the list.</span>
                            <span v-if="r.status === 'rejected' && r.reason">Reason: {{ r.reason }}</span>
                        </div>
                        <div class="review-actions">
                            <button v-if="r.status === 'pending'" type="button" class="review-btn" :disabled="busy" @click="decide(r, 'accept')">Accept</button>
                            <button v-if="r.status === 'pending'" type="button" class="review-btn ghost" :disabled="busy" @click="decide(r, 'reject')">Reject</button>
                            <button v-if="r.status === 'accepted'" type="button" class="review-btn ghost" :disabled="busy" @click="decide(r, 'reject')">{{ r.newLevel ? 'Undo' : 'Take off the list' }}</button>
                        </div>
                    </div>
                </template>
            </div>
        </main>
    `,
    data: () => ({ store, statuses: ["pending", "accepted", "rejected"], status: "pending", records: [], loaded: false, error: "", busy: false }),
    mounted() {
        if (store.isStaff) this.open("pending");
    },
    watch: {
        "store.isStaff"(yes) {
            if (yes) this.open("pending");
        },
    },
    methods: {
        headers() {
            return { "content-type": "application/json", authorization: `Bearer ${store.token}` };
        },
        async open(status) {
            this.status = status;
            this.error = "";
            try {
                const res = await fetch(`${API}?status=${status}`, { headers: this.headers(), cache: "no-store" });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) this.error = data.error || "Could not load.";
                else {
                    this.records = data.records;
                    store.pending = data.pending;
                }
            } catch {
                this.error = "Could not reach the site.";
            }
            this.loaded = true;
        },
        async decide(record, action) {
            const asking = action === "reject" ? (record.status === "accepted" ? "Why is it coming off the list? (you can leave it empty)" : "Why? (the player will see this, you can leave it empty)") : null;
            const reason = asking ? window.prompt(asking, "") : "";
            if (reason === null) return;
            this.busy = true;
            try {
                const res = await fetch(API, { method: "POST", headers: this.headers(), body: JSON.stringify({ action, id: record.id, reason }) });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) this.error = data.error || "That did not work.";
            } catch {
                this.error = "Could not reach the site.";
            }
            this.busy = false;
            await this.open(this.status);
        },
    },
};
