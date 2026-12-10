const http = require('http');
const url = require('url');
const store = require('./store.js');   // utilizadores e rankings guardados no dados.json
const crypto = require('crypto');
const rules = require('./rules.js');   // regras do Alquerque
const path = require('path');
const fs = require('fs');
const conf = require('./conf.js');

// jogos a decorrer
const games = {};
// por cada grupo, o id do jogo que ainda está à espera do outro jogador
const waiting = {};

const PORT = conf.port;

// cabeçalhos das respostas: normais = JSON update = SSE
const headers = {
    plain: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-cache',
        'Access-Control-Allow-Origin': '*'
    },
    sse: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Access-Control-Allow-Origin': '*',
        'Connection': 'keep-alive'
    }
};

// envia uma resposta JSON e fecha logo a ligação
function responder(response, status, obj) {
    response.writeHead(status, headers.plain);
    response.end(JSON.stringify(obj));
}

// regista o jogador ou, se já existir, confirma a password (serve também de login)
function register(dados, response) {
    if (typeof dados.nick !== 'string' || typeof dados.password !== 'string' ) {
        return responder(response, 400, { error: 'Invalid nick or password' });
    }
    if (!store.register(dados.nick, dados.password)) {
        return responder(response, 401, { error: 'User registered with a different password' });
    }
    responder(response, 200, {});
}

// devolve o top 10 do grupo pedido
function ranking(dados, response) {
    if (typeof dados.group !== 'number' || dados.group <= 0 || dados.group % 1 !== 0) {
        return responder(response, 400, { error: 'Invalid group' });
    }
    responder(response, 200, { ranking: store.getRanking(dados.group) });
}

// tabuleiro no início do jogo
function tabuleiroInicial(cima, baixo) {
    return [
        [cima, cima, cima, cima, cima],
        [cima, cima, cima, cima, cima],
        [cima, cima, null, baixo, baixo],
        [baixo, baixo, baixo, baixo, baixo],
        [baixo, baixo, baixo, baixo, baixo]
    ];
}

// emparelha jogadores, 1 deles espera sempre
function join(dados, response) {
    if (typeof dados.nick !== 'string' || typeof dados.password !== 'string' || typeof dados.group !== 'number' || dados.group <= 0 || dados.group % 1 !== 0) {
        return responder(response, 400, { error: 'Invalid arguments' });
    }
    if (!store.checkUser(dados.nick, dados.password)) {
        return responder(response, 401, { error: 'Invalid credentials' });
    }

    // junta-se a esse jogo se jja houver alguem a espera
    const id = waiting[dados.group];
        if (id && dados.nick in games[id].players) {
        return responder(response, 200, { game: id });
    }


    if (id) {
        const jogo = games[id];
        jogo.players[dados.nick] = 'Red';
        jogo.turn = jogo.initial;    // quem criou o jogo
        delete waiting[dados.group];
        enviar(jogo);                // avisa quem já estava à escuta que o jogo começou
        contarTempo(jogo);
        return responder(response, 200, { game: id });
    }

    // ninguém a espera, cria um jogo novo; o id é um hashdo nick grupo e hora
    const novo = crypto.createHash('md5').update(dados.nick + dados.group + new Date().getTime()).digest('hex');
    const players = {};
    players[dados.nick] = 'Blue';
    games[novo] = { id: novo, group: dados.group, players: players, initial: dados.nick,
                    pieces: tabuleiroInicial('Red', 'Blue'), inicio: tabuleiroInicial('Red', 'Blue'),
                    turn: null, clients: [], selected: [], soprar: [], soprou: false, acceptedDraw: [] };
    waiting[dados.group] = novo;
    responder(response, 200, { game: novo });
}

// manda o estado atual do jogo a todos os jogadores ligados por SSE
function enviar(jogo) {
       const estado = { players: jogo.players, initial: jogo.initial, pieces: jogo.pieces, turn: jogo.turn,
                        selected: jogo.selected, position: jogo.position, winner: jogo.winner, acceptedDraw: jogo.acceptedDraw };
    for (const res of jogo.clients) res.write('data: ' + JSON.stringify(estado) + '\n\n');
}

// tira da lista a ligação de um jogador que fechou a página
function esquecer(jogo, response) {
    const pos = jogo.clients.indexOf(response);
    if (pos > -1) jogo.clients.splice(pos, 1);
}

// update (GET): a resposta fica aberta e é por ela que o servidor vai mandando o estado do jogo
function update(query, request, response) {
    const jogo = games[query.game];
    if (!jogo || typeof query.nick !== 'string') {
        return responder(response, 400, { error: 'Invalid game' });
    }
    if (!(query.nick in jogo.players)) {
        return responder(response, 400, { error: 'Not a player of this game' });
    }
    response.writeHead(200, headers.sse);   // a ligação fica aberta
    jogo.clients.push(response);
    request.on('close', function() { esquecer(jogo, response); });

    // se o jogo já tem os dois jogadores, manda logo o estado (depois de acabar este pedido)
    if (jogo.turn !== null) {
        setImmediate(function() { enviar(jogo); });
    }
}

