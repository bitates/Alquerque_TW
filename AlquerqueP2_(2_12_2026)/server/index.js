const http = require('http');
const url = require('url');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const store = require('./store.js');
const rules = require('./rules.js');

const PORT = 8132;
const TIMEOUT = 2 * 60 * 1000; // 2 minutos por jogada

// ficheiros estáticos servidos a partir da raiz do projeto (index.html, css, js, ...)
// aceita tanto a estrutura server/index.js como index.js na raiz da entrega
const PARENT_DIR = path.join(__dirname, '..');
const ROOT = fs.existsSync(path.join(PARENT_DIR, 'index.html')) ? PARENT_DIR : __dirname;

const games = {};
const waiting = {}; // group -> id do jogo à espera de adversário

// ------------------------- respostas HTTP -------------------------

function jsonHeaders() {
    return {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-cache',
        'Access-Control-Allow-Origin': '*'
    };
}

function sseHeaders() {
    return {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Access-Control-Allow-Origin': '*',
        'Connection': 'keep-alive'
    };
}

function responder(response, status, obj) {
    response.writeHead(status, jsonHeaders());
    response.end(JSON.stringify(obj));
}

function sseError(response, message) {
    response.writeHead(200, sseHeaders());
    response.write('data: ' + JSON.stringify({ error: message }) + '\n\n');
    response.end();
}

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.css':  'text/css; charset=utf-8',
    '.js':   'text/javascript; charset=utf-8',
    '.mjs':  'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png':  'image/png',
    '.jpg':  'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif':  'image/gif',
    '.svg':  'image/svg+xml',
    '.ico':  'image/x-icon',
    '.mp3':  'audio/mpeg',
    '.wav':  'audio/wav',
    '.ogg':  'audio/ogg',
    '.ttf':  'font/ttf',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.txt':  'text/plain; charset=utf-8'
};

function serveStatic(pathname, response) {
    let rel;
    try {
        rel = decodeURIComponent(pathname);
    } catch (err) {
        return responder(response, 400, { error: 'Invalid path' });
    }

    if (rel === '/' || rel === '') rel = '/index.html';

    const file = path.resolve(ROOT, '.' + rel);
    if (file !== ROOT && !file.startsWith(ROOT + path.sep))
        return responder(response, 404, { error: 'Unknown request' });

    const base = path.basename(file);
    if (base.startsWith('.') || base === 'dados.json')
        return responder(response, 404, { error: 'Unknown request' });

    fs.stat(file, function(err, stat) {
        if (err || !stat.isFile())
            return responder(response, 404, { error: 'Unknown request' });

        const ext = path.extname(file).toLowerCase();
        response.writeHead(200, {
            'Content-Type': MIME[ext] || 'application/octet-stream',
            'Cache-Control': 'no-cache',
            'Access-Control-Allow-Origin': '*'
        });

        fs.createReadStream(file)
            .on('error', function() {
                try { response.end(); } catch (e) {}
            })
            .pipe(response);
    });
}

// ------------------------- validação -------------------------

function isString(value) {
    return typeof value === 'string' && value.length > 0;
}

function isGroup(value) {
    return typeof value === 'number' && value % 1 === 0 && value > 0;
}

function positionError(position) {
    if (typeof position !== 'object' || position === null || Array.isArray(position))
        return 'position is missing';

    const row = position.row;
    const column = position.column;

    if (row === undefined) return 'position is missing row';
    if (column === undefined) return 'position is missing column';
    if (typeof row !== 'number' || row % 1 !== 0) return 'row position is not an integer';
    if (typeof column !== 'number' || column % 1 !== 0) return 'column position is not an integer';
    if (row < 0) return 'row position is negative';
    if (column < 0) return 'column position is negative';
    if (row >= rules.size) return 'row position is out of bounds';
    if (column >= rules.size) return 'column position is out of bounds';

    return null;
}

// ------------------------- estado dos jogos -------------------------

function opponentColor(color) {
    return color === 'Blue' ? 'Red' : 'Blue';
}

function opponentNick(jogo, nick) {
    for (const n in jogo.players) {
        if (n !== nick) return n;
    }
    return null;
}

