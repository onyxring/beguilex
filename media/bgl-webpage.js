/* bgl-webpage.js: the page's half of <extensions/stdlib/webPage>, messages between a Glulx game and its page.
   Added only to the pages of games that include the extension (they carry its signature). It is an add-on,
   not a change to Quixe or GlkOte: it answers two Glk functions of its own before Quixe's dispatch looks
   them up, answers the game's check for it through Glk's gestalt hook, and wakes the game for a message
   from the page through GlkOte's external event. Load it after Quixe and before the game starts.

   On the page:
     bglWebPage.send(text)            queue a message for the game, and wake it if it waits for input
     bglWebPage.on(kind, fn)          handle the game's messages of a kind: fn(target, body)
     bglWebPage.onMessage(fn)         see every message from the game: fn(kind, target, body)
   The game's html, append and script messages are handled here unless the page handles them itself. */
(function () {
    var GESTALT = 0x1B00, SEND = 0x1B00, RECEIVE = 0x1B01, EVENT = 0x1B00, WAKE = 'bgl-webpage';
    var queue = [], handlers = {}, listeners = [];

    function readText(addr, len) {
        var s = '';
        for (var i = 0; i < len; i++) { s += String.fromCharCode(Quixe.ReadByte(addr + i)); }
        return s;
    }

    function fromGame(text) {
        var nl = text.indexOf('\n');
        var head = nl < 0 ? text : text.slice(0, nl), body = nl < 0 ? '' : text.slice(nl + 1);
        var sp = head.indexOf(' ');
        var kind = sp < 0 ? head : head.slice(0, sp), target = sp < 0 ? '' : head.slice(sp + 1);
        for (var i = 0; i < listeners.length; i++) { call(listeners[i], [kind, target, body]); }
        if (handlers[kind]) { handlers[kind].forEach(function (fn) { call(fn, [target, body]); }); return; }
        if (kind === 'script') { call(function () { (0, eval)(body); }, []); return; }
        if (kind === 'html' || kind === 'append') {
            var el = typeof document !== 'undefined' && document.querySelector ? document.querySelector(target) : null;
            if (!el) { console.warn('bglWebPage: no element matches "' + target + '"'); return; }
            if (kind === 'html') { el.innerHTML = body; } else { el.insertAdjacentHTML('beforeend', body); }
            return;
        }
        if (!listeners.length) { console.warn('bglWebPage: nothing handles "' + kind + '" messages'); }
    }

    function call(fn, args) {
        try { fn.apply(null, args); } catch (e) { console.error('bglWebPage:', e); }
    }

    // Glk functions take the call's arguments as Glulx values and return one.
    function send(args) {
        fromGame(readText(args[0], args[1]));
        return 0;
    }
    function receive(args) {
        if (!queue.length) { return 0xFFFFFFFF; }   // -1: none waiting
        var text = queue.shift(), addr = args[0], max = args[1];
        for (var i = 0; i < text.length && i < max; i++) {
            var c = text.charCodeAt(i);
            Quixe.WriteByte(addr + i, c > 255 ? 63 : c);   // the game's buffer holds Latin-1: '?' for the rest
        }
        return text.length;
    }

    function wake() {
        if (queue.length && typeof GlkOte !== 'undefined' && GlkOte.extevent) { GlkOte.extevent(WAKE); }
    }

    if (typeof GiDispa === 'undefined' || !GiDispa || typeof Quixe === 'undefined') { return; }   // a Z-machine page: the extension is Glulx-only

    var lookUp = GiDispa.get_function;
    GiDispa.get_function = function (id) {
        if (id === SEND) { return send; }
        if (id === RECEIVE) { return receive; }
        return lookUp(id);
    };

    var opts = window.bglGameOptions = window.bglGameOptions || {};
    var gestaltHook = opts.glk_gestalt_hook, eventHook = opts.extevent_hook;
    opts.glk_gestalt_hook = function (sel, val, arr) {
        if (sel === GESTALT) { return 1; }
        return gestaltHook ? gestaltHook(sel, val, arr) : undefined;
    };
    opts.extevent_hook = function (val) {
        if (val === WAKE) { return { type: EVENT }; }
        return eventHook ? eventHook(val) : undefined;
    };

    // A message sent while the game was busy waits; the game takes it once it next waits for input.
    if (typeof GlkOte !== 'undefined' && GlkOte.update) {
        var update = GlkOte.update;
        GlkOte.update = function (arg) {
            var r = update.apply(this, arguments);
            if (queue.length && arg && arg.input && arg.input.length) { setTimeout(wake, 0); }
            return r;
        };
    }

    window.bglWebPage = {
        send: function (text) { queue.push(String(text)); wake(); },
        on: function (kind, fn) { (handlers[kind] = handlers[kind] || []).push(fn); },
        onMessage: function (fn) { listeners.push(fn); },
    };
}());