// servidor: o update é GET com SSE, tudo o resto é POST com JSON
http.createServer(function(request, response) {
    const preq = url.parse(request.url, true);
    const pathname = preq.pathname;

    switch (request.method) {
        case 'GET':
            doGet(pathname, preq.query, request, response);
            break;
        case 'POST':
            doPost(pathname, request, response);
            break;
        default:
            responder(response, 404, { error: 'Unknown request' });
    }
}).listen(PORT);

// pedidos GET: os parâmetros vêm na query string
function doGet(pathname, query, request, response) {
    switch (pathname) {
        case '/update': update(query, request, response); break;
        default: ficheiro(pathname, response);
    }
}

// pedidos POST: junta os pedaços do corpo e só no fim lê o JSON
function doPost(pathname, request, response) {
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
                case '/join':     join(dados, response);     break;
                case '/notify':   notify(dados, response);   break;
                case '/leave':    leave(dados, response);    break;
                case '/draw':     draw(dados, response);     break;
                default: responder(response, 404, { error: 'Unknown request' });
            }
        })
        .on('error', function(err) { console.log(err.message); });
}

/* NOTIFY */

// nick do outro jogador do jogo
function outroJogador(jogo, nick) {
    for (const n in jogo.players) {
        if (n !== nick) return n;
    }
}

// cada pedido traz UMA casa da jogada 
function notify(dados, response) {
    if (typeof dados.nick !== 'string' || typeof dados.password !== 'string' || typeof dados.game !== 'string') {
        return responder(response, 400, { error: 'Invalid arguments' });
    }
    if (!rules.posicaoValida(dados.position)) {
        return responder(response, 400, { error: 'Invalid position' });
    }
    if (!store.checkUser(dados.nick, dados.password)) {
        return responder(response, 401, { error: 'Invalid credentials' });
    }
    const jogo = games[dados.game];
    if (!jogo) {
        return responder(response, 400, { error: 'Invalid game' });
    }
    // também apanha quem não é deste jogo e jogos que ainda não começaram 
    if (jogo.turn !== dados.nick) {
        return responder(response, 400, { error: 'Not your turn to play' });
    }

    const erro = jogar(jogo, dados.position);
    if (erro) {
        return responder(response, 400, { error: erro });
    }
    responder(response, 200, {});
    jogo.position = dados.position;
    if (jogo.winner === undefined) enviar(jogo);   // se acabou, o terminar() já avisou
}

// aplica uma casa à jogada em curso; devolve a mensagem de erro, ou null se correu bem
function jogar(jogo, p) {
    const cor = jogo.players[jogo.turn];
    const frente = rules.forward(cor, jogo.players[jogo.initial]);
    const casa = jogo.pieces[p.row][p.column];
    const sel = jogo.selected;

    // ainda nada escolhido: ou escolhe uma peça sua, ou sopra uma do adversário
    if (sel.length === 0) {
        if (casa === cor) {
            jogo.selected = [p];
            return null;
        }
        if (casa !== null && !jogo.soprou && rules.contains(jogo.soprar, p.row, p.column)) {
            jogo.pieces[p.row][p.column] = null;
            jogo.inicio[p.row][p.column] = null;
            jogo.soprou = true;
            return null;
        }
        return 'Select one of your pieces';
    }

    const de = sel[sel.length - 1];   // onde a peça está agora

    if (sel.length === 1) {
        // carregar outra vez na mesma peça anula a seleção
        if (rules.igual(p, de)) {
            jogo.selected = [];
            return null;
        }
        // trocar para outra peça sua
        if (casa === cor) {
            jogo.selected = [p];
            return null;
        }
        // movimento simples: acaba logo a vez
        if (rules.contains(rules.steps(jogo.pieces, de.row, de.column, frente), p.row, p.column)) {
            rules.mover(jogo.pieces, de, p);
            acabarVez(jogo, de, p, false);
            return null;
        }
    } else if (rules.igual(p, de)) {
        // a meio de capturas: repetir a última casa termina a jogada
        jogo.pieces = jogo.temp;   // só agora o tabuleiro muda
        acabarVez(jogo, sel[0], de, true);
        return null;
    }

    // captura: feita numa cópia (jogo.temp); o tabuleiro só muda quando a jogada termina
    if (sel.length === 1) jogo.temp = rules.copyBoard(jogo.pieces);
    for (const salto of rules.jumps(jogo.temp, de.row, de.column, cor, sel)) {
        if (salto.row === p.row && salto.column === p.column) {
            jogo.temp[salto.midRow][salto.midColumn] = null;
            rules.mover(jogo.temp, de, p);
            sel.push(p);
            return null;
        }
    }
    if (casa !== null) return 'Final position already occupied';
    return 'Invalid move';
}

