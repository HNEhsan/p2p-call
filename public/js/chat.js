import { $ } from './utils.js';

const BUBBLE = 'max-w-[85%] w-fit rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap wrap-anywhere';

export function createChat(session) {
    const panel = $('chat');
    const list = $('messages');
    const input = $('chatInput');
    const badge = $('unread');
    let unread = 0;

    const setUnread = (count) => {
        unread = count;
        badge.textContent = count > 9 ? '9+' : count;
        badge.hidden = count === 0;
    };

    const toggle = (open = panel.hidden) => {
        panel.hidden = !open;
        $('chatBtn').setAttribute('aria-expanded', open);
        if (!open) return;
        setUnread(0);
        list.scrollTop = list.scrollHeight;
        input.focus();
    };

    // textContent only: remote text is never parsed as HTML.
    const add = ({ text, own }) => {
        const item = document.createElement('li');
        item.className = `${BUBBLE} ${own ? 'bg-indigo-600' : 'ms-auto bg-slate-800'}`;
        item.dir = 'auto';
        item.textContent = text;
        list.append(item);
        list.scrollTop = list.scrollHeight;
        $('chatEmpty').hidden = true;
        if (!own && panel.hidden) setUnread(unread + 1);
    };

    $('chatBtn').addEventListener('click', () => toggle());
    $('chatClose').addEventListener('click', () => toggle(false));
    panel.addEventListener('keydown', (event) => event.key === 'Escape' && toggle(false));
    $('chatForm').addEventListener('submit', (event) => {
        event.preventDefault();
        if (session.sendChat(input.value)) input.value = '';
    });
    session.addEventListener('chat', ({ detail }) => add(detail));

    return {
        reset() {
            list.replaceChildren();
            input.value = '';
            $('chatEmpty').hidden = false;
            setUnread(0);
            toggle(false);
        },
    };
}