function stateMessage(jogo) {
    const msg = {
        players: jogo.players,
        pieces: jogo.pieces,
        initial: jogo.initial,
        turn: jogo.turn,
        selected: jogo.selected
    };

    if (jogo.acceptedDraw && jogo.acceptedDraw.length > 0)
        msg.acceptedDraw = jogo.acceptedDraw.slice();

    if (jogo.winner !== undefined)
        msg.winner = jogo.winner;

    return msg;
}

function enviarObj(jogo, obj) {
    const data = 'data: ' + JSON.stringify(obj) + '\n\n';
    for (const res of jogo.clients) {
        try {
            res.write(data);
        } catch (err) {
            console.log(err.message);
        }
    }
}

function enviar(jogo, extra) {
    const msg = stateMessage(jogo);
    if (extra) {
        for (const key in extra) msg[key] = extra[key];
    }
    enviarObj(jogo, msg);
}

function resetTimer(jogo) {
    clearTimeout(jogo.timeout);
    jogo.timeout = null;
    if (!jogo.started || jogo.finished) return;

    jogo.timeout = setTimeout(function() {
        if (!jogo.started || jogo.finished || !jogo.turn) return;
        finishGame(jogo, opponentNick(jogo, jogo.turn));
    }, TIMEOUT);
}

function finishGame(jogo, winner) {
    if (jogo.finished) return;

    jogo.finished = true;
    jogo.winner = winner;
    jogo.turn = null;
    jogo.selection = null;
    jogo.chain = null;
    jogo.visited = [];
    jogo.selected = [];
    jogo.huffable = [];

    clearTimeout(jogo.timeout);
    jogo.timeout = null;

    if (jogo.waitingGroup && waiting[jogo.waitingGroup] === jogo.id)
        delete waiting[jogo.waitingGroup];

    const nicks = Object.keys(jogo.players);
    if (nicks.length === 2) {
        for (const nick of nicks)
            store.addResult(jogo.group, nick, nick === winner);
    }

    // o jogador que desiste enquanto espera só recebe o vencedor (null)
    if (!jogo.started)
        enviarObj(jogo, { winner: winner });
    else
        enviar(jogo, { winner: winner });

    // o jogo terminou: fechar os server sent events deste jogo
    for (const res of jogo.clients) {
        try { res.end(); } catch (err) { console.log(err.message); }
    }
    jogo.clients = [];
}

function checkEnd(jogo) {
    if (jogo.finished) return true;

    const nicks = Object.keys(jogo.players);
    if (nicks.length < 2 || !jogo.turn) return false;

    const currentNick = jogo.turn;
    const otherNick = opponentNick(jogo, currentNick);
    const currentColor = jogo.players[currentNick];
    const otherColor = jogo.players[otherNick];
    const initialColor = jogo.players[jogo.initial];

    if (rules.countPieces(jogo.pieces, currentColor) === 0) {
        finishGame(jogo, otherNick);
        return true;
    }

    if (rules.countPieces(jogo.pieces, otherColor) === 0) {
        finishGame(jogo, currentNick);
        return true;
    }

    // ter peças para soprar também conta como ter jogada
    const currentCanMove = rules.hasAnyMove(
        jogo.pieces, currentColor, rules.forward(currentColor, initialColor)
    ) || jogo.huffable.length > 0;

    // só o jogador com a vez pode ficar sem jogadas agora;
    // o adversário volta a jogar depois e o tabuleiro ainda vai mudar
    if (!currentCanMove) {
        finishGame(jogo, otherNick);
        return true;
    }

    return false;
}

function endTurn(jogo, huffable, selected, extra) {
    jogo.turn = opponentNick(jogo, jogo.turn);
    jogo.selection = null;
    jogo.chain = null;
    jogo.visited = [];
    jogo.selected = selected || [];
    jogo.huffable = huffable || [];

    resetTimer(jogo);
    if (checkEnd(jogo)) return;
    enviar(jogo, extra);
}

function applyJump(jogo, from, to, jump) {
    jogo.pieces[to.row][to.column] = jogo.pieces[from.row][from.column];
    jogo.pieces[from.row][from.column] = null;
    jogo.pieces[jump.midRow][jump.midColumn] = null;
}

// ------------------------- pedidos -------------------------

function register(dados, response) {
    if (!isString(dados.nick) || !isString(dados.password)) {
        return responder(response, 400, { error: 'Invalid nick or password' });
    }
    if (!store.register(dados.nick, dados.password)) {
        return responder(response, 401, { error: 'User registered with a different password' });
    }
    responder(response, 200, {});
}

