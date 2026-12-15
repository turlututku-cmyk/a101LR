import List from './pages/List.js';
import AILL from './pages/AILL.js';
import ATPLL from './pages/ATPLL.js';
import Leaderboard from './pages/Leaderboard.js';
import Roulette from './pages/Roulette.js';
import Packs from './pages/Packs.js';
import TimeMachine from './pages/TimeMachine.js';
import Minigame from './pages/Minigame.js';
import Chat from './pages/Chat.js';
import Zoo from './pages/Zoo.js';
import Login from './pages/Login.js';
import Submit from './pages/Submit.js';
import Review from './pages/Review.js';
import Editor from './pages/Editor.js';

export default [
    { path: '/', component: List },
    { path: '/easy-main', component: List, props: { easyOnly: true } },
    { path: '/aill', component: AILL },
    { path: '/atpll', component: ATPLL },
    { path: '/leaderboard', component: Leaderboard },
    { path: '/roulette', component: Roulette },
    { path: '/minigames/higher-lower', component: Minigame, props: { game: 'higher-lower' } },
    { path: '/minigames/verifier', component: Minigame, props: { game: 'verifier' } },
    { path: '/minigames/creator', component: Minigame, props: { game: 'creator' } },
    { path: '/minigames/rank', component: Minigame, props: { game: 'rank' } },
    { path: '/minigames/chat', component: Chat },
    { path: '/minigames/zoo', component: Zoo },
    { path: '/login', component: Login },
    { path: '/submit', component: Submit },
    // the list staff only; the server checks too
    { path: '/review', component: Review },
    { path: '/editor', component: Editor },
    { path: '/packs', component: Packs },
    { path: '/time-machine', component: TimeMachine },
];
