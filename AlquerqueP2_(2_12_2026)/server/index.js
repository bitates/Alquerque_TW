const http = require('http');
const url = require('url');
const store = require('./store.js');
const crypto = require('crypto');
const games = {};
const waiting = {};

const PORT = 8132;

function responder(response, status, obj) {
    response.writeHead(status, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*'
    });
    response.end(JSON.stringify(obj));
}

function register(dados, response) {
    if (typeof dados.nick !== 'string' || typeof dados.password !== 'string') {
        return responder(response, 400, { error: 'Invalid nick or password' });
    }
    if (!store.register(dados.nick, dados.password)) {
        return responder(response, 401, { error: 'User registered with a different password' });
    }
    responder(response, 200, {});
}

function ranking(dados, response) {
    if (typeof dados.group !== 'number' || dados.group <= 0) {
        return responder(response, 400, { error: 'Invalid group' });
    }
    responder(response, 200, { ranking: store.getRanking(dados.group) });
}

function tabuleiroInicial(cima, baixo) {
    return [
        [cima, cima, cima, cima, cima],
        [cima, cima, cima, cima, cima],
        [cima, cima, null, baixo, baixo],
        [baixo, baixo, baixo, baixo, baixo],
        [baixo, baixo, baixo, baixo, baixo]
    ];
}

function join(dados, response) {
    if (typeof dados.nick !== 'string' || typeof dados.password !== 'string' || typeof dados.group !== 'number') {
        return responder(response, 400, { error: 'Invalid arguments' });
    }
    if (!store.checkUser(dados.nick, dados.password)) {
        return responder(response, 401, { error: 'Invalid credentials' });
    }       

    const id = waiting[dados.group];
    if (id) {
        const jogo = games[id];
        jogo.players[dados.nick] = 'Red';
        jogo.turn = dados.nick;
        delete waiting[dados.group];
        return responder(response, 200, { game: id });
    }

    const novo = crypto.createHash('md5').update(dados.nick + dados.group + new Date().getTime()).digest('hex');
    const players = {};
    players[dados.nick] = 'Blue';
    games[novo] = { group: dados.group, players: players, pieces: tabuleiroInicial('Blue', 'Red'), turn: null, clients: [] };
    waiting[dados.group] = novo;
    responder(response, 200, { game: novo });
}

function enviar(jogo) {
    const msg = 'data: ' + JSON.stringify({ players: jogo.players, pieces: jogo.pieces, turn: jogo.turn }) + '\n\n';
    for (const res of jogo.clients) res.write(msg);
}

function update(query, request, response) {
    const jogo = games[query.game];
    if (!jogo || typeof query.nick !== 'string') {
        return responder(response, 400, { error: 'Invalid game' });
    }
    response.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Access-Control-Allow-Origin': '*',
        'Connection': 'keep-alive'
    });
    jogo.clients.push(response);
    if (jogo.clients.length === 2) enviar(jogo);
}

http.createServer(function(request, response) {
    const pathname = url.parse(request.url, true).pathname;

    if (request.method !== 'POST') {
        return responder(response, 404, { error: 'Unknown request' });
    }

    let body = '';
    request
        .on('data', function(chunk) { body += chunk; })
        .on('end', function() {
            let dados;
            try { dados = JSON.parse(body); }
            catch (err) { return responder(response, 400, { error: 'Invalid JSON' }); }

            switch (pathname) {
                case '/register': register(dados, response); break;
                case '/ranking':  ranking(dados, response);  break;
                default: responder(response, 404, { error: 'Unknown request' });
            }
        })
        .on('error', function(err) { console.log(err.message); });
}).listen(PORT);