function ranking(dados, response) {
    if (dados.group === undefined) {
        return responder(response, 400, { error: 'Undefined group' });
    }
    if (!isGroup(dados.group)) {
        return responder(response, 400, { error: 'Invalid group \'' + dados.group + '\'' });
    }
    responder(response, 200, { ranking: store.getRanking(dados.group) });
}

function join(dados, response) {
    if (!isGroup(dados.group) || !isString(dados.nick) || !isString(dados.password)) {
        return responder(response, 400, { error: 'Invalid arguments' });
    }
    if (!store.checkUser(dados.nick, dados.password)) {
        return responder(response, 401, { error: 'Invalid credentials' });
    }

    const id = waiting[dados.group];

    if (id) {
        const jogo = games[id];

        if (!jogo || jogo.finished || jogo.started) {
            delete waiting[dados.group];
        } else if (jogo.players[dados.nick]) {
            // o mesmo jogador a repetir o join fica no jogo que já criou
            return responder(response, 200, { game: id });
        } else {
            // emparelha o segundo jogador; o primeiro é o jogador inicial
            let inicial = null;
            for (const n in jogo.players) inicial = n;

            jogo.players[dados.nick] = 'Red';
            jogo.started = true;
            jogo.initial = inicial;
            jogo.turn = inicial;
            jogo.pieces = rules.initialBoard('Blue', 'Red');
            jogo.selected = [];
            jogo.selection = null;
            jogo.chain = null;
            jogo.visited = [];
            jogo.huffable = [];
            jogo.acceptedDraw = [];
            jogo.winner = undefined;

            delete waiting[dados.group];
            resetTimer(jogo);
            enviar(jogo);

            return responder(response, 200, { game: id });
        }
    }

    const novo = crypto
        .createHash('md5')
        .update(dados.nick + dados.group + new Date().getTime())
        .digest('hex');

    const players = {};
    players[dados.nick] = 'Blue';

    games[novo] = {
        id: novo,
        group: dados.group,
        players: players,
        pieces: rules.initialBoard('Blue', 'Red'),
        initial: dados.nick,
        turn: null,
        started: false,
        finished: false,
        winner: undefined,
        acceptedDraw: [],
        selected: [],
        selection: null,
        chain: null,
        visited: [],
        huffable: [],
        clients: [],
        timeout: null,
        waitingGroup: dados.group
    };

    waiting[dados.group] = novo;
    responder(response, 200, { game: novo });
}

function leave(dados, response) {
    if (!isString(dados.nick) || !isString(dados.password) || !isString(dados.game)) {
        return responder(response, 400, { error: 'Invalid arguments' });
    }

    const jogo = games[dados.game];
    if (!jogo) return responder(response, 400, { error: 'Invalid game reference' });
    if (!jogo.players[dados.nick]) return responder(response, 400, { error: 'Player not in this game' });
    if (!store.checkUser(dados.nick, dados.password)) {
        return responder(response, 401, { error: 'Invalid credentials' });
    }

    if (jogo.finished) return responder(response, 200, {});

    if (!jogo.started) {
        finishGame(jogo, null);
        return responder(response, 200, {});
    }

    finishGame(jogo, opponentNick(jogo, dados.nick));
    responder(response, 200, {});
}

function draw(dados, response) {
    if (!isString(dados.nick) || !isString(dados.password) || !isString(dados.game)) {
        return responder(response, 400, { error: 'Invalid arguments' });
    }

    const jogo = games[dados.game];
    if (!jogo) return responder(response, 400, { error: 'Invalid game reference' });
    if (!jogo.players[dados.nick]) return responder(response, 400, { error: 'Player not in this game' });
    if (!store.checkUser(dados.nick, dados.password)) {
        return responder(response, 401, { error: 'Invalid credentials' });
    }
    if (!jogo.started || jogo.finished) {
        return responder(response, 400, { error: 'Game not in progress' });
    }

    let added = false;
    if (jogo.acceptedDraw.indexOf(dados.nick) < 0) {
        jogo.acceptedDraw.push(dados.nick);
        added = true;
    }

    if (jogo.acceptedDraw.length >= 2) {
        finishGame(jogo, null);
    } else if (added) {
        enviar(jogo, { acceptedDraw: jogo.acceptedDraw });
    }

    responder(response, 200, {});
}

