const fs = require('fs');
const crypto = require('crypto');

let dados = { users: {}, rankings: {} };

// carregamento síncrono: os pedidos só são aceites depois dos dados estarem prontos
try {
    dados = JSON.parse(fs.readFileSync('dados.json').toString());
} catch (err) {
    dados = { users: {}, rankings: {} };
}

if (!dados.users) dados.users = {};
if (!dados.rankings) dados.rankings = {};

function guardar() {
    try {
        fs.writeFileSync('dados.json', JSON.stringify(dados));
    } catch (err) {
        console.log(err.message);
    }
}

function hash(password) {
    return crypto.createHash('md5').update(password).digest('hex');
}

module.exports.register = function(nick, password) {
    if (!dados.users[nick]) {
        dados.users[nick] = hash(password);
        guardar();
    }
    return dados.users[nick] === hash(password);
};

module.exports.checkUser = function(nick, password) {
    return dados.users[nick] === hash(password);
};

module.exports.addResult = function(group, nick, won) {
    if (!dados.rankings[group]) dados.rankings[group] = {};
    if (!dados.rankings[group][nick]) dados.rankings[group][nick] = { nick: nick, games: 0, victories: 0 };
    dados.rankings[group][nick].games++;
    if (won) dados.rankings[group][nick].victories++;
    guardar();
};

module.exports.getRanking = function(group) {
    const lista = [];
    const r = dados.rankings[group];
    if (!r) return lista;

    const usados = {};
    for (let i = 0; i < 10; i++) {
        let melhor = null;
        for (const nick in r) {
            if (!usados[nick] && (melhor === null || r[nick].victories > r[melhor].victories)) {
                melhor = nick;
            }
        }
        if (melhor === null) break;
        usados[melhor] = true;
        lista.push(r[melhor]);
    }
    return lista;
};