// fecha a vez: vê o que o adversário pode soprar, passa a vez e vê se alguém perdeu
function acabarVez(jogo, de, fim, capturou) {
    const cor = jogo.players[jogo.turn];

    if (capturou) {
        // parou de capturar quando ainda podia continuar -> essa peça pode ser soprada
        const mais = rules.jumps(jogo.pieces, fim.row, fim.column, cor, jogo.selected);
        jogo.soprar = mais.length > 0 ? [fim] : [];
    } else {
        // não capturou: as peças que podiam ter capturado no início da vez podem ser sopradas
        jogo.soprar = rules.piecesThatCanCapture(jogo.inicio, cor);
        // se uma delas foi a que se mexeu, agora está noutra casa
        for (const s of jogo.soprar) {
            if (rules.igual(s, de)) { s.row = fim.row; s.column = fim.column; }
        }
    }

    jogo.selected = [];
    jogo.soprou = false;
    jogo.inicio = rules.copyBoard(jogo.pieces);

    // o adversário perde se ficou sem peças ou sem jogadas possíveis
    const outro = outroJogador(jogo, jogo.turn);
    const corOutro = jogo.players[outro];
    if (!rules.hasAnyMove(jogo.pieces, corOutro, rules.forward(corOutro, jogo.players[jogo.initial]))) {
        terminar(jogo, jogo.turn);
        return;
    }
    jogo.turn = outro;
    jogo.acceptedDraw = [];
    contarTempo(jogo);
}

// fim do jogo
function terminar(jogo, vencedor) {
    jogo.winner = vencedor;
    clearTimeout(jogo.tempo);
    enviar(jogo);
    for (const nick in jogo.players) {
        store.addResult(jogo.group, nick, nick === vencedor);
    }
    delete games[jogo.id];
}

// LEAVE E DRAW

const TEMPO_JOGADA = 2 * 60 * 1000;   // 2 minutos por jogada

// (re)começa a contar o tempo de quem tem a vez; se acabar, perde
function contarTempo(jogo) {
    clearTimeout(jogo.tempo);
    jogo.tempo = setTimeout(function() {
        terminar(jogo, outroJogador(jogo, jogo.turn));
    }, TEMPO_JOGADA);
}

// verificações comuns ao leave e ao draw; devolve o jogo, ou null se já respondeu com erro
function validarJogo(dados, response) {
    if (typeof dados.nick !== 'string' || typeof dados.password !== 'string' || typeof dados.game !== 'string') {
        responder(response, 400, { error: 'Invalid arguments' });
        return null;
    }
    if (!store.checkUser(dados.nick, dados.password)) {
        responder(response, 401, { error: 'Invalid credentials' });
        return null;
    }
    const jogo = games[dados.game];
    if (!jogo || !(dados.nick in jogo.players)) {
        responder(response, 400, { error: 'Invalid game' });
        return null;
    }
    return jogo;
}

// leave: desistir. À espera de adversário não conta para nada; a meio do jogo o outro ganha
function leave(dados, response) {
    const jogo = validarJogo(dados, response);
    if (!jogo) return;
    responder(response, 200, {});

    if (jogo.turn === null) {
        delete waiting[jogo.group];
        jogo.winner = null;
        enviar(jogo);
        delete games[jogo.id];
    } else {
        clearTimeout(jogo.tempo);
        terminar(jogo, outroJogador(jogo, dados.nick));
    }
}

// draw: propor (ou aceitar) o empate; com os dois de acordo, acaba sem vencedor
function draw(dados, response) {
    const jogo = validarJogo(dados, response);
    if (!jogo) return;
    if (jogo.turn === null) {
        return responder(response, 400, { error: 'Game has not started' });
    }
    responder(response, 200, {});

    if (jogo.acceptedDraw.indexOf(dados.nick) === -1) {
        jogo.acceptedDraw.push(dados.nick);
    }
    if (jogo.acceptedDraw.length === 2) {
        terminar(jogo, null);
    } else {
        enviar(jogo);
    }
}

// serve os ficheiros do jogo (como o servidor estático dos slides)
function ficheiro(pathname, response) {
    if (pathname === '/') pathname = '/' + conf.defaultIndex;
    const caminho = path.normalize(conf.documentRoot + pathname);
    const tipo = conf.mediaTypes[caminho.substring(caminho.lastIndexOf('.') + 1)];

    // fora da pasta do jogo ou extensão desconhecida (ex: dados.json) -> não serve
    if (!caminho.startsWith(conf.documentRoot) || !tipo) {
        return responder(response, 404, { error: 'Not found' });
    }
    fs.readFile(caminho, function(err, data) {
        if (err) return responder(response, 404, { error: 'Not found' });
        response.writeHead(200, { 'Content-Type': tipo });
        response.end(data);
    });
}
