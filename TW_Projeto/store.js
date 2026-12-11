// armazenamento dos users e do ranking  guardados em dados.json
const fs = require('fs');
const crypto = require('crypto');
let dados = { users: {}, rankings: {} };

fs.readFile('dados.json', function(err, data) { //carrega os dados
    if (!err) dados = JSON.parse(data.toString());
});

function guardar() { //grava os dados no ficheiro
    fs.writeFile('dados.json', JSON.stringify(dados), function(err) {});
}

function hash(password) { //guarda um hash da password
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

module.exports.getRanking = function(group) { //top 10 do grupo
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