function notify(dados, response) {
    if (!isString(dados.nick) || !isString(dados.password) || !isString(dados.game)) {
        return responder(response, 400, { error: 'Invalid arguments' });
    }

    const posError = positionError(dados.position);
    if (posError) return responder(response, 400, { error: posError });

    const jogo = games[dados.game];
    if (!jogo) return responder(response, 400, { error: 'Invalid game reference' });
    if (!jogo.players[dados.nick]) return responder(response, 400, { error: 'Player not in this game' });
    if (!store.checkUser(dados.nick, dados.password)) {
        return responder(response, 401, { error: 'Invalid credentials' });
    }
    if (!jogo.started || jogo.finished) {
        return responder(response, 400, { error: 'Game not in progress' });
    }
    if (jogo.turn !== dados.nick) {
        return responder(response, 400, { error: 'not your turn to play' });
    }

    const nick = dados.nick;
    const color = jogo.players[nick];
    const otherColor = opponentColor(color);
    const initialColor = jogo.players[jogo.initial];
    const forward = rules.forward(color, initialColor);
    const pos = { row: dados.position.row, column: dados.position.column };

    // sopro: escolher uma peça do adversário que podia ter capturado e não o fez
    if (!jogo.chain && jogo.pieces[pos.row][pos.column] === otherColor) {
        let podeSoprar = false;
        for (const p of jogo.huffable) {
            if (p.row === pos.row && p.column === pos.column) podeSoprar = true;
        }

        if (podeSoprar) {
            jogo.pieces[pos.row][pos.column] = null;
            jogo.huffable = [];
            jogo.selection = null;
            jogo.visited = [];
            jogo.selected = [];

            resetTimer(jogo); // sopro é uma ação aceite, conta como atividade
            if (checkEnd(jogo)) return responder(response, 200, {});
            enviar(jogo, { position: pos, selected: [] });
            return responder(response, 200, {});
        }
    }

    // captura múltipla em curso
    if (jogo.chain) {
        const chain = jogo.chain;

        // repetir a última posição confirma o fim da jogada
        if (chain.row === pos.row && chain.column === pos.column) {
            const couldContinue = rules.jumps(
                jogo.pieces, chain.row, chain.column, color, jogo.visited
            ).length > 0;
            const path = jogo.visited.slice();

            endTurn(
                jogo,
                couldContinue ? [{ row: chain.row, column: chain.column }] : [],
                path,
                { position: pos }
            );
            return responder(response, 200, {});
        }

        const jump = rules.jumps(jogo.pieces, chain.row, chain.column, color, jogo.visited)
            .find(function(j) { return j.row === pos.row && j.column === pos.column; });

        if (!jump) return responder(response, 400, { error: 'invalid move' });

        applyJump(jogo, chain, pos, jump);
        jogo.visited.push(pos);
        jogo.chain = pos;
        jogo.selected = jogo.visited.slice();

        resetTimer(jogo); // salto encadeado aceite, conta como atividade
        if (rules.countPieces(jogo.pieces, otherColor) === 0) {
            finishGame(jogo, nick);
            return responder(response, 200, {});
        }

        enviar(jogo, { position: pos });
        return responder(response, 200, {});
    }

    const owner = jogo.pieces[pos.row][pos.column];

    // peça do próprio jogador: selecionar, mudar de peça ou anular a seleção
    if (owner === color) {
        if (jogo.selection) {
            if (jogo.selection.row === pos.row && jogo.selection.column === pos.column) {
                jogo.selection = null;
                jogo.selected = [];
                jogo.visited = [];
                resetTimer(jogo);
                enviar(jogo, { position: pos, selected: [] });
                return responder(response, 200, {});
            }

            jogo.selection = pos;
            jogo.selected = [pos];
            jogo.visited = [pos];
            resetTimer(jogo);
            enviar(jogo, { position: pos, selected: [pos] });
            return responder(response, 200, {});
        }

        jogo.selection = pos;
        jogo.selected = [pos];
        jogo.visited = [pos];
        resetTimer(jogo);
        enviar(jogo, { position: pos, selected: [pos] });
        return responder(response, 200, {});
    }

    if (!jogo.selection) {
        if (owner !== null) return responder(response, 400, { error: 'final position already occupied' });
        return responder(response, 400, { error: 'no piece selected' });
    }

    const from = jogo.selection;

    // destino de uma captura
    const jump = rules.jumps(jogo.pieces, from.row, from.column, color, jogo.visited)
        .find(function(j) { return j.row === pos.row && j.column === pos.column; });

    if (jump) {
        applyJump(jogo, from, pos, jump);
        jogo.selection = null;
        jogo.chain = pos;
        jogo.visited = [from, pos];
        jogo.selected = jogo.visited.slice();

        resetTimer(jogo); // captura aceite, conta como atividade
        if (rules.countPieces(jogo.pieces, otherColor) === 0) {
            finishGame(jogo, nick);
            return responder(response, 200, {});
        }

        enviar(jogo, { position: pos });
        return responder(response, 200, {});
    }

    // destino de um movimento simples
    const steps = rules.steps(jogo.pieces, from.row, from.column, forward);
    const valido = steps.some(function(s) { return s.row === pos.row && s.column === pos.column; });

    if (!valido) {
        if (owner !== null) return responder(response, 400, { error: 'final position already occupied' });
        return responder(response, 400, { error: 'invalid move' });
    }

    // peças que podiam capturar antes do movimento: ficam sopráveis para o adversário
    const couldCapture = rules.piecesThatCanCapture(jogo.pieces, color);

    jogo.pieces[pos.row][pos.column] = color;
    jogo.pieces[from.row][from.column] = null;

    const huffable = [];
    for (const p of couldCapture) {
        if (p.row === from.row && p.column === from.column)
            huffable.push({ row: pos.row, column: pos.column });
        else
            huffable.push({ row: p.row, column: p.column });
    }

    endTurn(jogo, huffable, [from, pos], { position: pos });

    responder(response, 200, {});
}

