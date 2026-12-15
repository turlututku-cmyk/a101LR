import routes from './routes.js';

// the website's own login (for sending in records). It is separate from the chat's login.
const TOKEN_KEY = 'a101lr-site-token';

export const store = Vue.reactive({
    dark: JSON.parse(localStorage.getItem('dark')) || false,
    token: localStorage.getItem(TOKEN_KEY) || '',
    username: '',
    role: 'member',
    pending: 0,
    get isStaff() {
        return this.role === 'owner'; // the owner (Cduking) only
    },
    toggleDark() {
        this.dark = !this.dark;
        localStorage.setItem('dark', JSON.stringify(this.dark));
    },
    /** Reads the saved login and asks the server who it is. */
    async refresh() {
        this.token = localStorage.getItem(TOKEN_KEY) || '';
        if (!this.token) return this.clear();
        try {
            const res = await fetch('/api/site/me', { headers: { authorization: `Bearer ${this.token}` } });
            if (res.ok) {
                const me = await res.json();
                this.username = me.username;
                this.role = me.role || 'member';
                if (this.isStaff) this.countPending();
            } else if (res.status === 401 || res.status === 403) this.clear();
        } catch {}
    },
    clear() {
        this.username = '';
        this.role = 'member';
        this.pending = 0;
    },
    async countPending() {
        try {
            const res = await fetch('/api/chat/records?status=pending', { headers: { authorization: `Bearer ${this.token}` }, cache: 'no-store' });
            if (res.ok) this.pending = (await res.json()).pending;
        } catch {}
    },
    async signIn(token) {
        localStorage.setItem(TOKEN_KEY, token);
        await this.refresh();
    },
    signOut() {
        fetch('/api/site/logout', { method: 'POST', headers: { authorization: `Bearer ${this.token}` } }).catch(() => {});
        localStorage.removeItem(TOKEN_KEY);
        this.token = '';
        this.clear();
    },
});

const app = Vue.createApp({
    data: () => ({ store, listMenuOpen: false, minigamesMenuOpen: false }),
    computed: {
        listActive() {
            return ['/', '/aill', '/easy-main', '/atpll'].includes(this.$route.path);
        },
        minigamesActive() {
            return ['/roulette', '/minigames'].some((p) => this.$route.path.startsWith(p));
        },
    },
    watch: {
        '$route.path'() {
            this.listMenuOpen = false;
            this.minigamesMenuOpen = false;
        },
    },
    mounted() {
        document.addEventListener('click', (e) => {
            if (!e.target.closest('.nav__menu')) {
                this.listMenuOpen = false;
                this.minigamesMenuOpen = false;
            }
        });
    },
});
const router = VueRouter.createRouter({
    history: VueRouter.createWebHashHistory(),
    routes,
});

app.use(router);

// the Windows program has its own login handling in the chat
if (!window.A101_APP) {
    store.refresh();
    router.afterEach(() => {
        if ((localStorage.getItem(TOKEN_KEY) || '') !== store.token) store.refresh();
        else if (store.isStaff) store.countPending();
    });
}

app.mount('#app');
