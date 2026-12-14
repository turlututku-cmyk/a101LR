const API = "/api/chat/forum";
const STATUSES = ["open", "planned", "added", "declined"];

/** The #suggestions channel: a forum where every suggestion is a post with votes and replies. */
export default {
    props: {
        auth: { type: Function, required: true },
        username: { type: String, default: "" },
        isMod: { type: Boolean, default: false },
    },
    template: `
        <section class="dc-forum">
            <header class="dc-header">
                <span class="dc-hash">&#128161;</span>
                <span class="dc-header-name">suggestions</span>
                <span class="dc-divider"></span>
                <span class="dc-topic">Send your ideas for the list and the site.</span>
            </header>
            <div class="dc-forum-body">
                <p v-if="error" class="dc-forum-error">{{ error }}</p>

                <template v-if="!post">
                    <div class="dc-forum-bar">
                        <button v-if="username" type="button" class="dc-btn" @click="writing = !writing">{{ writing ? 'Cancel' : 'New suggestion' }}</button>
                        <span v-else>Log in to post and vote.</span>
                        <span class="dc-tabs">
                            <button type="button" :class="{ active: sort === 'new' }" @click="sort = 'new'">Newest</button>
                            <button type="button" :class="{ active: sort === 'top' }" @click="sort = 'top'">Top</button>
                        </span>
                    </div>
                    <form v-if="writing && username" class="dc-forum-form" @submit.prevent="create">
                        <input type="text" v-model="title" maxlength="80" placeholder="Title" aria-label="Title">
                        <textarea v-model="body" maxlength="1000" rows="4" placeholder="Describe your suggestion" aria-label="Your suggestion"></textarea>
                        <button type="submit" class="dc-btn" :disabled="busy || title.trim().length < 4 || !body.trim()">Post</button>
                    </form>
                    <p v-if="loaded && !posts.length" class="dc-forum-empty">No suggestions yet. Be the first!</p>
                    <article v-for="p in sorted" :key="p.id" class="dc-post">
                        <div class="dc-votes">
                            <button type="button" title="Upvote" :class="{ on: p.mine === 1 }" :disabled="!username" @click="vote(p, 1)">&#9650;</button>
                            <b>{{ p.up - p.down }}</b>
                            <button type="button" title="Downvote" :class="{ on: p.mine === -1 }" :disabled="!username" @click="vote(p, -1)">&#9660;</button>
                        </div>
                        <button type="button" class="dc-post-main" @click="open(p.id)">
                            <span class="dc-post-title"><b>{{ p.title }}</b> <span class="dc-tag" :class="p.status">{{ p.status }}</span></span>
                            <span class="dc-post-text">{{ p.body }}</span>
                            <small>{{ p.by }} &middot; {{ when(p.time) }} &middot; {{ p.replies }} {{ p.replies === 1 ? 'reply' : 'replies' }}</small>
                        </button>
                    </article>
                </template>

                <template v-else>
                    <button type="button" class="dc-forum-back" @click="close">&#8592; All suggestions</button>
                    <article class="dc-post open">
                        <div class="dc-votes">
                            <button type="button" title="Upvote" :class="{ on: post.mine === 1 }" :disabled="!username" @click="vote(post, 1)">&#9650;</button>
                            <b>{{ post.up - post.down }}</b>
                            <button type="button" title="Downvote" :class="{ on: post.mine === -1 }" :disabled="!username" @click="vote(post, -1)">&#9660;</button>
                        </div>
                        <div class="dc-post-main">
                            <span class="dc-post-title"><b>{{ post.title }}</b> <span class="dc-tag" :class="post.status">{{ post.status }}</span></span>
                            <small>{{ post.by }} &middot; {{ when(post.time) }}</small>
                            <span class="dc-post-text">{{ post.body }}</span>
                            <span class="dc-post-actions">
                                <select v-if="isMod" :value="post.status" aria-label="Status" @change="setStatus($event.target.value)">
                                    <option v-for="s in statuses" :key="s" :value="s">{{ s }}</option>
                                </select>
                                <button v-if="canDelete(post.by)" type="button" class="dc-forum-delete" @click="remove()">Delete post</button>
                            </span>
                        </div>
                    </article>
                    <div v-for="r in post.replies" :key="r.id" class="dc-forum-reply">
                        <span><b>{{ r.by }}</b> <small>{{ when(r.time) }}</small></span>
                        <button v-if="canDelete(r.by)" type="button" class="dc-forum-delete" @click="remove(r.id)">Delete</button>
                        <p>{{ r.text }}</p>
                    </div>
                    <form v-if="username" class="dc-forum-form" @submit.prevent="reply">
                        <textarea v-model="replyText" maxlength="300" rows="2" placeholder="Write a reply" aria-label="Reply"></textarea>
                        <button type="submit" class="dc-btn" :disabled="busy || !replyText.trim()">Reply</button>
                    </form>
                    <p v-else class="dc-forum-empty">Log in to reply.</p>
                </template>
            </div>
        </section>
    `,
    data: () => ({
        posts: [],
        post: null,
        loaded: false,
        writing: false,
        sort: "new",
        title: "",
        body: "",
        replyText: "",
        error: "",
        busy: false,
        statuses: STATUSES,
    }),
    computed: {
        sorted() {
            const list = [...this.posts];
            if (this.sort === "top") return list.sort((a, b) => b.up - b.down - (a.up - a.down) || b.time - a.time);
            return list.sort((a, b) => b.time - a.time);
        },
    },
    mounted() {
        this.load();
        this.timer = setInterval(() => {
            if (!document.hidden) this.load();
        }, 10000);
    },
    beforeUnmount() {
        clearInterval(this.timer);
    },
    methods: {
        async load(id = this.post?.id) {
            try {
                const res = await fetch(id ? `${API}?id=${id}` : API, { headers: this.auth(), cache: "no-store" });
                const data = await res.json();
                if (!res.ok) {
                    // the post was deleted while it was open
                    if (res.status === 404 && id) {
                        this.post = null;
                        return this.load(0);
                    }
                    return;
                }
                if (id) this.post = data.post;
                else {
                    this.posts = data.posts;
                    this.loaded = true;
                }
            } catch {}
        },
        /** Sends one forum action; true when the server accepted it. */
        async send(payload) {
            this.busy = true;
            this.error = "";
            try {
                const res = await fetch(API, { method: "POST", headers: this.auth(), body: JSON.stringify(payload) });
                const data = await res.json();
                if (!res.ok) this.error = data.error || "That did not work.";
                return res.ok;
            } catch {
                this.error = "Could not reach the chat server.";
                return false;
            } finally {
                this.busy = false;
            }
        },
        async open(id) {
            this.error = "";
            this.replyText = "";
            await this.load(id);
        },
        async close() {
            this.post = null;
            this.error = "";
            await this.load(0);
        },
        async create() {
            if (!(await this.send({ action: "create", title: this.title, text: this.body }))) return;
            this.title = "";
            this.body = "";
            this.writing = false;
            this.sort = "new";
            await this.load(0);
        },
        async reply() {
            if (!(await this.send({ action: "reply", id: this.post.id, text: this.replyText }))) return;
            this.replyText = "";
            await this.load();
        },
        async vote(p, value) {
            if (!(await this.send({ action: "vote", id: p.id, vote: p.mine === value ? 0 : value }))) return;
            await this.load(this.post ? p.id : 0);
        },
        async setStatus(status) {
            if (await this.send({ action: "status", id: this.post.id, status })) await this.load();
        },
        async remove(replyId) {
            if (!window.confirm(replyId ? "Delete this reply?" : "Delete this suggestion?")) return;
            if (!(await this.send({ action: "delete", id: this.post.id, reply: replyId }))) return;
            if (replyId) await this.load();
            else await this.close();
        },
        canDelete(by) {
            return !!this.username && (this.isMod || by.toLowerCase() === this.username.toLowerCase());
        },
        when: (ms) => new Date(ms).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
    },
};