// ------------------------- atualização SSE -------------------------

function update(query, request, response) {
    if (!isString(query.game) || !isString(query.nick)) {
        return sseError(response, 'Invalid game reference');
    }

    const jogo = games[query.game];
    if (!jogo || !jogo.players[query.nick]) {
        return sseError(response, 'Invalid game reference');
    }

    response.writeHead(200, sseHeaders());
    response.flushHeaders();

    // jogo já terminado: envia o estado final e fecha logo o EventSource
    if (jogo.finished) {
        try {
            if (!jogo.started)
                response.write('data: ' + JSON.stringify({ winner: jogo.winner }) + '\n\n');
            else
                response.write('data: ' + JSON.stringify(stateMessage(jogo)) + '\n\n');
        } catch (err) {
            console.log(err.message);
        }
        return response.end();
    }

    jogo.clients.push(response);

    request.on('close', function() {
        jogo.clients = jogo.clients.filter(function(c) { return c !== response; });
    });

    try {
        if (jogo.started)
            response.write('data: ' + JSON.stringify(stateMessage(jogo)) + '\n\n');
    } catch (err) {
        console.log(err.message);
    }
}

// ------------------------- servidor -------------------------

http.createServer(function(request, response) {
    if (request.method === 'OPTIONS') {
        response.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
            'Access-Control-Max-Age': '86400'
        });
        return response.end();
    }

    const parsed = url.parse(request.url, true);
    // aceita o prefixo usado pelo proxy do twserver (/grupoXX/...) para além da porta direta
    const pathname = parsed.pathname.replace(/^\/grupo\d+(?=\/|$)/, '') || '/';

    if (request.method === 'GET') {
        if (pathname === '/update') return update(parsed.query, request, response);
        return serveStatic(pathname, response);
    }

    if (request.method !== 'POST') {
        return responder(response, 404, { error: 'Unknown request' });
    }

    let body = '';
    request
        .on('data', function(chunk) { body += chunk; })
        .on('end', function() {
            let dados;
            try {
                dados = JSON.parse(body);
            } catch (err) {
                return responder(response, 400, { error: 'Invalid JSON' });
            }

            switch (pathname) {
                case '/register': register(dados, response); break;
                case '/join':     join(dados, response);     break;
                case '/leave':    leave(dados, response);    break;
                case '/draw':     draw(dados, response);     break;
                case '/notify':   notify(dados, response);   break;
                case '/ranking':  ranking(dados, response);  break;
                default: responder(response, 404, { error: 'Unknown request' });
            }
        })
        .on('error', function(err) { console.log(err.message); });
}).listen(PORT, function() {
    console.log('Server listening on port ' + PORT);
});
